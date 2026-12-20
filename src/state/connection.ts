import { useSyncExternalStore } from 'react'

/** What the last REST call told us about reaching Bambuddy. */
export type ApiState = 'unknown' | 'ok' | 'offline' | 'session-expired'

/** The live WebSocket connection. `paused` means the app is in the background. */
export type SocketState = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'paused'

export interface ConnectionState {
  api: ApiState
  socket: SocketState
  /** When a REST call last succeeded (ms since epoch). */
  lastOkAt: number | null
  /** When the WebSocket last delivered a message (ms since epoch). */
  lastLiveAt: number | null
}

let state: ConnectionState = { api: 'unknown', socket: 'idle', lastOkAt: null, lastLiveAt: null }
const listeners = new Set<() => void>()

function update(patch: Partial<ConnectionState>): void {
  state = { ...state, ...patch }
  listeners.forEach((listener) => listener())
}

export function reportApi(api: ApiState): void {
  // An expired session stays expired until the page reloads through /signin.
  if (state.api === 'session-expired') return
  if (api === 'ok') update({ api, lastOkAt: Date.now() })
  else if (api !== state.api) update({ api })
}

export function reportSocket(socket: SocketState): void {
  if (socket !== state.socket) update({ socket })
}

export function reportLive(): void {
  update({ lastLiveAt: Date.now() })
}

export function getConnection(): ConnectionState {
  return state
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Subscribe to one slice of the connection state. Pick a primitive to avoid extra renders. */
export function useConnection<T>(select: (s: ConnectionState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state))
}
