import { API_BASE } from '../config'
import { reportLive, reportSocket } from '../state/connection'
import { getVersion } from './endpoints'
import { OfflineError, SessionExpiredError } from './errors'
import type { SocketMessage } from './types'

/** The live update channel. One instance for the whole app. */
export interface LiveSocket {
  /** Connect (or reconnect right away if waiting to retry). */
  start(): void
  /** Disconnect and stop retrying. `paused` marks the app as backgrounded. */
  stop(reason?: 'paused' | 'idle'): void
  onMessage(listener: (message: SocketMessage) => void): () => void
  /** Fires on every successful connection, including reconnects. */
  onOpen(listener: () => void): () => void
}

const PING_INTERVAL_MS = 30_000 // Bambuddy's own frontend pings every 30 s.
const MAX_BACKOFF_MS = 30_000
const CLOSE_UNAUTHORIZED = 4401 // Only sent when Bambuddy's own login is on.

function socketUrl(): string {
  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws'
  return `${scheme}://${window.location.host}${API_BASE}/ws`
}

/**
 * A WebSocket can't see Cloudflare Access's redirect, so after failed
 * handshakes we make one REST call to tell "offline" from "session expired".
 * The REST client updates the connection state as a side effect.
 */
async function probe(): Promise<'ok' | 'offline' | 'session-expired'> {
  try {
    await getVersion()
    return 'ok'
  } catch (err) {
    if (err instanceof SessionExpiredError) return 'session-expired'
    if (err instanceof OfflineError) return 'offline'
    return 'ok'
  }
}

class WebSocketLiveSocket implements LiveSocket {
  private ws: WebSocket | null = null
  private running = false
  private failures = 0
  private retryTimer: number | undefined
  private pingTimer: number | undefined
  private readonly messageListeners = new Set<(message: SocketMessage) => void>()
  private readonly openListeners = new Set<() => void>()

  start(): void {
    if (this.running && this.ws) return
    this.running = true
    window.clearTimeout(this.retryTimer)
    this.connect()
  }

  stop(reason: 'paused' | 'idle' = 'idle'): void {
    this.running = false
    window.clearTimeout(this.retryTimer)
    window.clearInterval(this.pingTimer)
    const ws = this.ws
    this.ws = null
    ws?.close(1000)
    reportSocket(reason)
  }

  onMessage(listener: (message: SocketMessage) => void): () => void {
    this.messageListeners.add(listener)
    return () => this.messageListeners.delete(listener)
  }

  onOpen(listener: () => void): () => void {
    this.openListeners.add(listener)
    return () => this.openListeners.delete(listener)
  }

  private connect(): void {
    reportSocket(this.failures === 0 ? 'connecting' : 'reconnecting')
    const ws = new WebSocket(socketUrl())
    this.ws = ws
    let opened = false

    ws.onopen = () => {
      opened = true
      this.failures = 0
      reportSocket('live')
      reportLive()
      this.pingTimer = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }))
      }, PING_INTERVAL_MS)
      this.openListeners.forEach((listener) => listener())
    }

    ws.onmessage = (event) => {
      reportLive()
      let message: SocketMessage
      try {
        message = JSON.parse(String(event.data)) as SocketMessage
      } catch {
        return
      }
      if (!message || typeof message.type !== 'string' || message.type === 'pong') return
      this.messageListeners.forEach((listener) => listener(message))
    }

    ws.onclose = (event) => {
      window.clearInterval(this.pingTimer)
      if (this.ws !== ws) return // Replaced or stopped on purpose.
      this.ws = null
      if (!this.running) return
      if (event.code === CLOSE_UNAUTHORIZED) {
        // Bambuddy's login was turned on; WebSocket tokens aren't built yet (PLAN §9).
        console.warn('Bambuddy refused the WebSocket (4401). Is its login turned on?')
      }
      void this.scheduleRetry(opened)
    }
  }

  private async scheduleRetry(wasOpen: boolean): Promise<void> {
    this.failures += 1
    reportSocket('reconnecting')

    if (!wasOpen && this.failures >= 2) {
      const result = await probe()
      // start() may have reconnected while we waited.
      if (!this.running || this.ws) return
      if (result === 'session-expired') {
        this.stop('idle')
        return
      }
    }

    const base = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** (this.failures - 1))
    const delay = base * (0.8 + Math.random() * 0.4)
    this.retryTimer = window.setTimeout(() => {
      if (this.running && !this.ws) this.connect()
    }, delay)
  }
}

let factory: () => LiveSocket = () => new WebSocketLiveSocket()
let instance: LiveSocket | null = null

/** Mock mode installs a fake socket before the app renders. */
export function setSocketFactory(next: () => LiveSocket): void {
  factory = next
  instance = null
}

export function getSocket(): LiveSocket {
  instance ??= factory()
  return instance
}
