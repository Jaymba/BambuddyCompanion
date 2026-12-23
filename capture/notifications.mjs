// @ts-check
// Notifications to phones over Web Push (PLAN §7.7).
//
// Each phone that turns notifications on in the app subscribes with its own
// push service (Apple's, for an iPhone) and registers here with the events it
// wants. This module follows the same live status as the training photos and
// sends:
// - finished: a print completed, with what happens next (clear the plate, or
//   the next job starting by itself);
// - plate: Bambuddy's camera check found something on the plate as a print
//   started, and paused it;
// - door: the door was left open while printing, or the printer reports a door
//   fault or stopped for the door;
// - paused: a print paused (for anything but the plate or the door), failed or
//   was stopped, or a queued job couldn't start;
// - cooldown: the bed's real cooldown time drifts from the wait the FarmLoop
//   end G-code makes before the push-off (measured from the bed switching off
//   to the BED_MARKER, against the time the bed takes to reach a release
//   temperature).
//
// State (in STATE_DIR): the server's push keys (vapid.json), the phones
// (devices.json) and the last cooldowns measured (cooldown.json).

import { createHash } from 'node:crypto'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import {
  HttpError,
  errorText,
  log,
  numberSetting,
  readJson,
  sendJson,
  sleep,
  writeAtomic,
} from './common.mjs'
import { createVapid, generateVapidKeys, sendPush, validKeys } from './webpush.mjs'

export const EVENTS = /** @type {const} */ (['finished', 'plate', 'door', 'paused', 'cooldown'])
/** @typedef {(typeof EVENTS)[number]} EventKey */

// ---- Settings ----------------------------------------------------------------

/** How long the door may stand open while printing before it's a problem. */
const DOOR_OPEN_MS = numberSetting('DOOR_OPEN_S', 30) * 1000
/** How far the cooldown may drift from the end G-code's wait before it's said. */
const COOLDOWN_MARGIN_MS = numberSetting('COOLDOWN_MARGIN_MIN', 2) * 60_000
/** The bed temperature parts come off at. Unset: Bambuddy's "bed cooled" threshold. */
const RELEASE_FROM_ENV = process.env.COOLDOWN_RELEASE_C
  ? numberSetting('COOLDOWN_RELEASE_C', 35)
  : null
/** A contact for the push services. Unset: the app's own address. */
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || null

/** Bambuddy's own default for bed_cooled_threshold. */
const DEFAULT_RELEASE_C = 35
/** A pause has this long to show its cause (the plate check's message, a door fault). */
const PAUSE_GRACE_MS = 10_000
/** The plate check's message and the pause it caused arrive this close together. */
const SAME_PAUSE_MS = 30_000
/** Bambuddy raises the plate-clear gate just after it reports the print complete. */
const FINISH_SETTLE_MS = 4_000
/** From the bed switching off to the marker, at most. */
const MAX_COOLDOWN_MS = 90 * 60_000
/** After the marker, watch the bed cool at most this long. */
const AFTER_MARKER_MS = 30 * 60_000
/** A drift that stays the same way is said again after this long. */
const DRIFT_REMIND_MS = 24 * 3600_000
/** The same notification twice within this long is a duplicate. */
const DUPLICATE_MS = 60_000
const MAX_DEVICES = 50
const RECENT_MAX = 20
const HISTORY_MAX = 20

/** A print on the go: the door matters, a pause is news. */
const PRINTING = new Set(['RUNNING', 'PREPARE'])
const ACTIVE = new Set(['RUNNING', 'PAUSE', 'PREPARE'])

// Door faults: the front-door module's HMS codes, and print errors for the door.
const DOOR_HMS = /^03009600[0-9A-F]{8}$/
const DOOR_PRINT_ERRORS = new Set(['0300404B', '0300800F', '03008042'])
/** "The front door is open." Said already when the door's been open a while. */
const DOOR_OPEN_INFO = '0300960000030001'
/** The printer paused or aborted the print for the door. */
const DOOR_STOPS = new Set(['0300960000010001', '0300404B', '0300800F', '03008042'])

// ---- Small helpers -------------------------------------------------------------

/** @param {unknown} value @returns {number | null} */
const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

const nowIso = () => new Date().toISOString()

/** "Benchy.gcode.3mf" → "Benchy". */
/** @param {unknown} name */
function cleanName(name) {
  return typeof name === 'string' ? name.replace(/(\.gcode)?\.3mf$|\.gcode$/i, '').trim() : ''
}

/** @param {Record<string, any> | null | undefined} status */
function jobName(status) {
  return cleanName(status?.subtask_name) || cleanName(status?.gcode_file) || 'The print'
}

/** "45 s", "8 min", "1 h 5 min". */
/** @param {number} ms */
function duration(ms) {
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))} s`
  const total = Math.round(ms / 60_000)
  const hours = Math.floor(total / 60)
  const minutes = total % 60
  if (!hours) return `${minutes} min`
  return minutes ? `${hours} h ${minutes} min` : `${hours} h`
}

/** @param {number | null} celsius */
const temp = (celsius) =>
  celsius === null ? 'an unknown temperature' : `${Math.round(celsius)} °C`

/** Ends a sentence that may or may not have its full stop. */
/** @param {string} text */
const sentence = (text) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`)

