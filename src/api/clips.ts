// Clips of the last few minutes of each print (PLAN §7.7), recorded by the
// capture service and served under /clips/.
import { IS_MOCK } from '../config'
import { mockImage } from './camera'
import { captureRequest } from './captureService'

/** What ended the recording: the print finished, failed or paused. */
export type ClipReason = 'finish' | 'fail' | 'pause'

/** One saved clip (capture/clips.mjs). */
export interface Clip {
  id: string
  reason: ClipReason
  printer_id: number
  printer_name: string | null
  job: string | null
  /** The queue job that was printing; null for a print started elsewhere. */
  queue_item_id: number | null
  /** When the printer reported the finish, failure or pause. */
  trigger_at: string
  started_at: string
  ended_at: string
  duration_s: number
  /** Camera frames in it. */
  frames: number
  fps: number
  bytes: number
}

export interface ClipRecorder {
  printer_id: number
  printer_name: string | null
  /** Holding the camera stream: the printer is printing. */
  recording: boolean
  /** Should be recording, but the camera stream is down (it keeps trying). */
  camera_down: boolean
  /** Recording the last few seconds of a clip. */
  saving: boolean
  buffered_s: number
  buffered_bytes: number
}

export interface ClipStatus {
  enabled: boolean
  /** Why clips aren't being recorded. */
  off_reason: string | null
  printers: ClipRecorder[]
  last_clip: { id: string; at: string } | null
  last_error: { message: string; at: string } | null
  /** Length of a clip before the finish, failure or pause. */
  clip_seconds: number
  fps: number
  /** 0: no limit. */
  keep_days: number
  max_bytes: number
  count: number
  bytes: number
}

export interface ClipList {
  status: ClipStatus
  /** Newest first. */
  clips: Clip[]
}

export const getClips = () => captureRequest<ClipList>('GET', '/clips/list')

/** The video. Clips never change, so the browser keeps them. */
export function clipVideoUrl(id: string): string | null {
  if (IS_MOCK) return null
  return `/clips/${encodeURIComponent(id)}.mp4`
}

/** The frame when the printer finished, failed or paused. */
export function clipPosterUrl(id: string): string {
  if (IS_MOCK) return mockImage('Print clip')
  return `/clips/${encodeURIComponent(id)}.jpg`
}
