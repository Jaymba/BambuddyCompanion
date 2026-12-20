import {
  CAMERA_FPS_OPTIONS,
  type CameraFps,
  DEFAULT_CAMERA_FPS,
  LIVE_FRAME_BYTES,
  SNAPSHOT_BYTES,
  SNAPSHOT_CAPTURE_MS,
  SNAPSHOT_INTERVAL_MS,
} from '../../config'
import { useStoredState } from '../../lib/storage'

export type CameraMode = 'snapshot' | 'live'

export interface CameraPrefs {
  mode: CameraMode
  fps: CameraFps
}

/** Snapshot first: Safari can't tell cellular from Wi-Fi, so start with the light option. */
const DEFAULT_PREFS: CameraPrefs = { mode: 'snapshot', fps: DEFAULT_CAMERA_FPS }

function isCameraPrefs(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const { mode, fps } = value as Partial<CameraPrefs>
  return (
    (mode === 'snapshot' || mode === 'live') &&
    (CAMERA_FPS_OPTIONS as readonly number[]).includes(fps as number)
  )
}

/** The camera mode and frame rate, remembered on this device. */
export function useCameraPrefs() {
  return useStoredState<CameraPrefs>('camera', DEFAULT_PREFS, isCameraPrefs)
}

/** Rough data use in bytes per second, from frame sizes measured on a P2S. */
export function cameraBytesPerSecond(prefs: CameraPrefs): number {
  if (prefs.mode === 'live') return prefs.fps * LIVE_FRAME_BYTES
  return SNAPSHOT_BYTES / ((SNAPSHOT_INTERVAL_MS + SNAPSHOT_CAPTURE_MS) / 1000)
}