/** @param {Record<string, any> | null | undefined} status */
function progressText(status) {
  const progress = num(status?.progress)
  if (progress === null) return ''
  const layer = num(status?.layer_num)
  const layers = num(status?.total_layers)
  const where = layer !== null && layers ? `, layer ${layer} of ${layers}` : ''
  return `At ${Math.round(progress)} %${where}.`
}

/**
 * An HMS error's code as Bambu writes it, upper-case: 16 hex digits for the
 * printer's HMS list, 8 for a print error. Empty if it's neither.
 * @param {Record<string, any>} error
 */
function hmsCode(error) {
  const code = String(error?.full_code ?? '').toUpperCase()
  return /^[0-9A-F]{8}([0-9A-F]{8})?$/.test(code) ? code : ''
}

/** @param {Record<string, any> | null | undefined} status */
function hmsErrors(status) {
  const list = Array.isArray(status?.hms_errors) ? status.hms_errors : []
  return list.map((error) => ({
    code: hmsCode(error),
    text: typeof error?.description === 'string' ? error.description.trim() : '',
  }))
}

/** @param {string} code */
const isDoorCode = (code) => DOOR_HMS.test(code) || DOOR_PRINT_ERRORS.has(code)

/** The id a phone is known by: from its push endpoint, so the app can work it out too. */
/** @param {string} endpoint */
export function deviceId(endpoint) {
  return createHash('sha256').update(endpoint).digest('base64url').slice(0, 22)
}

/** A push service's address: https, or http on this machine (for testing). */
/** @param {unknown} value @returns {value is string} */
function validEndpoint(value) {
  if (typeof value !== 'string' || value.length > 1024) return false
  try {
    const url = new URL(value)
    if (url.protocol === 'https:') return true
    return url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  } catch {
    return false
  }
}

/**
 * Where the app was opened, as nginx and the tunnel pass it on: the contact
 * the push services get, unless VAPID_SUBJECT says otherwise.
 * @param {import('node:http').IncomingMessage} req
 */
function requestOrigin(req) {
  const host = req.headers['x-forwarded-host'] ?? req.headers.host
  const proto = String(req.headers['x-forwarded-proto'] ?? 'http')
    .split(',')[0]
    .trim()
  if (typeof host !== 'string' || !/^[\w.-]+(:\d+)?$/.test(host)) return null
  if (proto !== 'http' && proto !== 'https') return null
  return `${proto}://${host}`
}

// ---- The module ------------------------------------------------------------------

/**
 * @typedef {object} Device  One phone signed up for notifications.
 * @property {string} id
 * @property {string} endpoint
 * @property {{ p256dh: string, auth: string }} keys
 * @property {Record<EventKey, boolean>} prefs
 * @property {string | null} origin  The app's address when it signed up.
 * @property {string} created_at
 * @property {string} updated_at
 * @property {string | null} last_sent_at
 * @property {{ message: string, at: string } | null} last_error
 */

/**
 * @typedef {object} Note  A notification to send.
 * @property {EventKey} event
 * @property {EventKey} [also]  Phones with this one on get it too: a pause for the plate or the door.
 * @property {string} title
 * @property {string} body
 * @property {string} tag  On the phone, a newer one with the same tag replaces the older.
 * @property {number} ttlS  How long the push service keeps trying a phone that's off.
 * @property {'normal' | 'high'} urgency
 */

/**
 * @typedef {object} Cooldown  The end of one print, from the bed switching off.
 * @property {string | null} job
 * @property {number} release
 * @property {number} startAt
 * @property {number | null} startBed
 * @property {[number, number, number | null][]} samples  [time, bed, chamber]
 * @property {number | null} reachedAt  When the bed reached the release temperature.
 * @property {{ at: number, bed: number | null } | null} marker  The end G-code's marker: the push-off.
 */

/**
 * @typedef {object} CooldownRecord  One measured cooldown, kept for the app.
 * @property {string} at
 * @property {number} printer_id
 * @property {string | null} job
 * @property {number} release_c
 * @property {number} waited_s  From the bed switching off to the push-off.
 * @property {number | null} needed_s  From the bed switching off to the release temperature.
 * @property {boolean} estimated  The bed hadn't got there yet: needed_s is worked out from how fast it cooled.
 * @property {number | null} bed_at_pushoff
 */

/**
 * @typedef {object} Watch  What this module tracks per printer.
 * @property {ReturnType<typeof setTimeout> | undefined} pauseTimer
 * @property {ReturnType<typeof setTimeout> | undefined} doorTimer
 * @property {boolean} doorSaid  A door notice went out for this time the door's open.
 * @property {Set<string>} doorCodes  Door faults showing, each said once.
 * @property {number} plateAt  When the plate check's message came, until a pause claims it.
 * @property {number} pausedAt  When the printer last paused.
 * @property {number} platePause  The pause (its pausedAt) the plate check caused.
 * @property {number | null} startedAt
 * @property {string | null} startedJob
 * @property {{ key: string, at: number } | null} lastComplete
 * @property {Cooldown | null} cooldown
 * @property {{ direction: 'ok' | 'short' | 'long', at: number }} drift
 */

