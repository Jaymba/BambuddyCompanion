// Mock mode: fixture REST answers and a fake WebSocket. Nothing here touches
// the network, so printer commands can never be sent from `npm run dev:mock`.
import { reportLive, reportSocket } from '../../state/connection'
import { ApiError } from '../errors'
import type { LiveSocket } from '../socket'
import type { HttpMethod, Transport } from '../transport'
import type { PrinterStatus, SocketMessage } from '../types'
import { mockPrinters, mockStatus, mockVersion } from './fixtures'

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export const mockTransport: Transport = {
  async request<T>(method: HttpMethod, path: string): Promise<T> {
    await delay(150)
    if (method !== 'GET') {
      console.info(`[mock] ${method} ${path} not sent: mock mode never sends commands.`)
      return { mock: true } as T
    }
    if (path === '/updates/version') return structuredClone(mockVersion) as T
    if (path === '/printers/') return structuredClone(mockPrinters) as T
    if (path === `/printers/${mockStatus.id}/status`) return structuredClone(mockStatus) as T
    throw new ApiError(404, `[mock] No fixture for GET ${path}`)
  },
}

/** Advances the mock print every two seconds and sends partial updates, like Bambuddy. */
class MockSocket implements LiveSocket {
  private timer: number | undefined
  private readonly messageListeners = new Set<(message: SocketMessage) => void>()
  private readonly openListeners = new Set<() => void>()

  start(): void {
    if (this.timer !== undefined) return
    reportSocket('connecting')
    this.timer = window.setTimeout(() => {
      reportSocket('live')
      reportLive()
      this.openListeners.forEach((listener) => listener())
      this.timer = window.setInterval(() => this.tick(), 2000)
    }, 400)
  }

  stop(reason: 'paused' | 'idle' = 'idle'): void {
    window.clearTimeout(this.timer)
    window.clearInterval(this.timer)
    this.timer = undefined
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

  private tick(): void {
    const s = mockStatus as PrinterStatus & { temperatures: Record<string, number> }
    const progress = Math.min(100, (s.progress ?? 0) + 0.5)
    const totalLayers = s.total_layers ?? 240
    const patch: Partial<PrinterStatus> = {
      progress,
      layer_num: Math.round((progress / 100) * totalLayers),
      remaining_time: Math.max(0, Math.round(((100 - progress) / 100) * 39)),
      state: progress >= 100 ? 'FINISH' : 'RUNNING',
      temperatures: {
        ...s.temperatures,
        nozzle: 220 + Math.round((Math.random() - 0.5) * 4),
      },
    }
    Object.assign(mockStatus, patch)
    reportLive()
    const message: SocketMessage = { type: 'printer_status', printer_id: s.id, data: patch }
    this.messageListeners.forEach((listener) => listener(message))
  }
}

export const createMockSocket = (): LiveSocket => new MockSocket()
