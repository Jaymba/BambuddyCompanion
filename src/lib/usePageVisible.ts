import { useSyncExternalStore } from 'react'

function subscribe(listener: () => void): () => void {
  document.addEventListener('visibilitychange', listener)
  return () => document.removeEventListener('visibilitychange', listener)
}

/**
 * Whether the app is on screen. For anything that must stop *immediately* when
 * the app is hidden (the camera), also listen to `visibilitychange` directly:
 * iOS can freeze the page before React re-renders.
 */
export function usePageVisible(): boolean {
  return useSyncExternalStore(subscribe, () => document.visibilityState === 'visible')
}
