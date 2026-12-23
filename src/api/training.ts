// The capture service's training photos (PLAN §7.6), under /training/ on the
// same origin. It isn't Bambuddy, so its calls don't count towards the
// connection indicator: when it's missing, only the sorting screen says so.
import { IS_MOCK } from '../config'
import { reportApi } from '../state/connection'
import { mockImage } from './camera'
import { ApiError, isAbortError, OfflineError, SessionExpiredError } from './errors'

export const TRAINING_LABELS = ['unsorted', 'empty', 'occupied', 'discarded'] as const
/** Also the folder a photo is filed in. */
export type TrainingLabel = (typeof TRAINING_LABELS)[number]

/** One photo and what the capture service noted about it (capture/server.mjs). */
export interface TrainingPhoto {
  id: string
  /** before: end G-code started (part on the plate); after: print finished; manual: "Take a photo now". */
  kind: 'before' | 'after' | 'manual'
  label: TrainingLabel
  /** Hard cases it shows, e.g. "black-on-black". */
  tags: string[]
  taken_at: string
  /** When it was sorted in the app; null while unsorted or when filed automatically. */
  sorted_at: string | null
  printer_id: number
  printer_name: string | null
  job: string | null
  queue_item_id: number | null
  plate_type: string | null
  filament_type: string | null
  filament_color: string | null
  /** The before photo of an after photo, and the other way round. */
  pair: string | null
  trigger_delay_ms: number | null
  light_turned_on: boolean
}

export interface TrainingStatus {
  counts: Record<TrainingLabel, number>
  /** Hard-case tag counts in the two training folders. */
  tags: { empty: Record<string, number>; occupied: Record<string, number> }
  /** Whether the service is following Bambuddy's live status (and so taking photos). */
  bambuddy: 'connecting' | 'connected' | 'disconnected'
  printers: { id: number; name: string | null }[]
  last_capture: { id: string; kind: string; at: string } | null
  last_error: { message: string; at: string } | null
  bed_marker: number
}

/** The hard cases worth covering, offered as tags while sorting. */
export const HARD_CASES = [
  { tag: 'black-on-black', label: 'Black on black' },
  { tag: 'strings', label: 'Thin strings' },
  { tag: 'small-part', label: 'Small parts' },
] as const

const BASE = '/training'

export const CAPTURE_NOT_RUNNING =
  "Can't reach the capture service. It runs next to Bambuddy Go on the Bambuddy server (DEPLOY.md, Training photos)."

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  if (import.meta.env.VITE_MOCK === '1') {
    const { mockTrainingRequest } = await import('./mock/training')
    return mockTrainingRequest<T>(method, path, body)
  }
  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      redirect: 'manual',
      cache: 'no-store',
    })
  } catch (err) {
    if (isAbortError(err)) throw err
    throw new OfflineError(CAPTURE_NOT_RUNNING)
  }
  // Cloudflare Access wants a sign-in, as for every other call.
  if (res.type === 'opaqueredirect') {
    reportApi('session-expired')
    throw new SessionExpiredError()
  }
  // Anything but JSON is nginx's 502 page (the service isn't running) or the
  // app shell (nothing passes /training/ on, e.g. the dev server without CAPTURE_URL).
  if (!(res.headers.get('content-type') ?? '').includes('application/json')) {
    throw new OfflineError(CAPTURE_NOT_RUNNING)
  }
  const data = (await res.json()) as unknown
  if (!res.ok) {
    const detail = (data as { detail?: unknown } | null)?.detail
    throw new ApiError(
      res.status,
      typeof detail === 'string' ? detail : `The capture service returned HTTP ${res.status}.`,
      data,
    )
  }
  return data as T
}

export const getTrainingStatus = () => request<TrainingStatus>('GET', '/status')

export async function getTrainingPhotos(folder: TrainingLabel): Promise<TrainingPhoto[]> {
  const { photos } = await request<{ photos: TrainingPhoto[] }>(
    'GET',
    `/photos?folder=${encodeURIComponent(folder)}`,
  )
  return photos
}

/** Files a photo under `label` (moves it to that folder), with its hard-case tags. */
export const labelTrainingPhoto = (id: string, label: TrainingLabel, tags: string[]) =>
  request<TrainingPhoto>('POST', `/photos/${encodeURIComponent(id)}/label`, { label, tags })

/** Lights the chamber and photographs the plate as it is now; the photo joins the ones to sort. */
export const captureTrainingPhoto = (printerId: number) =>
  request<TrainingPhoto>('POST', '/capture', { printer_id: printerId })

/** A photo, by id. Photos never change, so the browser keeps them. */
export function trainingPhotoUrl(id: string): string {
  if (IS_MOCK) return mockImage(`Plate photo ${id}`)
  return `${BASE}/photos/${encodeURIComponent(id)}.jpg`
}
