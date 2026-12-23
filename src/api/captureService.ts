// The capture service (capture/server.mjs) on the same origin: training photos
// under /training/ (PLAN §7.6) and notifications under /notifications/ (§7.7).
// It isn't Bambuddy, so its calls don't count towards the connection
// indicator: when it's missing, only its own screens say so.
import { reportApi } from '../state/connection'
import { ApiError, isAbortError, OfflineError, SessionExpiredError } from './errors'

export const CAPTURE_NOT_RUNNING =
  "Can't reach the capture service. It runs next to Bambuddy Go on the Bambuddy server (DEPLOY.md)."

/** A JSON call to the capture service; `path` includes /training or /notifications. */
export async function captureRequest<T>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  if (import.meta.env.VITE_MOCK === '1') {
    if (path.startsWith('/notifications/')) {
      const { mockNotificationsRequest } = await import('./mock/notifications')
      return mockNotificationsRequest<T>(method, path.slice('/notifications'.length), body)
    }
    const { mockTrainingRequest } = await import('./mock/training')
    return mockTrainingRequest<T>(method, path.slice('/training'.length), body)
  }
  let res: Response
  try {
    res = await fetch(path, {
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
  if (res.status === 204) return undefined as T
  // Anything but JSON is nginx's 502 page (the service isn't running) or the
  // app shell (nothing passes the path on, e.g. the dev server without CAPTURE_URL).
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
