// This phone's side of notifications (PLAN §7.7): whether it can get them,
// the permission, and its push subscription. An iPhone gets web notifications
// only in a home-screen app (iOS 16.4 and later), never in a Safari tab.
import type { PushSubscriptionData } from '../api/notifications'

/**
 * ok: can subscribe. needs-install: open from the home screen first.
 * unsupported: this browser has no Web Push. dev: no service worker (the dev
 * server registers none).
 */
export type PushSupport = 'ok' | 'needs-install' | 'unsupported' | 'dev'

/** The subscription, and the server key it was made with. */
export type CurrentSubscription = PushSubscriptionData & { serverKey: string | null }

export interface PushClient {
  support(): PushSupport
  permission(): NotificationPermission
  /** Asks to allow notifications. Call it straight from a tap, before any other await: iOS refuses otherwise. */
  requestPermission(): Promise<NotificationPermission>
  current(): Promise<CurrentSubscription | null>
  /** Subscribes with `serverKey`, replacing a subscription made with another key. */
  subscribe(serverKey: string): Promise<PushSubscriptionData>
  unsubscribe(): Promise<void>
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/**
 * The id the capture service knows this phone by: from its push endpoint, as
 * the service works it out (capture/notifications.mjs `deviceId`).
 */
export async function deviceId(endpoint: string): Promise<string> {
  const data = new TextEncoder().encode(endpoint)
  if (globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', data)
    return toBase64Url(new Uint8Array(digest)).slice(0, 22)
  }
  // No Web Crypto outside HTTPS, where push can't work either: only the mock
  // service, opened on a phone over the LAN, gets here.
  let hash = 0x811c9dc5
  for (const byte of data) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0
  return `mock${hash.toString(36)}`.padEnd(22, '0').slice(0, 22)
}

const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

/** The service worker the app registered (src/state/updates.ts), within a few seconds. */
async function registration(): Promise<ServiceWorkerRegistration> {
  const timeout = new Promise<never>((_, reject) =>
    window.setTimeout(
      () =>
        reject(new Error('The app isn’t fully set up yet. Close it completely and open it again.')),
      10_000,
    ),
  )
  return Promise.race([navigator.serviceWorker.ready, timeout])
}

function toData(subscription: PushSubscription): CurrentSubscription {
  const json = subscription.toJSON()
  const key = subscription.options.applicationServerKey
  return {
    endpoint: subscription.endpoint,
    keys: { p256dh: json.keys?.p256dh ?? '', auth: json.keys?.auth ?? '' },
    serverKey: key ? toBase64Url(new Uint8Array(key)) : null,
  }
}

const browserPushClient: PushClient = {
  support() {
    // The service worker is registered by production builds only.
    if (!import.meta.env.PROD) return 'dev'
    if (isIos() && !isStandalone()) return 'needs-install'
    const hasApis =
      window.isSecureContext &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window
    return hasApis ? 'ok' : 'unsupported'
  },
  permission() {
    return 'Notification' in window ? Notification.permission : 'denied'
  },
  requestPermission() {
    return Notification.requestPermission()
  },
  async current() {
    const reg = await registration()
    const subscription = await reg.pushManager.getSubscription()
    return subscription ? toData(subscription) : null
  },
  async subscribe(serverKey) {
    const reg = await registration()
    const existing = await reg.pushManager.getSubscription()
    if (existing) {
      const data = toData(existing)
      if (data.serverKey === serverKey) return data
      await existing.unsubscribe()
    }
    const subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: fromBase64Url(serverKey),
    })
    return toData(subscription)
  },
  async unsubscribe() {
    const reg = await registration()
    await (await reg.pushManager.getSubscription())?.unsubscribe()
  },
}

let client: PushClient = browserPushClient

/** Swapped for a stand-in in mock mode (src/api/setup.ts). */
export function setPushClient(next: PushClient): void {
  client = next
}

export function getPushClient(): PushClient {
  return client
}
