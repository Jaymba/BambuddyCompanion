// @ts-check
// Clip recording for the capture service (PLAN §7.7).
//
// While a printer prints, the service holds Bambuddy's camera stream and keeps
// the last few minutes of frames in memory. When the print finishes, fails or
// pauses, it records a little longer (the stream lags behind the printer), then
// encodes those minutes into an MP4 with ffmpeg: H.264, which the iPhone plays
// as it is. Encoding only when a clip is saved leaves the CPU alone while
// printing. The push-off runs inside the job, so a finished print's clip ends
// with the bend and the push.
//
// Clips live in their own folder as <id>.mp4, <id>.jpg (the frame at the
// finish, failure or pause) and <id>.json (what was printing, when, how long).
// The oldest go first once there are more days or gigabytes of them than set.

import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { setPriority } from 'node:os'
import { join } from 'node:path'

/**
 * @typedef {object} ClipOptions
 * @property {boolean} enabled
 * @property {string} dir
 * @property {number} seconds  Recorded before the finish, failure or pause.
 * @property {number} afterSeconds  Recorded after it.
 * @property {number} fps  Frames kept per second (the stream may send more).
 * @property {number} height  Scaled down to this height; 0 keeps the camera's.
 * @property {number} keepDays  0: no limit.
 * @property {number} maxBytes  0: no limit.
 * @property {string} ffmpeg
 * @property {(printerId: number, signal: AbortSignal) => Promise<Response>} openCamera
 *   Bambuddy's MJPEG stream for a printer.
 * @property {(printerId: number) => Promise<{ queue_item_id: number | null }>} currentJob
 * @property {(...parts: unknown[]) => void} log
 */

/**
 * @typedef {object} Clip
 * @property {string} id
 * @property {'finish' | 'fail' | 'pause'} reason
 * @property {number} printer_id
 * @property {string | null} printer_name
 * @property {string | null} job
 * @property {number | null} queue_item_id
 * @property {string} trigger_at  When the printer reported the finish, failure or pause.
 * @property {string} started_at  The first frame.
 * @property {string} ended_at  The last frame.
 * @property {number} duration_s
 * @property {number} frames  Camera frames in it (the video repeats frames to keep time).
 * @property {number} fps
 * @property {number} bytes
 */

/** @typedef {{ at: number, jpeg: Buffer }} Frame */

/**
 * One per printer.
 * @typedef {object} Recorder
 * @property {number} printerId
 * @property {string | null} printerName
 * @property {boolean} printing  Record while this is true…
 * @property {number} holdUntil  …or until then, for a clip being saved.
 * @property {AbortController | null} connection  Set while recording.
 * @property {Frame[]} frames  Oldest first.
 * @property {number} bytes
 * @property {{ job: string | null, queue_item_id: number | null }} job
 * @property {boolean} failing  The camera stream is down; said once per outage.
 */

const REASONS = /** @type {const} */ ({ FINISH: 'finish', FAILED: 'fail', PAUSE: 'pause' })
const REASON_TEXT = { finish: 'finished', fail: 'failed', pause: 'paused' }
const ID_PATTERN = /^[\w-]{1,80}$/
/** A frame bigger than this isn't one: the stream is out of step. */
const MAX_FRAME_BYTES = 8 * 1024 * 1024
const SOI = Buffer.from([0xff, 0xd8, 0xff])

/** @param {unknown} err */
const errorText = (err) => (err instanceof Error ? err.message : String(err))
const iso = (/** @type {number} */ ms) => new Date(ms).toISOString()

/** Waits, or less if `signal` aborts. @param {number} ms @param {AbortSignal} signal */
function wait(ms, signal) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => (clearTimeout(timer), resolve(undefined)), {
      once: true,
    })
  })
}

/** @param {string} path @param {string | Uint8Array} data */
async function writeAtomic(path, data) {
  await writeFile(`${path}.tmp`, data)
  await rename(`${path}.tmp`, path)
}

// ---- Reading JPEG frames out of an MJPEG stream --------------------------------

/**
 * Where the JPEG starting at `start` ends (just past its EOI marker): -1 when
 * more data is needed, -2 when it isn't a JPEG after all. Walks the markers
 * rather than searching for FF D9, which can turn up inside a header.
 * @param {Buffer} buf @param {number} start
 */
