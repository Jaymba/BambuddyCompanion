// Notifications (PLAN §7.7): the capture service sends them over Web Push to
// each phone that turns them on, with that phone's own choice of events.
import { captureRequest } from './captureService'

export const NOTIFICATION_EVENTS = ['finished', 'plate', 'door', 'paused', 'cooldown'] as const
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number]
export type NotificationPrefs = Record<NotificationEvent, boolean>

/** One print's end: how long the end G-code waited before the push-off, and how long the bed needed. */
export interface CooldownRecord {
  at: string
  printer_id: number
  job: string | null
  release_c: number
  /** From the bed switching off to the push-off (the marker). */
  waited_s: number
  /** From the bed switching off to the release temperature; null if it wasn't cooling. */
  needed_s: number | null
  /** The bed hadn't got there before the next print: worked out from how fast it cooled. */
  estimated: boolean
  bed_at_pushoff: number | null
}

/** A notification the service sent. */
export interface SentNotification {
  at: string
  event: NotificationEvent
  title: string
  body: string
  /** Phones that wanted it, and how many of those the push services took it for. */
  phones: number
  delivered: number
}

export interface NotificationConfig {
  /** The server's key, for subscribing. */
  public_key: string
  bambuddy: 'connecting' | 'connected' | 'disconnected'
  /** Phones signed up, this one included. */
  phones: number
  door_open_s: number
  cooldown: {
    release_c: number
    /** bambuddy: its "bed cooled" threshold; setting: COOLDOWN_RELEASE_C; default: 35 °C. */
    release_from: 'bambuddy' | 'setting' | 'default'
    margin_min: number
    bed_marker: number
    history: CooldownRecord[]
  }
  recent: SentNotification[]
}

/** This phone as the service knows it. */
export interface NotificationDevice {
  id: string
  prefs: NotificationPrefs
  created_at: string
  updated_at: string
  last_sent_at: string | null
  last_error: { message: string; at: string } | null
}

export interface PushSubscriptionData {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

/** The phone said no to notifications, now or before (Settings → Notifications). */
export class NotificationsBlockedError extends Error {
  constructor() {
    super('Notifications are turned off for Bambuddy Go in Settings.')
    this.name = 'NotificationsBlockedError'
  }
}

const BASE = '/notifications'

export const getNotificationConfig = () =>
  captureRequest<NotificationConfig>('GET', `${BASE}/config`)

export const getNotificationDevice = (id: string) =>
  captureRequest<NotificationDevice>('GET', `${BASE}/devices/${id}`)

/** Signs this phone up (with its subscription) or changes its choices. */
export const saveNotificationDevice = (
  id: string,
  body: { subscription?: PushSubscriptionData; prefs?: Partial<NotificationPrefs> },
) => captureRequest<NotificationDevice>('PUT', `${BASE}/devices/${id}`, body)

export const deleteNotificationDevice = (id: string) =>
  captureRequest<void>('DELETE', `${BASE}/devices/${id}`)

export const sendTestNotification = (id: string) =>
  captureRequest<NotificationDevice>('POST', `${BASE}/devices/${id}/test`)
