/** True when running on fixture data (`npm run dev:mock`). Never talks to Bambuddy. */
export const IS_MOCK = import.meta.env.VITE_MOCK === '1'

/** Everything Bambuddy serves lives under this prefix on the same origin. */
export const API_BASE = '/api/v1'

/** Where the "Sign in again" button goes. The service worker never answers it (PLAN §8). */
export const SIGNIN_PATH = '/signin'

/**
 * Live camera frame rates on offer. Bambuddy defaults to 10 and allows up to 30
 * for the P2S, but MJPEG is heavy on cellular, so the app stays at 10 or below.
 */
export const CAMERA_FPS_OPTIONS = [2, 5, 10] as const
export type CameraFps = (typeof CAMERA_FPS_OPTIONS)[number]
export const DEFAULT_CAMERA_FPS: CameraFps = 5

/** Pause between snapshots. Bambuddy's own camera wall polls every 8 s. */
export const SNAPSHOT_INTERVAL_MS = 8_000
/** After a failed snapshot, try again sooner. Bambuddy asks for 2 s when the camera is busy. */
export const SNAPSHOT_RETRY_MS = 3_000

// Measured on a P2S (PLAN §5.2), for the data estimates under the camera.
/** One frame of the live MJPEG stream: 150–200 KB depending on the scene; the higher figure. */
export const LIVE_FRAME_BYTES = 200_000
/** One full-quality snapshot, and how long Bambuddy takes to capture it. */
export const SNAPSHOT_BYTES = 235_000
export const SNAPSHOT_CAPTURE_MS = 2_500

/** How often to refresh the printer's queue items while the printer view is open. */
export const QUEUE_REFRESH_MS = 30_000