export function jpegEnd(buf, start) {
  let i = start + 2
  for (;;) {
    if (i + 1 >= buf.length) return -1
    if (buf[i] !== 0xff) return -2
    const marker = buf[i + 1]
    if (marker === 0xff) {
      i += 1 // Fill byte.
      continue
    }
    if (marker === 0xd9) return i + 2
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2 // No length.
      continue
    }
    if (i + 3 >= buf.length) return -1
    const length = buf.readUInt16BE(i + 2)
    if (length < 2) return -2
    i += 2 + length
    if (marker !== 0xda) continue
    // The scan's data runs to the next marker that isn't a stuffed byte
    // (FF 00) or a restart marker (FF D0–D7).
    for (;;) {
      const ff = buf.indexOf(0xff, i)
      if (ff < 0 || ff + 1 >= buf.length) return -1
      const next = buf[ff + 1]
      if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) i = ff + 2
      else if (next === 0xff) i = ff + 1
      else {
        i = ff
        break
      }
    }
  }
}

/**
 * The JPEGs in a multipart MJPEG stream, whatever its boundary and part headers.
 * @param {AsyncIterable<Uint8Array>} body
 */
export async function* jpegFrames(body) {
  let pending = Buffer.alloc(0)
  for await (const chunk of body) {
    pending = pending.length ? Buffer.concat([pending, chunk]) : Buffer.from(chunk)
    for (;;) {
      const start = pending.indexOf(SOI)
      if (start < 0) {
        pending = pending.subarray(Math.max(0, pending.length - 2))
        break
      }
      const end = jpegEnd(pending, start)
      if (end === -1) {
        pending = pending.subarray(start)
        break
      }
      if (end === -2) {
        pending = pending.subarray(start + 2)
        continue
      }
      yield Buffer.from(pending.subarray(start, end))
      pending = pending.subarray(end)
    }
    if (pending.length > MAX_FRAME_BYTES) pending = Buffer.alloc(0)
  }
}

// ---- Clips ---------------------------------------------------------------------

