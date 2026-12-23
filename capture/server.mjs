// @ts-check
// Bambuddy Go capture service: training photos of the build plate (PLAN §7.6).
//
// Photos have to be taken mid-print, usually with the phone locked, so this
// runs next to nginx on the Bambuddy server. It follows Bambuddy's live status
// and, for every print whose end G-code runs:
// - "before": when the bed target changes to BED_MARKER (1) while printing,
//   i.e. when the end G-code starts, with the part still on the plate. Filed
//   straight into occupied/.
// - "after": when that same print finishes, after the push-off. The plate is
//   probably empty, so it goes into unsorted/ until it's checked in the app.
// Each capture turns the chamber light on first if it's off (and back off
// after). The bed height is up to the end G-code: it should hold the bed at
// the same height for both photos.
//
// Photos live in DATA_DIR as <id>.jpg plus <id>.json (what was printing, when,
// the label and any hard-case tags), one folder per label: unsorted, empty,
// occupied, discarded. The app reads and sorts them through /training/ (nginx
// passes that path here).
//
// It also records clips of the last few minutes of each print (clips.mjs,
// PLAN §7.7), served under /clips/.
//
// No npm dependencies: Node 22+ (global fetch and WebSocket), and ffmpeg for
// the clips.

import { createReadStream } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { createClips } from './clips.mjs'

// ---- Settings ----------------------------------------------------------------

const env = process.env
const BAMBUDDY_URL = (env.BAMBUDDY_URL ?? 'http://127.0.0.1:8000').replace(/\/+$/, '')
/** Only if Bambuddy's own login is on: a key with camera and printer-control rights. */
const BAMBUDDY_API_KEY = env.BAMBUDDY_API_KEY || null
const [HOST, PORT] = (env.LISTEN ?? '127.0.0.1:8081').split(':')
const DATA_DIR = env.DATA_DIR ?? './training'
/** The bed target (°C) the end G-code sets when it starts. */
const BED_MARKER = numberSetting('BED_MARKER', 1)
/** After switching the light on, give the camera's exposure time to settle. */
const LIGHT_SETTLE_MS = numberSetting('LIGHT_SETTLE_MS', 1500)
/** Extra waits before each photo, should the bed still be moving at the trigger. */
const BEFORE_DELAY_MS = numberSetting('BEFORE_DELAY_MS', 0)
const AFTER_DELAY_MS = numberSetting('AFTER_DELAY_MS', 0)
/** An "after" photo only follows a "before" taken within this long. */
const MAX_END_GCODE_MS = numberSetting('MAX_END_GCODE_MIN', 60) * 60_000

// Clips (PLAN §7.7).
const CLIPS = (env.CLIPS ?? 'on') !== 'off'
const CLIPS_DIR = env.CLIPS_DIR ?? './clips'
/** Recorded before the finish, failure or pause, and after it (the stream lags). */
const CLIP_SECONDS = numberSetting('CLIP_SECONDS', 180)
const CLIP_AFTER_SECONDS = numberSetting('CLIP_AFTER_SECONDS', 10)
/**
 * Frames per second. 5 is the app's default for Live, so the shared stream
 * (one per printer, at the first viewer's rate) suits both. Memory while
 * printing: about seconds × fps × 250 KB, so ~240 MB for the defaults.
 */
const CLIP_FPS = numberSetting('CLIP_FPS', 5)
/** Videos are scaled down to this height; 0 keeps the camera's. */
const CLIP_HEIGHT = numberSetting('CLIP_HEIGHT', 720)
/** The oldest clips go first past either limit; 0 means no limit. */
const CLIP_KEEP_DAYS = numberSetting('CLIP_KEEP_DAYS', 30)
const CLIP_MAX_GB = numberSetting('CLIP_MAX_GB', 20)
const FFMPEG = env.FFMPEG || 'ffmpeg'

const FOLDERS = /** @type {const} */ (['unsorted', 'empty', 'occupied', 'discarded'])
/** @typedef {(typeof FOLDERS)[number]} Label */
const ID_PATTERN = /^[\w-]{1,80}$/
const TAG_PATTERN = /^[a-z0-9-]{1,32}$/
const MAX_TAGS = 8

/**
 * @param {string} name
 * @param {number} fallback
 */
