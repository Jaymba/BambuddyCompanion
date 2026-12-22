// Mock mode: fixture REST answers and a fake WebSocket. Nothing here touches
// the network, so printer commands can never be sent from `npm run dev:mock`;
// they change the local fixtures instead (see commands.ts).
import { reportLive, reportSocket } from '../../state/connection'
import { ApiError } from '../errors'
import type { LiveSocket } from '../socket'
import type { HttpMethod, RequestOptions, Transport } from '../transport'
import type { PrinterStatus, SocketMessage } from '../types'
import { handleMockCommand, mockHistory, mockLibraryGet, mockUpload } from './commands'
import {
  mockAmsLabels,
  mockArchives,
  mockBatches,
  mockInventoryRemain,
  mockPrinters,
  mockQueue,
  mockStatus,
  mockVersion,
} from './fixtures'

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** A picture with the time on it, so each snapshot refresh is visible. */
function mockSnapshot(): Blob {
  const time = new Date().toLocaleTimeString()
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="#1b2430"/><text x="80" y="45" fill="#8b98a8" font-family="sans-serif" font-size="9" text-anchor="middle">Mock snapshot</text><text x="80" y="58" fill="#8b98a8" font-family="sans-serif" font-size="7" text-anchor="middle">${time}</text></svg>`
  return new Blob([svg], { type: 'image/svg+xml' })
}

export const mockTransport: Transport = {
  async request<T>(method: HttpMethod, path: string, options?: RequestOptions): Promise<T> {
    const id = mockStatus.id
    if (method !== 'GET') {
      // A MakerWorld download takes Bambuddy a while; the rest answer quickly.
      await delay(path === '/makerworld/import' ? 1500 : 300)
      console.info(
        `[mock] ${method} ${path} ${JSON.stringify(options?.body ?? {})}: applied to the fixtures, nothing sent.`,
      )
      const result = handleMockCommand(method, path, options)
      if (result === undefined) throw new ApiError(404, `[mock] No handler for ${method} ${path}`)
      return structuredClone(result) as T
    }
    if (path === `/printers/${id}/camera/snapshot`) {
      await delay(1500) // A real capture takes about 2.5 s.
      return mockSnapshot() as T
    }
    await delay(150)
    if (path === '/updates/version') return structuredClone(mockVersion) as T
    if (path === '/printers/') return structuredClone(mockPrinters) as T
    if (path === `/printers/${id}/status`) return structuredClone(mockStatus) as T
    if (path === '/queue/') {
      return structuredClone(
        mockQueue.filter((item) => item.status === 'pending' || item.status === 'printing'),
      ) as T
    }
    if (path === '/queue/history') return structuredClone(mockHistory(options?.query)) as T
    if (path === '/queue/batches') return structuredClone(mockBatches) as T
    if (path === '/archives/last-per-printer') return structuredClone(mockArchives) as T
    if (path === `/printers/${id}/ams-labels`) return structuredClone(mockAmsLabels) as T
    if (path === `/printers/${id}/inventory-remain`)
      return structuredClone(mockInventoryRemain) as T
    const library = mockLibraryGet(path, options?.query)
    if (library !== undefined) return structuredClone(library) as T
    throw new ApiError(404, `[mock] No fixture for GET ${path}`)
  },

  async upload<T>(
    _path: string,
    file: File,
    query: RequestOptions['query'],
    onProgress: (fraction: number) => void,
  ): Promise<T> {
    console.info(`[mock] upload ${file.name}: kept in the browser, nothing sent.`)
    return (await mockUpload(
      file,
      onProgress,
      (query?.folder_id as number | null | undefined) ?? null,
    )) as T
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
    reportLive()
    if (s.state !== 'RUNNING') return // Idle scenarios stay still.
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
    const message: SocketMessage = { type: 'printer_status', printer_id: s.id, data: patch }
    this.messageListeners.forEach((listener) => listener(message))
  }
}

export const createMockSocket = (): LiveSocket => new MockSocket()
