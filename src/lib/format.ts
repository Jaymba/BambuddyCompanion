/** Display name for a printer: its Bambuddy name, else its model. */
export function printerName(printer: { name: string; model?: string | null }): string {
  return printer.name.trim() || printer.model || 'Printer'
}

/** "34 min" or "2 h 05 min". Bambuddy reports remaining time in minutes. */
export function formatDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes))
  if (m < 60) return `${m} min`
  const hours = Math.floor(m / 60)
  return `${hours} h ${String(m % 60).padStart(2, '0')} min`
}

/** Wall-clock time `minutes` from now, e.g. "4:52 PM". */
export function formatEta(minutes: number, now = Date.now()): string {
  return new Date(now + minutes * 60_000).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  })
}

/** "just now", "12 s ago", "3 min ago", or a clock time for anything older than an hour. */
export function formatAgo(timestamp: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000))
  if (seconds < 3) return 'just now'
  if (seconds < 60) return `${seconds} s ago`
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`
  return `at ${new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
}

const STATE_LABELS: Record<string, string> = {
  IDLE: 'Idle',
  PREPARE: 'Preparing',
  SLICING: 'Slicing',
  RUNNING: 'Printing',
  PAUSE: 'Paused',
  FINISH: 'Finished',
  FAILED: 'Failed',
}

export function formatPrinterState(state: string | null | undefined): string {
  if (!state) return 'Unknown'
  return STATE_LABELS[state] ?? state.charAt(0) + state.slice(1).toLowerCase()
}

export function formatTemp(current: unknown, target: unknown): string {
  if (typeof current !== 'number') return '–'
  const now = `${Math.round(current)}°`
  return typeof target === 'number' && target > 0 ? `${now} / ${Math.round(target)}°` : now
}
