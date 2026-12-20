import { useEffect } from 'react'
import { getSocket } from '../api/socket'
import { SIGNIN_PATH } from '../config'

/**
 * Shown when Cloudflare Access wants a new sign-in. The button goes to /signin,
 * not location.reload(): a reload would be answered by the service worker's
 * cached page and never reach Cloudflare (PLAN §8).
 */
export function SessionExpired() {
  useEffect(() => getSocket().stop(), [])

  return (
    <main className="pt-safe pb-safe px-safe flex min-h-dvh flex-col items-center justify-center text-center">
      <div className="max-w-sm space-y-4">
        <h1 className="text-2xl font-semibold">Session expired</h1>
        <p className="text-muted">
          Your Cloudflare sign-in has run out. Sign in again to keep checking on your printer.
        </p>
        <a
          href={SIGNIN_PATH}
          className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-accent px-5 text-base font-semibold text-accent-ink"
        >
          Sign in again
        </a>
      </div>
    </main>
  )
}
