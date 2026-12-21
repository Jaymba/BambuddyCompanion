import { API_BASE, IS_MOCK } from '../config'
import { postCameraStop } from './endpoints'

/** A 1x1 transparent GIF. Swapping to it ends the MJPEG connection without a stray request. */
export const BLANK_IMAGE =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

/** Placeholder picture for mock mode, with an optional caption. */
export function mockImage(caption = 'Mock camera'): string {
  return (
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="#1b2430"/><text x="80" y="49" fill="#8b98a8" font-family="sans-serif" font-size="9" text-anchor="middle">${caption}</text></svg>`,
    )
  )
}

/** Use directly as an <img src>. Bambuddy serves multipart MJPEG. */
export function cameraStreamUrl(printerId: number, fps: number): string {
  if (IS_MOCK) return mockImage(`Mock camera · live · ${fps} fps`)
  return `${API_BASE}/printers/${printerId}/camera/stream?fps=${fps}`
}

/**
 * Tell Bambuddy the viewer has gone. Bambuddy ignores this while a viewer is
 * still attached, so swap the <img> to BLANK_IMAGE *before* calling it (PLAN §5.2).
 * Uses sendBeacon so it still goes out while the page is being hidden.
 */
export function requestCameraStop(printerId: number): void {
  if (IS_MOCK) return
  const url = `${API_BASE}/printers/${printerId}/camera/stop`
  if (navigator.sendBeacon?.(url)) return
  void fetch(url, { method: 'POST', keepalive: true, credentials: 'same-origin' }).catch(() => {})
}

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms))

/**
 * End the shared stream and wait until Bambuddy has, so the next stream starts
 * at a new frame rate. Bambuddy keeps one stream per printer whose frame rate
 * is set by the first viewer, and keeps it for 5 s after the last viewer
 * leaves; without this, a frame-rate change would rejoin the old stream.
 * Gives up after about 3 s: another viewer, such as Bambuddy's own page, may
 * be watching, and then the stream keeps that viewer's rate (returns false).
 */
export async function releaseCameraStream(printerId: number): Promise<boolean> {
  if (IS_MOCK) return true
  for (let attempt = 0; attempt < 6; attempt++) {
    await sleep(500) // Let the old connection close first.
    try {
      const result = await postCameraStop(printerId)
      if (!result?.skipped) return true
    } catch {
      return true
    }
  }
  return false
}