function numberSetting(name, fallback) {
  const value = Number(env[name] ?? fallback)
  if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be a number ≥ 0`)
  return value
}

/** @param {unknown[]} parts */
function log(...parts) {
  console.log(new Date().toISOString(), ...parts)
}

const sleep = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

// ---- Photos on disk ------------------------------------------------------------

/**
 * @typedef {object} Photo
 * @property {string} id
 * @property {'before' | 'after' | 'manual'} kind
 * @property {Label} label
 * @property {string[]} tags
 * @property {string} taken_at
 * @property {string | null} sorted_at  When it was sorted in the app; null if filed automatically.
 * @property {number} printer_id
 * @property {string | null} printer_name
 * @property {string | null} job  What the printer was printing (subtask_name).
 * @property {number | null} queue_item_id
 * @property {string | null} plate_type
 * @property {string | null} filament_type
 * @property {string | null} filament_color
 * @property {string | null} pair  The before photo of an after photo, and the other way round.
 * @property {number | null} trigger_delay_ms  From the trigger to the photo.
 * @property {boolean} light_turned_on  Whether the light was off and turned on for it.
 */

/** Every photo by id. The folder a photo's files are in is its label. */
/** @type {Map<string, Photo>} */
const photos = new Map()

const jpgPath = (/** @type {Photo} */ photo) => join(DATA_DIR, photo.label, `${photo.id}.jpg`)
const jsonPath = (/** @type {Photo} */ photo) => join(DATA_DIR, photo.label, `${photo.id}.json`)

/** @param {string} path @param {string | Uint8Array} data */
async function writeAtomic(path, data) {
  await writeFile(`${path}.tmp`, data)
  await rename(`${path}.tmp`, path)
}

/** Reads every folder into `photos`. Files moved by hand keep the label of the folder they're in. */
async function loadPhotos() {
  for (const folder of FOLDERS) {
    await mkdir(join(DATA_DIR, folder), { recursive: true })
    for (const name of await readdir(join(DATA_DIR, folder))) {
      if (!name.endsWith('.json')) continue
      try {
        const photo = /** @type {Photo} */ (
          JSON.parse(await readFile(join(DATA_DIR, folder, name), 'utf8'))
        )
        if (!ID_PATTERN.test(photo.id)) continue
        photos.set(photo.id, { ...photo, label: folder, tags: photo.tags ?? [] })
      } catch (err) {
        log(`Skipping ${folder}/${name}:`, errorText(err))
      }
    }
  }
}

/** @param {Photo} photo @param {Uint8Array} jpeg */
async function savePhoto(photo, jpeg) {
  await writeAtomic(jpgPath(photo), jpeg)
  await writeAtomic(jsonPath(photo), JSON.stringify(photo, null, 2))
  photos.set(photo.id, photo)
}

/**
 * Moves a photo to the folder for `label`, with its tags.
 * @param {Photo} photo @param {Label} label @param {string[]} tags
 */
async function labelPhoto(photo, label, tags) {
  /** @type {Photo} */
  const next = {
    ...photo,
    label,
    tags,
    sorted_at: label === 'unsorted' ? null : new Date().toISOString(),
  }
  if (label !== photo.label) await rename(jpgPath(photo), jpgPath(next))
  await writeAtomic(jsonPath(next), JSON.stringify(next, null, 2))
  if (label !== photo.label) await rm(jsonPath(photo), { force: true })
  photos.set(next.id, next)
  return next
}

// ---- Bambuddy ------------------------------------------------------------------

/**
 * @param {string} path @param {RequestInit} [init]
 * @param {number} [timeoutMs] 0 for none (the camera stream).
 */
async function bambuddy(path, init = {}, timeoutMs = 20_000) {
  const headers = new Headers(init.headers)
  if (BAMBUDDY_API_KEY) headers.set('X-API-Key', BAMBUDDY_API_KEY)
  const signals = [init.signal, timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : null].filter(
    (signal) => signal != null,
  )
  const res = await fetch(`${BAMBUDDY_URL}/api/v1${path}`, {
    ...init,
    headers,
    signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0],
  })
  if (!res.ok) throw new Error(`Bambuddy answered ${res.status} to ${init.method ?? 'GET'} ${path}`)
  return res
}

/** @param {string} path @returns {Promise<any>} */
const bambuddyJson = async (path) => (await bambuddy(path)).json()

/**
 * What the service knows about each printer.
 * @typedef {object} Watched
 * @property {number} id
 * @property {string | null} name
 * @property {Record<string, any> | null} status  The last full status, with live updates merged in.
 * @property {{ job: string | null, at: number, id: string | null, info: JobInfo } | null} before
 *   The end G-code's start, for the after photo that should follow it.
 * @property {Promise<unknown>} captures  One capture at a time per printer.
 */

/**
 * @typedef {object} JobInfo
 * @property {number | null} queue_item_id
 * @property {string | null} plate_type
 * @property {string | null} filament_type
 * @property {string | null} filament_color
 */

/** @type {Map<number, Watched>} */
const printers = new Map()

/** Shown in the app: is capture working? */
const health = {
  /** @type {'connecting' | 'connected' | 'disconnected'} */
  bambuddy: 'connecting',
  /** @type {{ message: string, at: string } | null} */
  lastError: null,
  /** @type {{ id: string, kind: string, at: string } | null} */
  lastCapture: null,
}

/** @param {unknown} err */
function errorText(err) {
  return err instanceof Error ? err.message : String(err)
}

/** @param {string} what @param {unknown} err */
function recordError(what, err) {
  const message = `${what}: ${errorText(err)}`
  health.lastError = { message, at: new Date().toISOString() }
  log(message)
}

/** Lists the printers and reads each one's full status, without triggering any photo. */
async function refreshPrinters() {
  const list = /** @type {{ id: number, name?: string }[]} */ (await bambuddyJson('/printers/'))
  for (const { id, name } of list) {
    const watched = printers.get(id) ?? {
      id,
      name: name ?? null,
      status: null,
      before: null,
      captures: Promise.resolve(),
    }
    watched.name = name ?? watched.name
    watched.status = await bambuddyJson(`/printers/${id}/status`)
    printers.set(id, watched)
    clips.onStatus(watched, null, watched.status) // Recording if it's printing.
  }
}

/** The queue job printing on this printer: plate type and filament, for the photo's notes. */
/** @param {number} printerId @returns {Promise<JobInfo>} */
async function currentJob(printerId) {
  const none = { queue_item_id: null, plate_type: null, filament_type: null, filament_color: null }
  try {
    const items = await bambuddyJson(`/queue/?status=printing&printer_id=${printerId}`)
    const item = Array.isArray(items) ? items[0] : undefined
    if (!item) return none
    return {
      queue_item_id: item.id ?? null,
      plate_type: item.bed_type ?? null,
      filament_type: item.filament_type ?? null,
      filament_color: item.filament_color ?? null,
    }
  } catch (err) {
    log(`Couldn't read the printing job on printer ${printerId}:`, errorText(err))
    return none
  }
}

