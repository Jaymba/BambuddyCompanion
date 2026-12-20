import { useQuery } from '@tanstack/react-query'
import { useConnection } from '../state/connection'
import { getPrinters, getPrinterStatus, getVersion } from './endpoints'

export const queryKeys = {
  version: ['version'] as const,
  printers: ['printers'] as const,
  printerStatusAll: ['printerStatus'] as const,
  printerStatus: (printerId: number) => ['printerStatus', printerId] as const,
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
