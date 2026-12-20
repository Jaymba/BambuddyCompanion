import { API_BASE, CAMERA_FPS, IS_MOCK } from '../config'

/** A 1x1 transparent GIF. Swapping to it ends the MJPEG connection without a stray request. */
export const BLANK_IMAGE =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

const MOCK_FRAME =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="#1b2430"/><text x="80" y="49" fill="#8b98a8" font-family="sans-serif" font-size="9" text-anchor="middle">Mock camera</text></svg>`,
  )

/** Use directly as an <img src>. Bambuddy serves multipart MJPEG. */
export function cameraStreamUrl(printerId: number, fps = CAMERA_FPS): string {
  if (IS_MOCK) return MOCK_FRAME
  return `${API_BASE}/printers/${printerId}/camera/stream?fps=${fps}`
}

export function cameraSnapshotUrl(printerId: number): string {
  if (IS_MOCK) return MOCK_FRAME
  return `${API_BASE}/printers/${printerId}/camera/snapshot?t=${Date.now()}`
}

/**
 * Ask Bambuddy to stop the stream. Bambuddy ignores this while a viewer is
 * still attached, so swap the <img> to BLANK_IMAGE *before* calling it (PLAN §5.2).
 * Uses sendBeacon so it still goes out while the page is being hidden.
 */
export function requestCameraStop(printerId: number): void {
  if (IS_MOCK) return
  const url = `${API_BASE}/printers/${printerId}/camera/stop`
  if (navigator.sendBeacon?.(url)) return
  void fetch(url, { method: 'POST', keepalive: true, credentials: 'same-origin' }).catch(() => {})
}
