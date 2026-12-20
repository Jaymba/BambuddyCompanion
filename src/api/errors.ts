/** Cloudflare Access redirected us to its login page: the session has expired. */
export class SessionExpiredError extends Error {
  constructor() {
    super('Your Cloudflare Access session has expired.')
    this.name = 'SessionExpiredError'
  }
}

/** No answer from Bambuddy: no network, tunnel down, or Bambuddy not running. */
export class OfflineError extends Error {
  constructor(message = "Can't reach Bambuddy.") {
    super(message)
    this.name = 'OfflineError'
  }
}

/** Bambuddy answered with an error status. */
export class ApiError extends Error {
  readonly status: number
  readonly detail: unknown

  constructor(status: number, message: string, detail?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
  }
}

export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError'
}