/** @param {ClipOptions} options */
export function createClips(options) {
  const { dir, seconds, afterSeconds, fps, height, keepDays, maxBytes, ffmpeg, log } = options
  /** Frames kept, with room for a clip waiting out its last seconds. */
  const windowMs = (seconds + afterSeconds + 5) * 1000
  /** Frames closer together than this are dropped. */
  const minGapMs = (1000 / fps) * 0.75

  /** @type {Map<number, Recorder>} */
  const recorders = new Map()
  /** @type {Map<string, Clip>} */
  const clips = new Map()
  const state = {
    /** @type {string | null} Why clips aren't being recorded. */
    off: options.enabled ? null : 'Clip recording is turned off (CLIPS=off).',
    /** @type {{ id: string, at: string } | null} */
    lastClip: null,
    /** @type {{ message: string, at: string } | null} */
    lastError: null,
    /** One encode at a time. */
    encoding: Promise.resolve(),
  }

  /** @param {string} what @param {unknown} err */
  function recordError(what, err) {
    const message = `${what}: ${errorText(err)}`
    state.lastError = { message, at: iso(Date.now()) }
    log(message)
  }

  const file = (/** @type {string} */ id, /** @type {'mp4' | 'jpg' | 'json'} */ ext) =>
    join(dir, `${id}.${ext}`)

  /**
   * Checks the folder and reads the clips already there, then checks ffmpeg:
   * without it, those clips can still be watched.
   */
  async function init() {
    if (state.off) return log(state.off)
    try {
      await mkdir(dir, { recursive: true })
      await writeAtomic(join(dir, '.write-test'), 'ok')
      await rm(join(dir, '.write-test'))
    } catch (err) {
      state.off = `Can't use ${dir}: ${errorText(err)}. It must be writable by this service (in Docker, user 1000).`
      return log(state.off)
    }
    for (const name of await readdir(dir)) {
      if (name.endsWith('.tmp')) {
        await rm(join(dir, name), { force: true }) // A save cut short.
        continue
      }
      if (!name.endsWith('.json')) continue
      try {
        const clip = /** @type {Clip} */ (JSON.parse(await readFile(join(dir, name), 'utf8')))
        if (!ID_PATTERN.test(clip.id)) continue
        clip.bytes = (await stat(file(clip.id, 'mp4'))).size
        clips.set(clip.id, clip)
      } catch (err) {
        log(`Skipping clip ${name}:`, errorText(err))
      }
    }
    await prune()
    log(`${clips.size} clip(s) in ${dir}`)
    try {
      await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-version'])
    } catch (err) {
      state.off = `Can't run ffmpeg (${ffmpeg}), so no clips are being recorded: ${errorText(err)}`
      log(state.off)
    }
  }

  /** @param {{ id: number, name: string | null }} printer */
  function recorderFor(printer) {
    let recorder = recorders.get(printer.id)
    if (!recorder) {
      recorder = {
        printerId: printer.id,
        printerName: printer.name,
        printing: false,
        holdUntil: 0,
        connection: null,
        frames: [],
        bytes: 0,
        job: { job: null, queue_item_id: null },
        failing: false,
      }
      recorders.set(printer.id, recorder)
    }
    recorder.printerName = printer.name
    return recorder
  }

  /**
   * A printer's status changed (or was read afresh, with `prev` null).
   * @param {{ id: number, name: string | null }} printer
   * @param {Record<string, any> | null} prev
   * @param {Record<string, any> | null} next
   */
  function onStatus(printer, prev, next) {
    const recorder = recorderFor(printer)
    if (state.off) return
    const was = prev?.state
    const now = next?.state
    recorder.printing = now === 'RUNNING'
    if (recorder.printing && was !== 'RUNNING') {
      const job = next?.subtask_name ?? null
      // A new print, not one resumed after a pause: find its queue job.
      if (job !== recorder.job.job || recorder.job.queue_item_id === null) {
        recorder.job = { job, queue_item_id: null }
        const asked = recorder.job
        options
          .currentJob(printer.id)
          .then(({ queue_item_id }) => (asked.queue_item_id = queue_item_id))
          .catch(() => {})
      }
    }
    const reason = was === 'RUNNING' ? REASONS[/** @type {keyof typeof REASONS} */ (now)] : null
    if (reason) scheduleSave(recorder, reason, next?.subtask_name ?? recorder.job.job)
    update(recorder)
  }

  /** Starts or stops recording to match the printer. @param {Recorder} recorder */
  function update(recorder) {
    const wanted = recorder.printing || Date.now() < recorder.holdUntil - 100
    if (wanted && !recorder.connection) {
      recorder.connection = new AbortController()
      log(`Recording printer ${recorder.printerId}`)
      void readCamera(recorder, recorder.connection.signal)
    } else if (!wanted && recorder.connection) {
      recorder.connection.abort()
      recorder.connection = null
      recorder.frames = []
      recorder.bytes = 0
      recorder.failing = false
      log(`Stopped recording printer ${recorder.printerId}`)
    }
  }

  /** Reads frames until stopped, reconnecting when the stream drops. */
  async function readCamera(/** @type {Recorder} */ recorder, /** @type {AbortSignal} */ signal) {
    let attempt = 0
    while (!signal.aborted) {
      try {
        const res = await options.openCamera(recorder.printerId, signal)
        if (!res.body) throw new Error('Bambuddy sent no camera stream')
        for await (const jpeg of jpegFrames(res.body)) {
          if (signal.aborted) break
          attempt = 0
          if (recorder.failing) log(`Camera stream back on printer ${recorder.printerId}`)
          recorder.failing = false
          addFrame(recorder, jpeg)
        }
        if (!signal.aborted) throw new Error('the camera stream ended')
      } catch (err) {
        if (signal.aborted) return
        if (!recorder.failing) recordError(`Camera stream on printer ${recorder.printerId}`, err)
        recorder.failing = true
        await wait(Math.min(30_000, 1000 * 2 ** attempt++), signal)
      }
    }
  }

  /** @param {Recorder} recorder @param {Buffer} jpeg */
  function addFrame(recorder, jpeg) {
    const now = Date.now()
    const last = recorder.frames.at(-1)
    if (last && now - last.at < minGapMs) return
    recorder.frames.push({ at: now, jpeg })
    recorder.bytes += jpeg.length
    while (recorder.frames.length && recorder.frames[0].at < now - windowMs) {
      recorder.bytes -= /** @type {Frame} */ (recorder.frames.shift()).jpeg.length
    }
  }

  /**
   * Keeps recording a little longer, then saves the minutes around `now`.
   * @param {Recorder} recorder @param {Clip['reason']} reason @param {string | null} job
   */
  function scheduleSave(recorder, reason, job) {
    const triggerAt = Date.now()
    // This print's: the queue job may still be being looked up, and the next
    // print may have started by the time the clip is saved.
    const printJob = recorder.job
    // The list being recorded into. Stopping starts a new one, so this one
    // still has the frames up to the stop.
    const recorded = recorder.frames
    recorder.holdUntil = Math.max(recorder.holdUntil, triggerAt + afterSeconds * 1000)
    log(`Print ${REASON_TEXT[reason]} on printer ${recorder.printerId} (${job ?? 'no job'}): clip`)
    setTimeout(() => {
      const frames = recorded.filter(
        (frame) =>
          frame.at >= triggerAt - seconds * 1000 && frame.at <= triggerAt + afterSeconds * 1000,
      )
      update(recorder)
      if (frames.length === 0) {
        recordError(`Clip on printer ${recorder.printerId}`, new Error('no camera frames to save'))
        return
      }
      const clip = {
        reason,
        printerId: recorder.printerId,
        printerName: recorder.printerName,
        job,
        queueItemId: printJob.queue_item_id,
        triggerAt,
        frames,
      }
      state.encoding = state.encoding
        .then(() => save(clip))
        .catch((err) => recordError(`Saving the clip on printer ${recorder.printerId}`, err))
    }, afterSeconds * 1000)
  }

  /**
   * @param {{ reason: Clip['reason'], printerId: number, printerName: string | null,
   *   job: string | null, queueItemId: number | null, triggerAt: number, frames: Frame[] }} c
   */
  async function save(c) {
    const id = `${iso(c.triggerAt).replace(/[:.]/g, '-')}_p${c.printerId}_${c.reason}`
    const first = c.frames[0].at
    const last = /** @type {Frame} */ (c.frames.at(-1)).at
    const began = Date.now()
    await encode(c.frames, `${file(id, 'mp4')}.tmp`)
    await rename(`${file(id, 'mp4')}.tmp`, file(id, 'mp4'))
    // The poster: the frame when the printer reported it.
    const poster = c.frames.filter((frame) => frame.at <= c.triggerAt).at(-1) ?? c.frames[0]
    await writeAtomic(file(id, 'jpg'), poster.jpeg)
    /** @type {Clip} */
    const clip = {
      id,
      reason: c.reason,
      printer_id: c.printerId,
      printer_name: c.printerName,
      job: c.job,
      queue_item_id: c.queueItemId,
      trigger_at: iso(c.triggerAt),
      started_at: iso(first),
      ended_at: iso(last),
      duration_s: Math.round(((last - first) / 1000 + 1 / fps) * 10) / 10,
      frames: c.frames.length,
      fps,
      bytes: (await stat(file(id, 'mp4'))).size,
    }
    await writeAtomic(file(id, 'json'), JSON.stringify(clip, null, 2))
    clips.set(id, clip)
    state.lastClip = { id, at: clip.trigger_at }
    log(
      `Clip ${id} (${clip.job ?? 'no job'}): ${clip.duration_s} s, ${(clip.bytes / 1e6).toFixed(1)} MB, encoded in ${((Date.now() - began) / 1000).toFixed(1)} s`,
    )
    await prune()
  }

  /**
   * H.264 MP4 from the frames, at a steady frame rate: each tick shows the
   * latest frame by then, so a stall in the stream shows as a still.
   * @param {Frame[]} frames @param {string} out
   */
  function encode(frames, out) {
    // Limited-range 4:2:0, which every player takes; the camera's JPEGs are full range.
    const size = height > 0 ? `-2:min(${height}\\,ih):` : ''
    const filters = [`scale=${size}out_range=tv`, 'format=yuv420p']
    // prettier-ignore
    const args = [
      '-hide_banner', '-loglevel', 'error',
      '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', 'pipe:0',
      '-vf', filters.join(','), '-color_range', 'tv',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26',
      '-movflags', '+faststart', '-an', '-f', 'mp4', '-y', out,
    ]
    return new Promise((resolve, reject) => {
      const child = spawn(ffmpeg, args, { stdio: ['pipe', 'ignore', 'pipe'] })
      const exited = new AbortController()
      try {
        if (child.pid) setPriority(child.pid, 10) // Behind Bambuddy and the slicer.
      } catch {
        // Not allowed here; it just runs at normal priority.
      }
      let stderr = ''
      child.stderr.on('data', (data) => (stderr = (stderr + data).slice(-2000)))
      child.stdin.on('error', () => {}) // ffmpeg quit early; 'close' says why.
      child.on('error', (err) => (exited.abort(), reject(err)))
      child.on('close', (code) => {
        exited.abort()
        if (code === 0) resolve(undefined)
        else reject(new Error(`ffmpeg stopped (${code}): ${stderr.trim() || 'no message'}`))
      })
      void (async () => {
        const step = 1000 / fps
        const end = /** @type {Frame} */ (frames.at(-1)).at
        let k = 0
        for (let t = frames[0].at; t <= end && !exited.signal.aborted; t += step) {
          while (k + 1 < frames.length && frames[k + 1].at <= t) k++
          if (!child.stdin.write(frames[k].jpeg)) {
            await once(child.stdin, 'drain', { signal: exited.signal })
          }
        }
        child.stdin.end()
      })().catch(() => child.kill())
    })
  }

  /** Deletes the oldest clips past the age and size limits. */
  async function prune() {
    const now = Date.now()
    const oldestFirst = [...clips.values()].sort((a, b) => a.trigger_at.localeCompare(b.trigger_at))
    let total = oldestFirst.reduce((sum, clip) => sum + clip.bytes, 0)
    for (const clip of oldestFirst) {
      const tooOld = keepDays > 0 && now - Date.parse(clip.trigger_at) > keepDays * 86_400_000
      const tooBig = maxBytes > 0 && total > maxBytes
      if (!tooOld && !tooBig) break
      clips.delete(clip.id)
      total -= clip.bytes
      for (const ext of /** @type {const} */ (['mp4', 'jpg', 'json'])) {
        await rm(file(clip.id, ext), { force: true })
      }
      log(
        `Deleted clip ${clip.id} (${tooOld ? `over ${keepDays} days old` : 'over the size limit'})`,
      )
    }
  }

  return {
    init,
    onStatus,
    /** Newest first. */
    list: () => [...clips.values()].sort((a, b) => b.trigger_at.localeCompare(a.trigger_at)),
    /** @param {string} id */
    find: (id) => (ID_PATTERN.test(id) ? clips.get(id) : undefined),
    file,
    status: () => ({
      enabled: state.off === null,
      off_reason: state.off,
      printers: [...recorders.values()].map((recorder) => ({
        printer_id: recorder.printerId,
        printer_name: recorder.printerName,
        recording: recorder.connection !== null && !recorder.failing,
        camera_down: recorder.failing,
        saving: Date.now() < recorder.holdUntil,
        buffered_s: Math.round(
          ((recorder.frames.at(-1)?.at ?? 0) - (recorder.frames[0]?.at ?? 0)) / 1000,
        ),
        buffered_bytes: recorder.bytes,
      })),
      last_clip: state.lastClip,
      last_error: state.lastError,
      clip_seconds: seconds,
      fps,
      keep_days: keepDays,
      max_bytes: maxBytes,
      count: clips.size,
      bytes: [...clips.values()].reduce((sum, clip) => sum + clip.bytes, 0),
    }),
  }
}

/** Runs a command to the end. @param {string} command @param {string[]} args */
function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'ignore' })
    child.on('error', reject)
    child.on('close', (code) =>
      code === 0 ? resolve(undefined) : reject(new Error(`exited with ${code}`)),
    )
  })
}
