import type { PrinterStatus } from '../api/types'

/**
 * Applies a WebSocket `printer_status` message, which carries only the fields
 * that changed, to the cached snapshot. Same rule as Bambuddy's own frontend
 * (frontend/src/hooks/useWebSocket.ts): shallow merge, and keep the previous
 * wifi_signal when the update has none.
 *
 * Returns undefined when there is no snapshot yet: a partial update must not
 * become the whole status. The caller fetches the snapshot instead.
 */
export function mergePrinterStatus(
  previous: PrinterStatus | undefined,
  patch: Partial<PrinterStatus>,
): PrinterStatus | undefined {
  if (!previous) return undefined
  const merged = { ...previous, ...patch }
  if (merged.wifi_signal == null && previous.wifi_signal != null) {
    merged.wifi_signal = previous.wifi_signal
  }
  return merged
}
