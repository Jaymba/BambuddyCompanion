import { useCallback, useState } from 'react'

// Per-device preferences in localStorage. Storage can be missing or throw (private
// browsing, cleared site data), so every access is guarded and the app works without it.
// Only for conveniences like the camera mode; never for anything that must persist.

const PREFIX = 'bambuddy-go.'

export function readStored<T>(key: string, fallback: T, isValid: (value: unknown) => boolean): T {
  try {
    const raw = window.localStorage.getItem(PREFIX + key)
    if (raw === null) return fallback
    const value: unknown = JSON.parse(raw)
    return isValid(value) ? (value as T) : fallback
  } catch {
    return fallback
  }
}

export function writeStored(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    // Storage unavailable or full: the choice lasts until the app closes.
  }
}

/** useState that is remembered on this device. `isValid` rejects stale or corrupt values. */
export function useStoredState<T>(
  key: string,
  fallback: T,
  isValid: (value: unknown) => boolean,
): readonly [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => readStored(key, fallback, isValid))
  const update = useCallback(
    (next: T) => {
      setValue(next)
      writeStored(key, next)
    },
    [key],
  )
  return [value, update] as const
}