const clips = createClips({
  enabled: CLIPS && CLIP_FPS > 0,
  dir: CLIPS_DIR,
  seconds: CLIP_SECONDS,
  afterSeconds: CLIP_AFTER_SECONDS,
  fps: CLIP_FPS,
  height: CLIP_HEIGHT,
  keepDays: CLIP_KEEP_DAYS,
  maxBytes: CLIP_MAX_GB * 1e9,
  ffmpeg: FFMPEG,
  openCamera: (printerId, signal) =>
    bambuddy(`/printers/${printerId}/camera/stream?fps=${CLIP_FPS}`, { signal }, 0),
  currentJob,
  log,
})

/** @param {Record<string, any> | null} status */
const bedTarget = (status) => status?.temperatures?.bed_target
const isMarker = (/** @type {unknown} */ target) =>
  typeof target === 'number' && Math.abs(target - BED_MARKER) < 0.5

/**
 * Takes one photo on a printer, with the light on.
 * @param {Watched} printer
 * @param {'before' | 'after' | 'manual'} kind
 * @param {{ triggeredAt: number, info: JobInfo, pair: string | null }} context
 */
async function capture(printer, kind, { triggeredAt, info, pair }) {
  const delay = kind === 'before' ? BEFORE_DELAY_MS : kind === 'after' ? AFTER_DELAY_MS : 0
  if (delay > 0) await sleep(delay)

  const lightWasOn = printer.status?.chamber_light === true
  const light = (/** @type {boolean} */ on) =>
    bambuddy(`/printers/${printer.id}/chamber-light?on=${on}`, { method: 'POST' })
  if (!lightWasOn) {
    await light(true)
    await sleep(LIGHT_SETTLE_MS)
  }
  let jpeg
  try {
    const res = await bambuddy(`/printers/${printer.id}/camera/snapshot`)
    if (!(res.headers.get('content-type') ?? '').startsWith('image/')) {
      throw new Error('Bambuddy sent something other than a picture')
    }
    jpeg = new Uint8Array(await res.arrayBuffer())
  } finally {
    if (!lightWasOn)
      await light(false).catch((err) => recordError('Turning the light back off', err))
  }

  const now = new Date()
  /** @type {Photo} */
  const photo = {
    id: `${now.toISOString().replace(/[:.]/g, '-')}_p${printer.id}_${kind}`,
    kind,
    label: kind === 'before' ? 'occupied' : 'unsorted',
    tags: [],
    taken_at: now.toISOString(),
    sorted_at: null,
    printer_id: printer.id,
    printer_name: printer.name,
    job: printer.status?.subtask_name ?? null,
    ...info,
    pair,
    trigger_delay_ms: now.getTime() - triggeredAt,
    light_turned_on: !lightWasOn,
  }
  await savePhoto(photo, jpeg)
  if (pair) {
    const other = photos.get(pair)
    if (other && !other.pair) {
      const linked = { ...other, pair: photo.id }
      await writeAtomic(jsonPath(linked), JSON.stringify(linked, null, 2))
      photos.set(linked.id, linked)
    }
  }
  health.lastCapture = { id: photo.id, kind, at: photo.taken_at }
  log(`${kind} photo ${photo.id} (${photo.job ?? 'no job'}) → ${photo.label}/`)
  return photo
}

