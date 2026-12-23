// Notifications in mock mode (PLAN §7.7): a stand-in for the phone's push
// subscription and for the capture service. Nothing is sent anywhere.
// `?scenario=notify-down`: the capture service isn't running.
// `?scenario=notify-install`: opened in Safari, not from the home screen.
// `?scenario=notify-unsupported`: a browser without Web Push.
// `?scenario=notify-denied`: notifications are blocked in Settings.
// `?scenario=notify-test-fails`: the push service refuses the test.
import type { PushClient } from '../../lib/push'
import { CAPTURE_NOT_RUNNING } from '../captureService'
import { ApiError, OfflineError } from '../errors'
import {
  NOTIFICATION_EVENTS,
  type NotificationConfig,
  type NotificationDevice,
  type NotificationPrefs,
  type PushSubscriptionData,
} from '../notifications'

const scenario = new URLSearchParams(window.location.search).get('scenario')
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

/** A made-up P-256 public key, the shape the real service sends. */
const SERVER_KEY = `BM${'o'.repeat(84)}`

// ---- The phone ----

let permission: NotificationPermission = scenario === 'notify-denied' ? 'denied' : 'default'
let subscription: (PushSubscriptionData & { serverKey: string }) | null = null

export const mockPushClient: PushClient = {
  support() {
    if (scenario === 'notify-install') return 'needs-install'
    if (scenario === 'notify-unsupported') return 'unsupported'
    return 'ok'
  },
  permission: () => permission,
  async requestPermission() {
    await delay(300)
    if (permission === 'default') permission = 'granted'
    return permission
  },
  async current() {
    return subscription ? structuredClone(subscription) : null
  },
  async subscribe(serverKey) {
    await delay(300)
    subscription = {
      endpoint: `https://web.push.apple.com/mock-${Math.random().toString(36).slice(2)}`,
      keys: { p256dh: `B${'p'.repeat(86)}`, auth: 'a'.repeat(22) },
      serverKey,
    }
    return structuredClone(subscription)
  },
  async unsubscribe() {
    subscription = null
  },
}

// ---- The capture service ----

const devices = new Map<string, NotificationDevice>()
/** Another phone, signed up already. */
const OTHER_PHONES = 1

function config(): NotificationConfig {
  return {
    public_key: SERVER_KEY,
    bambuddy: 'connected',
    phones: devices.size + OTHER_PHONES,
    door_open_s: 30,
    cooldown: {
      release_c: 35,
      release_from: 'bambuddy',
      margin_min: 2,
      bed_marker: 1,
      history: [
        {
          at: minutesAgo(40),
          printer_id: 1,
          job: 'Cable clips',
          release_c: 35,
          waited_s: 480,
          needed_s: 655,
          estimated: false,
          bed_at_pushoff: 39.6,
        },
        {
          at: minutesAgo(95),
          printer_id: 1,
          job: 'Cable clips',
          release_c: 35,
          waited_s: 480,
          needed_s: 610,
          estimated: true,
          bed_at_pushoff: 38.9,
        },
      ],
    },
    recent: [
      {
        at: minutesAgo(40),
        event: 'cooldown',
        title: 'Cooldown wait too short',
        body: 'Cable clips: pushed off at 40 °C after 8 min. The bed took 11 min to cool to 35 °C, 3 min longer than the end G-code waits.',
        phones: 2,
        delivered: 2,
      },
      {
        at: minutesAgo(41),
        event: 'finished',
        title: 'Cable clips finished',
        body: 'Took 38 min. The next job starts by itself (1 waiting).',
        phones: 2,
        delivered: 2,
      },
      {
        at: minutesAgo(60 * 5),
        event: 'door',
        title: 'Door open on P2S',
        body: 'It’s been open 30 s while printing Benchy.',
        phones: 1,
        delivered: 1,
      },
    ],
  }
}

function prefsFrom(input: Partial<NotificationPrefs> | undefined, base?: NotificationPrefs) {
  return Object.fromEntries(
    NOTIFICATION_EVENTS.map((event) => [event, input?.[event] ?? base?.[event] ?? true]),
  ) as NotificationPrefs
}

function find(id: string): NotificationDevice {
  const device = devices.get(id)
  if (!device) throw new ApiError(404, 'This phone isn’t signed up for notifications.')
  return device
}

export async function mockNotificationsRequest<T>(
  method: string,
  path: string,
  body: unknown,
): Promise<T> {
  await delay(path.endsWith('/test') ? 800 : 200)
  if (scenario === 'notify-down') throw new OfflineError(CAPTURE_NOT_RUNNING)

  if (method === 'GET' && path === '/config') return structuredClone(config()) as T

  const match = /^\/devices\/([\w-]+)(\/test)?$/.exec(path)
  if (!match) throw new ApiError(404, `[mock] No notifications fixture for ${method} ${path}`)
  const [, id, test] = match

  if (test) {
    const device = find(id)
    if (scenario === 'notify-test-fails') {
      device.last_error = { message: '403: BadJwtToken', at: new Date().toISOString() }
      throw new ApiError(502, 'The push service answered 403: BadJwtToken')
    }
    device.last_sent_at = new Date().toISOString()
    device.last_error = null
    console.info('[mock] Test notification sent')
    return structuredClone(device) as T
  }
  if (method === 'GET') return structuredClone(find(id)) as T
  if (method === 'DELETE') {
    devices.delete(id)
    return undefined as T
  }
  if (method === 'PUT') {
    const { subscription: sub, prefs } = body as {
      subscription?: PushSubscriptionData
      prefs?: Partial<NotificationPrefs>
    }
    const existing = devices.get(id)
    if (!existing && !sub) throw new ApiError(404, 'This phone isn’t signed up for notifications.')
    const now = new Date().toISOString()
    const device: NotificationDevice = {
      id,
      prefs: prefsFrom(prefs, existing?.prefs),
      created_at: existing?.created_at ?? now,
      updated_at: now,
      last_sent_at: existing?.last_sent_at ?? null,
      last_error: existing?.last_error ?? null,
    }
    devices.set(id, device)
    console.info(`[mock] Notifications for this phone: ${JSON.stringify(device.prefs)}`)
    return structuredClone(device) as T
  }
  throw new ApiError(405, `[mock] ${method} ${path}`)
}
