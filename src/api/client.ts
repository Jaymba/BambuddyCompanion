import { reportApi } from '../state/connection'
import { ApiError, OfflineError, SessionExpiredError } from './errors'
import { getTransport, type HttpMethod, type RequestOptions } from './transport'

/** Every REST call goes through here so the connection state stays accurate. */
async function request<T>(method: HttpMethod, path: string, options?: RequestOptions): Promise<T> {
  try {
    const data = await getTransport().request<T>(method, path, options)
    reportApi('ok')
    return data
  } catch (err) {
    if (err instanceof SessionExpiredError) reportApi('session-expired')
    else if (err instanceof OfflineError) reportApi('offline')
    else if (err instanceof ApiError) reportApi('ok') // Bambuddy answered, so it is reachable.
    throw err
  }
}

/**
 * Uploads report like any other call. A failed upload can't tell an expired
 * Cloudflare session from a dropped connection (XHR follows redirects), so
 * ask once more with a plain GET, which can.
 */
async function upload<T>(
  path: string,
  file: File,
  query: RequestOptions['query'],
  onProgress: (fraction: number) => void,
): Promise<T> {
  try {
    const data = await getTransport().upload<T>(path, file, query, onProgress)
    reportApi('ok')
    return data
  } catch (err) {
    if (err instanceof ApiError) {
      reportApi('ok')
      throw err
    }
    await request('GET', '/updates/version').catch(() => {})
    throw err
  }
}

export const api = {
  upload,
  get: <T>(path: string, query?: RequestOptions['query'], signal?: AbortSignal) =>
    request<T>('GET', path, { query, signal }),
  post: <T>(path: string, body?: unknown, query?: RequestOptions['query']) =>
    request<T>('POST', path, { body, query }),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, { body }),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, { body }),
  delete: <T>(path: string) => request<T>('DELETE', path),
}