/**
 * @param {object} options
 * @param {Map<number, { id: number, name: string | null, status: Record<string, any> | null }>} options.printers
 *   The printers the service follows, with their live status.
 * @param {(path: string) => Promise<any>} options.bambuddyJson
 * @param {(target: unknown) => boolean} options.isMarker  Whether a bed target is the end G-code's marker.
 * @param {number} options.bedMarker
 * @param {() => string} options.bambuddyState  connecting, connected or disconnected.
 * @param {string} options.stateDir
 */
export function createNotifications({
  printers,
  bambuddyJson,
  isMarker,
  bedMarker,
  bambuddyState,
  stateDir,
}) {
  const devicesPath = join(stateDir, 'devices.json')
  const vapidPath = join(stateDir, 'vapid.json')
  const historyPath = join(stateDir, 'cooldown.json')

  /** @type {ReturnType<typeof createVapid>} */
  let vapid
  /** @type {Map<string, Device>} */
  const devices = new Map()
  /** @type {Map<number, Watch>} */
  const watches = new Map()
  /** @type {{ at: string, event: EventKey, title: string, body: string, phones: number, delivered: number }[]} */
  const recent = []
  /** @type {CooldownRecord[]} */
  let history = []
  /** @type {Map<string, number>} */
  const lastByTag = new Map()
  /** @type {number | null} */
  let releaseFromBambuddy = null

  const releaseC = () => RELEASE_FROM_ENV ?? releaseFromBambuddy ?? DEFAULT_RELEASE_C
  const releaseFrom = () =>
    RELEASE_FROM_ENV !== null ? 'setting' : releaseFromBambuddy !== null ? 'bambuddy' : 'default'

  /** @param {number} id @returns {Watch} */
  function watchOf(id) {
    let watch = watches.get(id)
    if (!watch) {
      watch = {
        pauseTimer: undefined,
        doorTimer: undefined,
        doorSaid: false,
        doorCodes: new Set(),
        plateAt: 0,
        pausedAt: 0,
        platePause: -1,
        startedAt: null,
        startedJob: null,
        lastComplete: null,
        cooldown: null,
        drift: { direction: 'ok', at: 0 },
      }
      watches.set(id, watch)
    }
    return watch
  }

  /** @param {number} id */
  function printerName(id) {
    return printers.get(id)?.name ?? `Printer ${id}`
  }

  // ---- Storage ----

  let saving = Promise.resolve()
  /** One write at a time, each with everything known by then. */
  function saveDevices() {
    saving = saving
      .then(() =>
        writeAtomic(devicesPath, JSON.stringify({ devices: [...devices.values()] }, null, 2)),
      )
      .catch((err) => log('Saving the phones for notifications:', errorText(err)))
    return saving
  }

  let savingHistory = Promise.resolve()
  function saveHistory() {
    savingHistory = savingHistory
      .then(() => writeAtomic(historyPath, JSON.stringify({ cooldowns: history }, null, 2)))
      .catch((err) => log('Saving the cooldown history:', errorText(err)))
  }

  /** @param {string} path @returns {Promise<any>} */
  async function readState(path) {
    try {
      return JSON.parse(await readFile(path, 'utf8'))
    } catch (err) {
      if (/** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT') return null
      throw err
    }
  }

  /**
   * @param {unknown} input
   * @param {Record<EventKey, boolean>} [base]
   * @returns {Record<EventKey, boolean>}
   */
  function normalizePrefs(input, base) {
    const given =
      input && typeof input === 'object' ? /** @type {Record<string, unknown>} */ (input) : {}
    /** @type {Partial<Record<EventKey, boolean>>} */
    const prefs = {}
    for (const event of EVENTS) {
      const value = given[event]
      prefs[event] = typeof value === 'boolean' ? value : (base?.[event] ?? true)
    }
    return /** @type {Record<EventKey, boolean>} */ (prefs)
  }

  /** What the app sees of a phone: never its keys. */
  /** @param {Device} device */
  function publicDevice(device) {
    return {
      id: device.id,
      prefs: device.prefs,
      created_at: device.created_at,
      updated_at: device.updated_at,
      last_sent_at: device.last_sent_at,
      last_error: device.last_error,
    }
  }

  // ---- Sending ----

  /** @param {Device} device */
  function subjectFor(device) {
    if (VAPID_SUBJECT) return VAPID_SUBJECT
    if (device.origin?.startsWith('https://')) return device.origin
    return 'mailto:bambuddy-go@example.com'
  }

  /**
   * Sends to one phone and notes how it went. A phone its push service no
   * longer knows (the app was removed, or notifications turned off) is forgotten.
   * @param {Device} device @param {object} message @param {number} ttlS @param {'normal' | 'high'} urgency
   */
  async function deliver(device, message, ttlS, urgency) {
    const result = await sendPush(vapid, device, message, {
      subject: subjectFor(device),
      ttl: ttlS,
      urgency,
    })
    if (result.gone) {
      devices.delete(device.id)
      log(`Phone ${device.id} is no longer subscribed (${result.status}): forgotten`)
    } else if (result.ok) {
      device.last_sent_at = nowIso()
      device.last_error = null
    } else {
      const message = `${result.status || 'No answer'}${result.detail ? `: ${result.detail}` : ''}`
      device.last_error = { message, at: nowIso() }
      log(`Notification to phone ${device.id} failed: ${message}`)
    }
    return result
  }

  /** @param {Note} note */
  async function notify(note) {
    const now = Date.now()
    const key = `${note.tag} ${note.title}`
    const last = lastByTag.get(key)
    if (last !== undefined && now - last < DUPLICATE_MS) return
    lastByTag.set(key, now)

    const targets = [...devices.values()].filter(
      (device) => device.prefs[note.event] || (note.also !== undefined && device.prefs[note.also]),
    )
    const message = {
      title: note.title,
      body: note.body,
      tag: note.tag,
      event: note.event,
      url: '/',
    }
    const results = await Promise.all(
      targets.map((device) => deliver(device, message, note.ttlS, note.urgency)),
    )
    if (targets.length) await saveDevices()
    const delivered = results.filter((result) => result.ok).length
    recent.unshift({
      at: new Date(now).toISOString(),
      event: note.event,
      title: note.title,
      body: note.body,
      phones: targets.length,
      delivered,
    })
    recent.length = Math.min(recent.length, RECENT_MAX)
    log(
      `Notification (${note.event}) "${note.title}": ${note.body} → ${delivered} of ${targets.length} phone(s)`,
    )
  }

  /** @param {Note} note */
  const send = (note) =>
    void notify(note).catch((err) => log('Notification failed:', errorText(err)))

  // ---- Live status --------------------------------------------------------------

  /**
   * Every status change of a printer, with the status before and after.
   * @param {{ id: number, status: Record<string, any> | null }} printer
   * @param {Record<string, any> | null} prev
   * @param {Record<string, any>} next
   */
  function onStatus(printer, prev, next) {
    // Without a status to compare with, nothing can be said to have changed.
    if (!prev) return
    const watch = watchOf(printer.id)
    const was = prev.state ?? null
    const state = next.state ?? null

    if (ACTIVE.has(state) && !ACTIVE.has(was)) {
      watch.startedAt = Date.now()
      watch.startedJob = next.subtask_name ?? null
    }
    if (state === 'PAUSE' && was !== 'PAUSE') {
      watch.pausedAt = Date.now()
      claimPlatePause(watch)
      schedulePause(printer)
    }
    if (state !== 'PAUSE') {
      clearTimeout(watch.pauseTimer)
      watch.pauseTimer = undefined
    }
    watchDoor(printer, next)
    watchDoorFaults(printer, next)
    trackCooldown(printer, prev, next)
  }

  /**
   * A pause is said once its cause has had a moment to show: the plate check
   * and door faults have notices of their own.
   * @param {{ id: number, status: Record<string, any> | null }} printer
   */
  function schedulePause(printer) {
    const watch = watchOf(printer.id)
    clearTimeout(watch.pauseTimer)
    watch.pauseTimer = setTimeout(() => {
      watch.pauseTimer = undefined
      const status = printer.status
      if (status?.state !== 'PAUSE') return
      // The plate check's own notice says it paused the print.
      if (watch.platePause === watch.pausedAt) return
      const errors = hmsErrors(status)
      if (errors.some((error) => isDoorCode(error.code))) return
      const reasons = errors.map((error) => error.text).filter(Boolean)
      const why = reasons.length
        ? sentence(reasons.join('; '))
        : 'Paused on the printer, from an app, or by a pause in the file.'
      send({
        event: 'paused',
        title: `${jobName(status)} paused`,
        body: [why, progressText(status)].filter(Boolean).join(' '),
        tag: `paused-${printer.id}`,
        ttlS: 6 * 3600,
        urgency: 'high',
      })
    }, PAUSE_GRACE_MS)
  }

  /**
   * Links the plate check's message to the pause it caused, whichever of the
   * two arrives first.
   * @param {Watch} watch
   */
  function claimPlatePause(watch) {
    if (Math.abs(watch.pausedAt - watch.plateAt) < SAME_PAUSE_MS) {
      watch.platePause = watch.pausedAt
      watch.plateAt = 0
    }
  }

  /**
   * The door left open while printing, once per time it's opened.
   * @param {{ id: number, status: Record<string, any> | null }} printer
   * @param {Record<string, any>} status
   */
  function watchDoor(printer, status) {
    const watch = watchOf(printer.id)
    if (status.door_open !== true) watch.doorSaid = false
    const openWhilePrinting = status.door_open === true && PRINTING.has(status.state)
    if (!openWhilePrinting) {
      clearTimeout(watch.doorTimer)
      watch.doorTimer = undefined
      return
    }
    if (watch.doorSaid || watch.doorTimer) return
    watch.doorTimer = setTimeout(() => {
      watch.doorTimer = undefined
      const now = printer.status
      if (now?.door_open !== true || !PRINTING.has(now.state) || watch.doorSaid) return
      watch.doorSaid = true
      send({
        event: 'door',
        title: `Door open on ${printerName(printer.id)}`,
        body: `It’s been open ${duration(DOOR_OPEN_MS)} while printing ${jobName(now)}.`,
        tag: `door-${printer.id}`,
        ttlS: 2 * 3600,
        urgency: 'high',
      })
    }, DOOR_OPEN_MS)
  }

  /**
   * Door faults the printer reports: each one once while it shows.
   * @param {{ id: number }} printer
   * @param {Record<string, any>} status
   */
  function watchDoorFaults(printer, status) {
    const watch = watchOf(printer.id)
    const faults = hmsErrors(status).filter((error) => isDoorCode(error.code))
    const showing = new Set(faults.map((fault) => fault.code))
    for (const code of watch.doorCodes) if (!showing.has(code)) watch.doorCodes.delete(code)
    for (const fault of faults) {
      if (watch.doorCodes.has(fault.code)) continue
      watch.doorCodes.add(fault.code)
      // "The front door is open": already said if it's been open a while.
      if (fault.code === DOOR_OPEN_INFO && watch.doorSaid) continue
      if (status.door_open === true) watch.doorSaid = true
      const stop = DOOR_STOPS.has(fault.code)
      send({
        event: 'door',
        also: stop ? 'paused' : undefined,
        title: stop
          ? `${jobName(status)} stopped for the door`
          : `Door problem on ${printerName(printer.id)}`,
        body: fault.text
          ? sentence(fault.text)
          : `The printer reports a door fault (HMS ${fault.code}).`,
        tag: `door-fault-${printer.id}`,
        ttlS: 6 * 3600,
        urgency: 'high',
      })
    }
  }

  // ---- Cooldown ----------------------------------------------------------------

  /**
   * Follows the end of a print: the bed switching off (the printer's own end
   * G-code), the marker (the push-off, in Bambuddy's injected end G-code), and
   * the bed reaching the release temperature, before or after the marker.
   * @param {{ id: number }} printer
   * @param {Record<string, any>} prev
   * @param {Record<string, any>} next
   */
  function trackCooldown(printer, prev, next) {
    const watch = watchOf(printer.id)
    const temps = next.temperatures ?? {}
    const target = num(temps.bed_target)
    const bed = num(temps.bed)
    const prevTarget = num(prev.temperatures?.bed_target)
    const now = Date.now()
    const release = releaseC()

    if (
      !watch.cooldown &&
      next.state === 'RUNNING' &&
      prevTarget !== null &&
      target !== null &&
      prevTarget >= release &&
      target < release
    ) {
      watch.cooldown = {
        job: next.subtask_name ?? null,
        release,
        startAt: now,
        startBed: bed,
        samples: [],
        reachedAt: null,
        marker: null,
      }
    }
    const cooldown = watch.cooldown
    if (!cooldown) return

    if (bed !== null) {
      const last = cooldown.samples.at(-1)
      if (!last || now - last[0] >= 5_000) cooldown.samples.push([now, bed, num(temps.chamber)])
      if (cooldown.reachedAt === null && bed <= cooldown.release) cooldown.reachedAt = now
    }

    if (!cooldown.marker) {
      if (next.state === 'RUNNING' && isMarker(target)) {
        cooldown.marker = { at: now, bed: bed ?? cooldown.samples.at(-1)?.[1] ?? null }
      } else if (next.state !== 'RUNNING' || now - cooldown.startAt > MAX_COOLDOWN_MS) {
        // No marker: no FarmLoop end G-code, or the print didn't finish.
        watch.cooldown = null
        return
      } else {
        return
      }
    }

    // After the push-off: done once the bed is cool, or it heats up again for
    // the next print, or it's taking far too long.
    const reheating = target !== null && target >= cooldown.release
    const marker = cooldown.marker
    if (cooldown.reachedAt !== null || reheating || now - marker.at > AFTER_MARKER_MS) {
      watch.cooldown = null
      evaluateCooldown(printer.id, cooldown, marker)
    }
  }

  /**
   * How much longer the bed needs to reach `release`, from how fast it cooled
   * over the last minute or more: Newton's law of cooling towards the
   * chamber's temperature, or a straight line when that isn't known or is
   * too warm (which comes out short). Null if it isn't cooling.
   * @param {Cooldown['samples']} samples @param {number} release
   */
  function remainingMs(samples, release) {
    const last = samples.at(-1)
    if (!last) return null
    let earlier = null
    for (let i = samples.length - 2; i >= 0; i--) {
      if (last[0] - samples[i][0] >= 60_000) {
        earlier = samples[i]
        break
      }
    }
    if (!earlier) return null
    const [t1, b1] = earlier
    const [t2, b2, ambient] = last
    if (b2 <= release) return 0
    if (b1 <= b2) return null
    if (ambient !== null && release - ambient >= 2) {
      const k = Math.log((b1 - ambient) / (b2 - ambient)) / (t2 - t1)
      return Math.log((b2 - ambient) / (release - ambient)) / k
    }
    return (b2 - release) / ((b1 - b2) / (t2 - t1))
  }

  /**
   * Compares the wait before the push-off with the time the bed needed, and
   * says so when they've drifted apart: once when it happens, again daily
   * while it lasts.
   * @param {number} printerId @param {Cooldown} cooldown @param {{ at: number, bed: number | null }} marker
   */
  function evaluateCooldown(printerId, cooldown, marker) {
    const watch = watchOf(printerId)
    const now = Date.now()
    const waited = marker.at - cooldown.startAt
    let needed = cooldown.reachedAt !== null ? cooldown.reachedAt - cooldown.startAt : null
    let estimated = false
    if (needed === null) {
      const last = cooldown.samples.at(-1)
      const rest = remainingMs(cooldown.samples, cooldown.release)
      if (last && rest !== null) {
        needed = last[0] - cooldown.startAt + rest
        estimated = true
      }
    }

    history.unshift({
      at: new Date(now).toISOString(),
      printer_id: printerId,
      job: cleanName(cooldown.job) || null,
      release_c: cooldown.release,
      waited_s: Math.round(waited / 1000),
      needed_s: needed === null ? null : Math.round(needed / 1000),
      estimated,
      bed_at_pushoff: marker.bed,
    })
    history = history.slice(0, HISTORY_MAX)
    saveHistory()
    log(
      `Cooldown on printer ${printerId}: waited ${duration(waited)}, ` +
        (needed === null
          ? `bed above ${cooldown.release} °C and not cooling`
          : `${estimated ? 'needs about' : 'needed'} ${duration(needed)} to reach ${cooldown.release} °C`),
    )
    if (needed === null) return

    const drift = waited - needed
    /** @type {'ok' | 'short' | 'long'} */
    const direction =
      drift < -COOLDOWN_MARGIN_MS ? 'short' : drift > COOLDOWN_MARGIN_MS ? 'long' : 'ok'
    const previous = watch.drift
    watch.drift = { direction, at: now }
    if (direction === 'ok') return
    if (previous.direction === direction && now - previous.at < DRIFT_REMIND_MS) {
      watch.drift = previous // Keep the time it was last said.
      return
    }

    const job = cleanName(cooldown.job) || 'The print'
    const gap = duration(Math.abs(drift))
    const release = `${cooldown.release} °C`
    send(
      direction === 'short'
        ? {
            event: 'cooldown',
            title: 'Cooldown wait too short',
            body:
              `${job}: pushed off at ${temp(marker.bed)} after ${duration(waited)}. ` +
              `The bed ${estimated ? 'needs about' : 'took'} ${duration(needed)} to cool to ${release}, ` +
              `${gap} longer than the end G-code waits.`,
            tag: `cooldown-${printerId}`,
            ttlS: 24 * 3600,
            urgency: 'normal',
          }
        : {
            event: 'cooldown',
            title: 'Cooldown wait longer than needed',
            body:
              `${job}: the bed was down to ${release} after ${duration(needed)}, ` +
              `but the end G-code waited ${duration(waited)} before the push-off. About ${gap} could go.`,
            tag: `cooldown-${printerId}`,
            ttlS: 24 * 3600,
            urgency: 'normal',
          },
    )
  }

  // ---- Bambuddy's events -------------------------------------------------------

  /** @param {any} message  Anything Bambuddy sends over its WebSocket but printer_status. */
  function onMessage(message) {
    const printerId = num(message?.printer_id)
    if (message?.type === 'print_complete' && printerId !== null) {
      void onPrintComplete(printerId, message.data ?? {}).catch((err) =>
        log('Print complete notification:', errorText(err)),
      )
    } else if (message?.type === 'plate_not_empty' && printerId !== null) {
      onPlateNotEmpty(printerId, String(message.message ?? ''))
    } else if (message?.type === 'queue_item_failed') {
      void onQueueItemFailed(message).catch((err) => log('Queue job notification:', errorText(err)))
    }
  }

  /**
   * A print ended. `status` is the printer's own word: completed, failed or
   * aborted (stopped on the printer or from an app).
   * @param {number} printerId @param {Record<string, any>} data
   */
  async function onPrintComplete(printerId, data) {
    const printer = printers.get(printerId)
    if (!printer) return
    const watch = watchOf(printerId)
    const status = String(data.status ?? 'completed')
    const job = cleanName(data.subtask_name) || cleanName(data.filename) || jobName(printer.status)
    const key = `${status} ${job}`
    const now = Date.now()
    if (watch.lastComplete?.key === key && now - watch.lastComplete.at < 5 * 60_000) return
    watch.lastComplete = { key, at: now }
    const sameJob = watch.startedJob === null || cleanName(watch.startedJob) === job
    const took = watch.startedAt !== null && sameJob ? now - watch.startedAt : null
    watch.startedAt = null

    if (status === 'completed') {
      await sleep(FINISH_SETTLE_MS)
      const next = await whatsNext(printerId)
      send({
        event: 'finished',
        title: `${job} finished`,
        body:
          [took !== null ? `Took ${duration(took)}.` : '', next].filter(Boolean).join(' ') ||
          `Finished on ${printerName(printerId)}.`,
        tag: `finished-${printerId}`,
        ttlS: 12 * 3600,
        urgency: 'normal',
      })
      return
    }

    // Stopped for the door: the door notice has said so.
    const errors = hmsErrors(printer.status)
    if (errors.some((error) => DOOR_STOPS.has(error.code))) return
    const stopped = status !== 'failed'
    const reasons = errors.map((error) => error.text).filter(Boolean)
    const why = reasons.length
      ? sentence(reasons.join('; '))
      : stopped
        ? 'Stopped on the printer or from an app.'
        : ''
    send({
      event: 'paused',
      title: stopped ? `${job} stopped` : `${job} failed`,
      body:
        [why, progressText(printer.status)].filter(Boolean).join(' ') ||
        'The printer gave no reason.',
      tag: `ended-${printerId}`,
      ttlS: 12 * 3600,
      urgency: 'high',
    })
  }

  /** What happens after a finished print: the plate to clear, or the next job by itself. */
  /** @param {number} printerId */
  async function whatsNext(printerId) {
    try {
      const [status, pending] = await Promise.all([
        bambuddyJson(`/printers/${printerId}/status`),
        bambuddyJson(`/queue/?status=pending&printer_id=${printerId}`),
      ])
      const waiting = Array.isArray(pending) ? pending.length : 0
      const jobs = waiting === 1 ? '1 waiting' : `${waiting} waiting`
      if (status?.awaiting_plate_clear) {
        return waiting
          ? `Clear the plate to start the next job (${jobs}).`
          : 'Ready to come off the plate.'
      }
      return waiting ? `The next job starts by itself (${jobs}).` : ''
    } catch (err) {
      log(`Couldn't read what's next on printer ${printerId}:`, errorText(err))
      return ''
    }
  }

  /**
   * Bambuddy's plate check (on for the printer in Bambuddy) found something
   * as a print started, and paused it.
   * @param {number} printerId @param {string} text  Bambuddy's own message.
   */
  function onPlateNotEmpty(printerId, text) {
    const watch = watchOf(printerId)
    const status = printers.get(printerId)?.status
    watch.plateAt = Date.now()
    if (status?.state === 'PAUSE') claimPlatePause(watch)
    const diff = /Diff:\s*([\d.]+)\s*%/.exec(text)?.[1]
    send({
      event: 'plate',
      also: 'paused',
      title: 'Something’s on the plate',
      body:
        `${printerName(printerId)} paused ${jobName(status)} as it started: Bambuddy’s camera ` +
        `check found something on the plate${diff ? ` (${diff} % different from empty)` : ''}.`,
      tag: `plate-${printerId}`,
      ttlS: 6 * 3600,
      urgency: 'high',
    })
  }

  /** A queued job Bambuddy couldn't send to the printer. */
  /** @param {any} message */
  async function onQueueItemFailed(message) {
    const id = num(message.queue_item_id)
    let name = 'a queued job'
    if (id !== null) {
      try {
        const item = await bambuddyJson(`/queue/${id}`)
        name =
          item?.label || item?.archive_name || cleanName(item?.library_file_name) || `job ${id}`
      } catch {
        // The name is only a nicety.
      }
    }
    const reason = typeof message.reason === 'string' && message.reason.trim() ? message.reason : ''
    send({
      event: 'paused',
      title: `Couldn’t start ${name}`,
      body: reason ? sentence(reason) : 'Bambuddy couldn’t send it to the printer.',
      tag: `queue-failed-${id ?? 'job'}`,
      ttlS: 6 * 3600,
      urgency: 'high',
    })
  }

  /** Bambuddy's release temperature for parts ("bed cooled" threshold). Nothing else is kept. */
  async function refreshRelease() {
    if (RELEASE_FROM_ENV !== null) return
    try {
      const settings = await bambuddyJson('/settings/')
      const value = Number(settings?.bed_cooled_threshold)
      if (Number.isFinite(value) && value > 0) releaseFromBambuddy = value
    } catch (err) {
      log('Couldn’t read Bambuddy’s bed-cooled temperature:', errorText(err))
    }
  }

  // ---- HTTP API for the app (under /notifications/) ---------------------------

  function config() {
    return {
      public_key: vapid.publicKey,
      bambuddy: bambuddyState(),
      phones: devices.size,
      door_open_s: DOOR_OPEN_MS / 1000,
      cooldown: {
        release_c: releaseC(),
        release_from: releaseFrom(),
        margin_min: COOLDOWN_MARGIN_MS / 60_000,
        bed_marker: bedMarker,
        history: history.slice(0, 5),
      },
      recent: recent.slice(0, 10),
    }
  }

  /** @param {string} id */
  function findDevice(id) {
    const device = devices.get(id)
    if (!device) throw new HttpError(404, 'This phone isn’t signed up for notifications.')
    return device
  }

  /**
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {URL} url
   */
  async function route(req, res, url) {
    const path = url.pathname
    const method = req.method ?? 'GET'

    if (method === 'GET' && path === '/notifications/config') return sendJson(res, 200, config())

    // The push service replaced a phone's subscription (from the service worker).
    if (method === 'POST' && path === '/notifications/replace') {
      const body = await readJson(req)
      const subscription = body.subscription
      if (!validEndpoint(subscription?.endpoint) || !validKeys(subscription?.keys)) {
        throw new HttpError(400, 'That isn’t a push subscription.')
      }
      const oldId = validEndpoint(body.old_endpoint) ? deviceId(body.old_endpoint) : null
      const id = deviceId(subscription.endpoint)
      const base = (oldId && devices.get(oldId)) || devices.get(id)
      if (!base) throw new HttpError(404, 'This phone isn’t signed up for notifications.')
      if (oldId) devices.delete(oldId)
      /** @type {Device} */
      const device = {
        ...base,
        id,
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
        updated_at: nowIso(),
      }
      devices.set(id, device)
      await saveDevices()
      log(`Phone ${oldId ?? id} has a new subscription: now ${id}`)
      return sendJson(res, 200, publicDevice(device))
    }

    const match = /^\/notifications\/devices\/([\w-]{22})(\/test)?$/.exec(path)
    if (!match) throw new HttpError(404, 'Not found.')
    const [, id, test] = match

    if (test) {
      if (method !== 'POST') throw new HttpError(405, 'Use POST.')
      const device = findDevice(id)
      const result = await deliver(
        device,
        {
          title: 'Test notification',
          body: 'Notifications from Bambuddy Go reach this phone.',
          tag: 'test',
          event: 'test',
          url: '/',
        },
        300,
        'high',
      )
      await saveDevices()
      if (result.gone) {
        throw new HttpError(
          410,
          'The push service no longer knows this phone. Turn notifications on again.',
        )
      }
      if (!result.ok) {
        const said = result.status ? `answered ${result.status}` : 'didn’t answer'
        throw new HttpError(
          502,
          `The push service ${said}${result.detail ? `: ${result.detail}` : '.'}`,
        )
      }
      return sendJson(res, 200, publicDevice(device))
    }

    if (method === 'GET') return sendJson(res, 200, publicDevice(findDevice(id)))

    if (method === 'DELETE') {
      if (devices.delete(id)) {
        await saveDevices()
        log(`Phone ${id} turned notifications off`)
      }
      res.writeHead(204, { 'Cache-Control': 'no-store' })
      return res.end()
    }

    if (method === 'PUT') {
      const body = await readJson(req)
      const existing = devices.get(id)
      const subscription = body.subscription
      let endpoint = existing?.endpoint
      let keys = existing?.keys
      if (subscription !== undefined) {
        if (!validEndpoint(subscription?.endpoint) || deviceId(subscription.endpoint) !== id) {
          throw new HttpError(400, 'That subscription isn’t this phone’s.')
        }
        if (!validKeys(subscription.keys))
          throw new HttpError(400, 'That subscription’s keys aren’t valid.')
        endpoint = subscription.endpoint
        keys = { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth }
      }
      if (!endpoint || !keys)
        throw new HttpError(404, 'This phone isn’t signed up for notifications.')
      if (!existing && devices.size >= MAX_DEVICES) {
        throw new HttpError(409, `${MAX_DEVICES} phones are signed up already.`)
      }
      const now = nowIso()
      /** @type {Device} */
      const device = {
        id,
        endpoint,
        keys,
        prefs: normalizePrefs(body.prefs, existing?.prefs),
        origin: requestOrigin(req) ?? existing?.origin ?? null,
        created_at: existing?.created_at ?? now,
        updated_at: now,
        last_sent_at: existing?.last_sent_at ?? null,
        last_error: existing?.last_error ?? null,
      }
      devices.set(id, device)
      await saveDevices()
      if (!existing) log(`Phone ${id} turned notifications on`)
      return sendJson(res, existing ? 200 : 201, publicDevice(device))
    }

    throw new HttpError(405, 'Not allowed.')
  }

  // ---- Start -----------------------------------------------------------------------

  /** Reads (or makes) the keys and the phones. Throws if STATE_DIR can't be used. */
  async function start() {
    await mkdir(stateDir, { recursive: true })
    await writeAtomic(join(stateDir, '.write-test'), 'ok')
    await rm(join(stateDir, '.write-test'))

    let keys = await readState(vapidPath)
    if (!keys?.publicKey || !keys?.privateJwk) {
      keys = generateVapidKeys()
      // The private key: readable by this service only.
      await writeAtomic(vapidPath, JSON.stringify(keys, null, 2), 0o600)
      log('Made new push keys for notifications. Phones signed up before must turn them on again.')
    }
    vapid = createVapid(keys)

    const saved = await readState(devicesPath)
    for (const device of saved?.devices ?? []) {
      if (
        typeof device?.id !== 'string' ||
        !validEndpoint(device.endpoint) ||
        !validKeys(device.keys)
      ) {
        continue
      }
      devices.set(device.id, { ...device, prefs: normalizePrefs(device.prefs) })
    }
    const savedHistory = await readState(historyPath)
    history = Array.isArray(savedHistory?.cooldowns)
      ? savedHistory.cooldowns.slice(0, HISTORY_MAX)
      : []

    setInterval(() => void refreshRelease(), 3600_000).unref()
    log(`Notifications: ${devices.size} phone(s) signed up`)
  }

  return {
    start,
    /** Bambuddy's connection (re)opened. */
    onConnected: () => void refreshRelease(),
    onStatus,
    onMessage,
    route,
  }
}