/**
 * Runs `task` after the printer's earlier captures, so photos never overlap.
 * @template T
 * @param {Watched} printer @param {() => Promise<T>} task @returns {Promise<T>}
 */
function enqueue(printer, task) {
  const run = printer.captures.then(task)
  printer.captures = run.catch(() => {})
  return run
}

/**
 * A live status change: is it the end G-code starting, or the print it
 * belongs to finishing?
 * @param {Watched} printer
 * @param {Record<string, any> | null} prev
 * @param {Record<string, any>} next
 */
function onStatusChange(printer, prev, next) {
  const now = Date.now()
  if (next.state === 'RUNNING' && isMarker(bedTarget(next)) && !isMarker(bedTarget(prev))) {
    /** @type {NonNullable<Watched['before']>} */
    const before = {
      job: next.subtask_name ?? null,
      at: now,
      id: null,
      info: { queue_item_id: null, plate_type: null, filament_type: null, filament_color: null },
    }
    printer.before = before
    log(`End G-code started on printer ${printer.id} (${before.job ?? 'no job'}): before photo`)
    enqueue(printer, async () => {
      before.info = await currentJob(printer.id)
      const photo = await capture(printer, 'before', {
        triggeredAt: now,
        info: before.info,
        pair: null,
      })
      before.id = photo.id
    }).catch((err) => recordError('Before photo', err))
  }

  if (prev?.state === 'RUNNING' && next.state !== 'RUNNING') {
    const before = printer.before
    printer.before = null
    if (
      next.state === 'FINISH' &&
      before &&
      before.job === (next.subtask_name ?? null) &&
      now - before.at < MAX_END_GCODE_MS
    ) {
      log(`Print finished on printer ${printer.id} (${before.job ?? 'no job'}): after photo`)
      // Queued behind the before photo, so its id is known by then.
      enqueue(printer, () =>
        capture(printer, 'after', { triggeredAt: now, info: before.info, pair: before.id }),
      ).catch((err) => recordError('After photo', err))
    }
  }
}

/** @param {any} message */
async function onSocketMessage(message) {
  if (message?.type !== 'printer_status' || typeof message.printer_id !== 'number') return
  let printer = printers.get(message.printer_id)
  if (!printer) {
    await refreshPrinters() // A printer added since we connected.
    printer = printers.get(message.printer_id)
    if (!printer) return
  }
  const data = message.data ?? {}
  const prev = printer.status
  // Bambuddy sends only what changed. Merge the temperatures one level down
  // too, in case they come in part.
  const next = { ...prev, ...data }
  if (data.temperatures) next.temperatures = { ...prev?.temperatures, ...data.temperatures }
  printer.status = next
  onStatusChange(printer, prev, next)
  clips.onStatus(printer, prev, next)
}

