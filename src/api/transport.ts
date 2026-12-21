import { API_BASE } from '../config'
import { ApiError, isAbortError, OfflineError, SessionExpiredError } from './errors'

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

export interface RequestOptions {
  query?: Record<string, string | number | boolean | null | undefined>
  body?: unknown
  signal?: AbortSignal
}

/** How requests reach Bambuddy. Swapped for fixtures in mock mode. */
export interface Transport {
  request<T>(method: HttpMethod, path: string, options?: RequestOptions): Promise<T>
  /** A multipart upload of `file` as the `file` field, reporting progress from 0 to 1. */
  upload<T>(
    path: string,
    file: File,
    query: RequestOptions['query'],
    onProgress: (fraction: number) => void,
  ): Promise<T>
}

/**
 * Headers added to every request. Empty while Bambuddy's own login is off.
 * If it is turned on later, nginx injects the API key, so the browser still
 * sends nothing here (PLAN §9). Kept as the one place to change if that moves.
 */
function authHeaders(): Record<string, string> {
  return {}
}

export function buildPath(path: string, query?: RequestOptions['query']): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) params.set(key, String(value))
  }
  const search = params.toString()
  return `${API_BASE}${path}${search ? `?${search}` : ''}`
}

function errorMessage(detail: unknown, status: number): string {
  if (detail && typeof detail === 'object' && 'detail' in detail) {
    const inner = (detail as { detail: unknown }).detail
    if (typeof inner === 'string') return inner
  }
  return `Bambuddy returned HTTP ${status}.`
}

/**
 * Turns a fetch Response into data or one of three errors:
 * - SessionExpiredError: Cloudflare Access wants us to sign in again.
 * - OfflineError: Cloudflare could not reach the tunnel or Bambuddy.
 * - ApiError: Bambuddy itself answered with an error.
 */
export async function parseResponse<T>(res: Response): Promise<T> {
  // With `redirect: 'manual'`, Access's redirect to its login page shows up as
  // an opaque redirect instead of a CORS failure that looks like being offline.
  if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
    throw new SessionExpiredError()
  }

  const contentType = res.headers.get('content-type') ?? ''
  const isJson = contentType.includes('application/json')
  const isHtml = contentType.includes('text/html')

  if (res.ok) {
    if (res.status === 204) return undefined as T
    if (isJson) return (await res.json()) as T
    if (contentType.startsWith('image/')) return (await res.blob()) as T
    // An HTML page where JSON was expected is an Access login or block page.
    if (isHtml) throw new SessionExpiredError()
    return (await res.text()) as T
  }

  // Cloudflare's own error pages (502, 503, 504, 52x) are HTML: tunnel or Bambuddy down.
  if (res.status >= 500 && !isJson) throw new OfflineError()
  if ((res.status === 401 || res.status === 403) && isHtml) throw new SessionExpiredError()

  const detail = isJson ? await res.json().catch(() => undefined) : undefined
  throw new ApiError(res.status, errorMessage(detail, res.status), detail)
}

export const httpTransport: Transport = {
  async request<T>(method: HttpMethod, path: string, options: RequestOptions = {}) {
    const headers: Record<string, string> = { Accept: 'application/json', ...authHeaders() }
    let body: BodyInit | undefined
    if (options.body instanceof FormData) {
      body = options.body
    } else if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(options.body)
    }

    let res: Response
    try {
      res = await fetch(buildPath(path, options.query), {
        method,
        headers,
        body,
        signal: options.signal,
        credentials: 'same-origin',
        redirect: 'manual',
        cache: 'no-store',
      })
    } catch (err) {
      if (isAbortError(err)) throw err
      throw new OfflineError()
    }
    return parseResponse<T>(res)
  },

  // XMLHttpRequest rather than fetch, because only XHR reports upload progress,
  // which matters for a large file over cellular. XHR can't refuse redirects,
  // so a Cloudflare sign-in shows up as a network error or an HTML answer;
  // the caller's follow-up REST call (see client.ts) sorts out which.
  upload<T>(
    path: string,
    file: File,
    query: RequestOptions['query'],
    onProgress: (fraction: number) => void,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', buildPath(path, query))
      xhr.withCredentials = true
      for (const [name, value] of Object.entries(authHeaders())) xhr.setRequestHeader(name, value)
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) onProgress(event.loaded / event.total)
      }
      xhr.onerror = () => reject(new OfflineError())
      xhr.onload = () => {
        const headers = new Headers({ 'content-type': xhr.getResponseHeader('content-type') ?? '' })
        const res = new Response(xhr.status === 204 ? null : xhr.responseText, {
          status: xhr.status,
          headers,
        })
        parseResponse<T>(res).then(resolve, reject)
      }
      const form = new FormData()
      form.append('file', file)
      xhr.send(form)
    })
  },
}

let current: Transport = httpTransport

export function setTransport(transport: Transport): void {
  current = transport
}

export function getTransport(): Transport {
  return current
}
