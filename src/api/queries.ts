import { useQuery } from '@tanstack/react-query'
import { QUEUE_REFRESH_MS } from '../config'
import { useConnection } from '../state/connection'
import {
  getActiveQueue,
  getLastArchives,
  getPrinters,
  getPrinterStatus,
  getVersion,
} from './endpoints'

export const queryKeys = {
  version: ['version'] as const,
  printers: ['printers'] as const,
  printerStatusAll: ['printerStatus'] as const,
  printerStatus: (printerId: number) => ['printerStatus', printerId] as const,
  queueAll: ['queue'] as const,
  activeQueue: (printerId: number) => ['queue', 'active', printerId] as const,
  lastArchives: ['archives', 'last-per-printer'] as const,
}

export function useVersion() {
  return useQuery({ queryKey: queryKeys.version, queryFn: getVersion, staleTime: 5 * 60_000 })
}

export function usePrinters() {
  return useQuery({ queryKey: queryKeys.printers, queryFn: getPrinters, staleTime: 60_000 })
}

/** Snapshot over REST, kept current by WebSocket merges. Polls only while the socket is down. */
export function usePrinterStatus(printerId: number) {
  const socketLive = useConnection((s) => s.socket === 'live')
  return useQuery({
    queryKey: queryKeys.printerStatus(printerId),
    queryFn: () => getPrinterStatus(printerId),
    staleTime: 10_000,
    refetchInterval: socketLive ? false : 15_000,
  })
}

/**
 * Pending and printing items for one printer. Bambuddy sends no queue-changed
 * event, so this polls, and useLiveUpdates refetches on print and queue events.
 */
export function useActiveQueue(printerId: number) {
  return useQuery({
    queryKey: queryKeys.activeQueue(printerId),
    queryFn: () => getActiveQueue(printerId),
    staleTime: 10_000,
    refetchInterval: QUEUE_REFRESH_MS,
  })
}

/** Latest archived print per printer, for the idle "last print" card. */
export function useLastArchives() {
  return useQuery({
    queryKey: queryKeys.lastArchives,
    queryFn: getLastArchives,
    staleTime: 60_000,
  })
}