/** Bambuddy's live updates, reconnecting with backoff. */
function connect(attempt = 0) {
  const url = `${BAMBUDDY_URL.replace(/^http/, 'ws')}/api/v1/ws`
  const socket = new WebSocket(url)
  /** @type {ReturnType<typeof setInterval> | undefined} */
  let ping
  socket.addEventListener('open', async () => {
    attempt = 0
    try {
      await refreshPrinters()
      health.bambuddy = 'connected'
      log(`Watching ${printers.size} printer(s) at ${BAMBUDDY_URL}`)
    } catch (err) {
      recordError('Reading the printers', err)
    }
    ping = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'ping' }))
    }, 30_000)
  })
  socket.addEventListener('message', (event) => {
    let message
    try {
      message = JSON.parse(String(event.data))
    } catch {
      return
    }
    onSocketMessage(message).catch((err) => recordError('Live update', err))
  })
  let ended = false
  /** Once per socket: say so the first time, then try again later. */
  const retry = (/** @type {string} */ reason) => {
    if (ended) return
    ended = true
    clearInterval(ping)
    if (health.bambuddy !== 'disconnected') {
      const what =
        health.bambuddy === 'connected'
          ? 'Lost the connection to Bambuddy'
          : `Can't reach Bambuddy at ${BAMBUDDY_URL}`
      recordError(what, `${reason.replace(/\.+$/, '')}. Trying again.`)
    }
    health.bambuddy = 'disconnected'
    const wait = Math.min(60_000, 1000 * 2 ** attempt)
    setTimeout(() => connect(attempt + 1), wait)
  }
  socket.addEventListener('close', (event) => retry(`closed (${event.code})`))
  // A refused connection can end with 'error' and no 'close' (Node 22's
  // WebSocket). Calling close() here would only raise 'error' again.
  socket.addEventListener('error', (event) => {
    if (socket.readyState !== WebSocket.OPEN) retry(event.message || 'no answer')
  })
}

// ---- HTTP API for the app (under /training/ and /clips/) -----------------------

/** @typedef {import('node:http').IncomingMessage} Req */
/** @typedef {import('node:http').ServerResponse} Res */

class HttpError extends Error {
  /** @param {number} status @param {string} message */
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

/** @param {Res} res @param {number} status @param {unknown} body */
function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

/** @param {Req} req @returns {Promise<any>} */
async function readJson(req) {
  let size = 0
  /** @type {Buffer[]} */
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > 16 * 1024) throw new HttpError(413, 'Too much data.')
    chunks.push(chunk)
  }
  try {
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
  } catch {
    throw new HttpError(400, 'That isn’t JSON.')
  }
}

/** @param {string} id */
function findPhoto(id) {
  const photo = ID_PATTERN.test(id) ? photos.get(id) : undefined
  if (!photo) throw new HttpError(404, 'No such photo.')
  return photo
}

function status() {
  /** @type {Record<Label, number>} */
  const counts = { unsorted: 0, empty: 0, occupied: 0, discarded: 0 }
  /** @type {Record<string, Record<string, number>>} */
  const tags = { empty: {}, occupied: {} }
  for (const photo of photos.values()) {
    counts[photo.label]++
    const byTag = tags[photo.label]
    if (byTag) for (const tag of photo.tags) byTag[tag] = (byTag[tag] ?? 0) + 1
  }
  return {
    counts,
    tags,
    bambuddy: health.bambuddy,
    printers: [...printers.values()].map((p) => ({ id: p.id, name: p.name })),
    last_capture: health.lastCapture,
    last_error: health.lastError,
    bed_marker: BED_MARKER,
  }
}

