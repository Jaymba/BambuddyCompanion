/** True when running on fixture data (`npm run dev:mock`). Never talks to Bambuddy. */
export const IS_MOCK = import.meta.env.VITE_MOCK === '1'

/** Everything Bambuddy serves lives under this prefix on the same origin. */
export const API_BASE = '/api/v1'

/** Where the "Sign in again" button goes. The service worker never answers it (PLAN §8). */
export const SIGNIN_PATH = '/signin'

/**
 * Live camera frame rates on offer. Bambuddy defaults to 10 and caps the P2S at
 * 30. MJPEG is heavy on cellular (30 fps is roughly 25 GB an hour), so the data
 * estimate under the camera matters most at the top end.
 */
export const CAMERA_FPS_OPTIONS = [2, 5, 10, 30] as const
export type CameraFps = (typeof CAMERA_FPS_OPTIONS)[number]
export const DEFAULT_CAMERA_FPS: CameraFps = 5

/** Pause between snapshots. Bambuddy's own camera wall polls every 8 s. */
export const SNAPSHOT_INTERVAL_MS = 8_000
/** After a failed snapshot, try again sooner. Bambuddy asks for 2 s when the camera is busy. */
export const SNAPSHOT_RETRY_MS = 3_000

// Measured on a P2S (PLAN §5.2), for the data estimates under the camera.
/** One frame of the live MJPEG stream: 150–300 KB measured, depending on the scene and light. */
export const LIVE_FRAME_BYTES = 250_000
/** One full-quality snapshot, and how long Bambuddy takes to capture it. */
export const SNAPSHOT_BYTES = 235_000
export const SNAPSHOT_CAPTURE_MS = 2_500

/** How often to refresh the queue. Bambuddy has no queue-changed event (PLAN §7.2). */
export const QUEUE_REFRESH_MS = 30_000
/** …and while the Queue tab is open. */
export const QUEUE_REFRESH_FAST_MS = 8_000

/**
 * Limits of this printer setup, checked before a print is queued (warnings
 * only). Prints taller than `maxHeightMm`, or reaching within
 * `sideClearanceMm` of the bed's left or right edge (the plate clips), are
 * flagged.
 */
export const PRINT_LIMITS = {
  maxHeightMm: 190,
  sideClearanceMm: 5,
} as const

/**
 * Where the FarmLoop push-off can clear the plate (PLAN §6). Before a job is
 * queued with FarmLoop on, its parts are checked against these; if any check
 * fails, the job is queued with FarmLoop off (it prints normally and waits for
 * "Plate is clear"). Bed coordinates in mm: X from the left edge, Y from the
 * front.
 */
export const FARMLOOP_CLEARANCE = {
  /** Every part's back edge must be in front of this, so the toolhead can land behind the parts. */
  maxBackY: 210,
  /** The tallest print the push-off can clear. */
  maxHeightMm: 190,
  /**
   * Inner edges of the FarmLoop posts: parts must stay between them. These are
   * the plate-clip edges (X 5–251) until the posts are measured.
   */
  minX: 5,
  maxX: 251,
} as const

/** How long Stop has to be held down before it fires. */
export const HOLD_TO_CONFIRM_MS = 1_200
