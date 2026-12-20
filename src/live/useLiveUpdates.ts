import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { queryKeys } from '../api/queries'
import { getSocket } from '../api/socket'
import type { PrinterStatus, SocketMessage } from '../api/types'
import { getConnection } from '../state/connection'
import { mergePrinterStatus } from './mergeStatus'

const STATUS_EVENTS = new Set(['print_start', 'print_complete'])

/**
 * Runs the WebSocket for as long as the app is visible and feeds it into the
 * query cache. Hidden: disconnect and stop retrying. Visible again: reconnect
 * and refetch everything (PLAN §8).
 */
export function useLiveUpdates(): void {
  const queryClient = useQueryClient()

  useEffect(() => {
    const socket = getSocket()

    const offMessage = socket.onMessage((message: SocketMessage) => {
      const printerId = message.printer_id
      if (message.type === 'printer_status' && typeof printerId === 'number' && message.data) {
        const key = queryKeys.printerStatus(printerId)
        const patch = message.data as Partial<PrinterStatus>
        const merged = mergePrinterStatus(queryClient.getQueryData<PrinterStatus>(key), patch)
        if (merged) queryClient.setQueryData(key, merged)
        else void queryClient.invalidateQueries({ queryKey: key })
      } else if (STATUS_EVENTS.has(message.type) && typeof printerId === 'number') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.printerStatus(printerId) })
      }
    })

    // Anything could have changed while disconnected: refresh the snapshots.
    const offOpen = socket.onOpen(() => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.printerStatusAll })
    })

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        socket.stop('paused')
      } else if (getConnection().api !== 'session-expired') {
        socket.start()
        void queryClient.invalidateQueries()
      }
    }

    if (document.visibilityState === 'visible') socket.start()
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      offMessage()
      offOpen()
      socket.stop()
    }
  }, [queryClient])
}