/** @param {Req} req @param {Res} res */
async function route(req, res) {
  const url = new URL(req.url ?? '/', 'http://capture')
  const path = url.pathname
  const method = req.method ?? 'GET'

  if (method === 'GET' && path === '/training/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' })
    return res.end('ok\n')
  }
  if (method === 'GET' && path === '/training/status') return sendJson(res, 200, status())

  if (method === 'GET' && path === '/training/photos') {
    const folder = url.searchParams.get('folder') ?? 'unsorted'
    if (!FOLDERS.includes(/** @type {Label} */ (folder)))
      throw new HttpError(400, 'No such folder.')
    const list = [...photos.values()]
      .filter((photo) => photo.label === folder)
      .sort((a, b) => a.taken_at.localeCompare(b.taken_at))
    return sendJson(res, 200, { photos: list })
  }

  const image = /^\/training\/photos\/([^/]+)\.jpg$/.exec(path)
  if (method === 'GET' && image) {
    const photo = findPhoto(image[1])
    res.writeHead(200, {
      'Content-Type': 'image/jpeg',
      // A photo never changes, wherever it's filed.
      'Cache-Control': 'private, max-age=31536000, immutable',
    })
    createReadStream(jpgPath(photo))
      .on('error', () => res.destroy())
      .pipe(res)
    return
  }

  const label = /^\/training\/photos\/([^/]+)\/label$/.exec(path)
  if (method === 'POST' && label) {
    const photo = findPhoto(label[1])
    const body = await readJson(req)
    if (!FOLDERS.includes(body.label)) throw new HttpError(400, 'Unknown label.')
    const tags = body.tags ?? photo.tags
    if (
      !Array.isArray(tags) ||
      tags.length > MAX_TAGS ||
      !tags.every((tag) => typeof tag === 'string' && TAG_PATTERN.test(tag))
    ) {
      throw new HttpError(400, 'Tags must be short lowercase words.')
    }
    return sendJson(res, 200, await labelPhoto(photo, body.label, [...new Set(tags)]))
  }

  if (method === 'POST' && path === '/training/capture') {
    const body = await readJson(req)
    const printer = printers.get(Number(body.printer_id))
    if (!printer) throw new HttpError(404, 'The capture service doesn’t know that printer yet.')
    const now = Date.now()
    try {
      const photo = await enqueue(printer, async () =>
        capture(printer, 'manual', {
          triggeredAt: now,
          info: await currentJob(printer.id),
          pair: null,
        }),
      )
      return sendJson(res, 201, photo)
    } catch (err) {
      recordError('Photo now', err)
      throw new HttpError(502, `Couldn’t take the photo: ${errorText(err)}`)
    }
  }

  if (method === 'GET' && path === '/clips/list') {
    return sendJson(res, 200, { status: clips.status(), clips: clips.list() })
  }
  const clipFile = /^\/clips\/([^/]+)\.(mp4|jpg)$/.exec(path)
  if ((method === 'GET' || method === 'HEAD') && clipFile) {
    const clip = clips.find(clipFile[1])
    if (!clip) throw new HttpError(404, 'No such clip.')
    const ext = /** @type {'mp4' | 'jpg'} */ (clipFile[2])
    return sendFile(req, res, clips.file(clip.id, ext), ext === 'mp4' ? 'video/mp4' : 'image/jpeg')
  }

  throw new HttpError(404, 'Not found.')
}

/**
 * A file that never changes, with byte ranges: Safari won't play a video
 * without them.
 * @param {Req} req @param {Res} res @param {string} path @param {string} type
 */
async function sendFile(req, res, path, type) {
  const { size } = await stat(path)
  const headers = {
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=31536000, immutable',
  }
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
  let start = 0
  let end = size - 1
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1])
      if (range[2]) end = Math.min(Number(range[2]), size - 1)
    } else {
      start = Math.max(0, size - Number(range[2])) // The last n bytes.
    }
    if (start > end) {
      res.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` })
      return res.end()
    }
    res.writeHead(206, {
      ...headers,
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': end - start + 1,
    })
  } else {
    res.writeHead(200, { ...headers, 'Content-Length': size })
  }
  if (req.method === 'HEAD') return res.end()
  createReadStream(path, { start, end })
    .on('error', () => res.destroy())
    .pipe(res)
}

// ---- Start ---------------------------------------------------------------------

try {
  await loadPhotos()
  // Fail now, not at the first photo, when the folder isn't writable.
  await writeAtomic(join(DATA_DIR, '.write-test'), 'ok')
  await rm(join(DATA_DIR, '.write-test'))
} catch (err) {
  console.error(
    `Can't use ${DATA_DIR}: ${errorText(err)}. It must be writable by this service (in Docker, user 1000).`,
  )
  process.exit(1)
}
log(`${photos.size} photo(s) in ${DATA_DIR}`)
await clips.init()

createServer((req, res) => {
  route(req, res).catch((err) => {
    const code = err instanceof HttpError ? err.status : 500
    if (code === 500) log('Request failed:', errorText(err))
    if (!res.headersSent) sendJson(res, code, { detail: errorText(err) })
    else res.destroy()
  })
}).listen(Number(PORT), HOST, () => log(`Listening on ${HOST}:${PORT}`))

connect()
