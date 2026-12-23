import type { QueryClient } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'
import { showToast } from './toasts'

/**
 * Keeps the home-screen app up to date (PLAN §8).
 *
 * iOS looks for a new service worker only when the app is launched from cold,
 * never when it comes back from the background, and the launch that finds one
 * is already running the old version from the cache. So the app checks for
 * itself whenever it comes on screen. The service worker is built in "prompt"
 * mode: a new version downloads and then waits until the app tells it to take
 * over, which it does with a reload when nothing would be lost. That's either
 * just after the app comes on screen, where a reload reads as part of opening
 * it, or once it's in the background. Never with a sheet open, an action or
 * upload under way, or a print half set up.
 */

/** `off`: no service worker (dev, mock). `ready`: a new version is waiting to take over. */
export type UpdateStatus = 'off' | 'idle' | 'checking' | 'latest' | 'ready'

/** Checks while the app stays open, for a phone left on the camera. */
const CHECK_EVERY_MS = 60 * 60_000
/** Flicking between apps doesn't fetch sw.js every time. */
const MIN_GAP_MS = 15_000
/** How long after coming on screen a reload still reads as part of opening the app. */
const FRESH_MS = 20_000
/** While something is under way, look again this often. */
const BUSY_RETRY_MS = 3_000
/** If the new version doesn't take over, reload anyway rather than sit stuck. */
const TAKEOVER_TIMEOUT_MS = 8_000
/** Survives the reload, so the app can say it was updated. */
const UPDATED_KEY = 'bambuddy-go:updated'

let status: UpdateStatus = 'off'
let registration: ServiceWorkerRegistration | null = null
let queryClient: QueryClient | null = null
let visibleSince = Date.now()
let lastCheck = 0
let applying = false
let retryTimer: number | undefined
const holds = new Set<symbol>()
const listeners = new Set<() => void>()

const getStatus = (): UpdateStatus => status

function setStatus(next: UpdateStatus): void {
  if (next === status) return
  status = next
  listeners.forEach((listener) => listener())
}

/** Registers the service worker and starts watching for new versions. Production builds only. */
export function startUpdates(client: QueryClient): void {
  queryClient = client
  announceUpdate()
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (applying) window.location.reload()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      visibleSince = Date.now()
      void checkForUpdate()
    }
    tryApply()
  })
  window.setInterval(() => {
    if (document.visibilityState === 'visible') void checkForUpdate()
  }, CHECK_EVERY_MS)

  const register = () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        registration = reg
        setStatus('idle')
        reg.addEventListener('updatefound', () => watch(reg.installing))
        // The browser's own check at launch may already have found one.
        watch(reg.waiting)
        watch(reg.installing)
        void checkForUpdate()
      })
      .catch(() => {
        // No service worker: the app still works, just not offline or self-updating.
      })
  }
  // A first install downloads the whole app shell; let the page load first.
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}

/** Follows a new version through installing until it's waiting (or fails). */
function watch(worker: ServiceWorker | null): void {
  if (!worker) return
  const settle = () => {
    // Without a controller this is the first install, which takes over by itself.
    if (
      worker.state === 'installed' &&
      registration?.waiting === worker &&
      navigator.serviceWorker.controller
    ) {
      worker.removeEventListener('statechange', settle)
      setStatus('ready')
      tryApply()
    } else if (worker.state === 'redundant' || worker.state === 'activated') {
      worker.removeEventListener('statechange', settle)
      if (status === 'checking') {
        setStatus('idle')
        showToast('Couldn’t download the new version. Try again later.', 'danger')
      }
    }
  }
  worker.addEventListener('statechange', settle)
  settle()
}

/**
 * Asks the server for a new sw.js. `manual` (the About sheet) skips the
 * spacing between checks and reports the result.
 */
export async function checkForUpdate(manual = false): Promise<void> {
  const reg = registration
  if (!reg || applying || status === 'ready' || status === 'checking') return
  if (!manual && Date.now() - lastCheck < MIN_GAP_MS) return
  lastCheck = Date.now()
  if (manual) setStatus('checking')
  // Read afresh after the await: `watch` may have moved the status on meanwhile.
  const stillChecking = () => manual && getStatus() === 'checking'
  try {
    await reg.update()
    // A new version found is now installing; `watch` takes it from here.
    if (stillChecking() && !reg.installing && !reg.waiting) setStatus('latest')
  } catch {
    // Offline, or Cloudflare Access wants a fresh sign-in: the app says so elsewhere.
    if (stillChecking()) {
      setStatus('idle')
      showToast('Couldn’t check for updates right now.', 'danger')
    }
  }
}

function busy(): boolean {
  return (
    holds.size > 0 ||
    document.querySelector('dialog[open]') !== null ||
    (queryClient?.isMutating() ?? 0) > 0
  )
}

/** Switches to the waiting version if this is a good moment, else waits for one. */
function tryApply(): void {
  window.clearTimeout(retryTimer)
  if (status !== 'ready' || applying) return
  const onScreen = document.visibilityState === 'visible'
  // Mid-use, wait until the app goes into the background.
  if (onScreen && Date.now() - visibleSince > FRESH_MS) return
  if (busy()) {
    retryTimer = window.setTimeout(tryApply, BUSY_RETRY_MS)
    return
  }
  applyUpdate()
}

/** Tells the waiting version to take over; the page reloads when it has. */
export function applyUpdate(): void {
  const waiting = registration?.waiting
  if (!waiting || applying) return
  applying = true
  try {
    sessionStorage.setItem(UPDATED_KEY, '1')
  } catch {
    // Only the "updated" notice is lost.
  }
  waiting.postMessage({ type: 'SKIP_WAITING' })
  window.setTimeout(() => window.location.reload(), TAKEOVER_TIMEOUT_MS)
}

/** After an update's reload, says so once the app is on screen. */
function announceUpdate(): void {
  let updated: boolean
  try {
    updated = sessionStorage.getItem(UPDATED_KEY) !== null
    sessionStorage.removeItem(UPDATED_KEY)
  } catch {
    return
  }
  if (!updated) return
  const show = () => showToast('Bambuddy Go updated')
  if (document.visibilityState === 'visible') show()
  else document.addEventListener('visibilitychange', show, { once: true })
}

/** Holds back an automatic update while `active`: an upload, a print being set up. */
export function useHoldUpdates(active: boolean): void {
  useEffect(() => {
    if (!active) return
    const hold = Symbol('hold')
    holds.add(hold)
    return () => {
      holds.delete(hold)
    }
  }, [active])
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useUpdateStatus(): UpdateStatus {
  return useSyncExternalStore(subscribe, () => status)
}
