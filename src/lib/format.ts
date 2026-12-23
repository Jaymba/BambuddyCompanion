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

/**
 * Bambuddy sends some timestamps without a time zone (archives) and some with
 * `Z` (queue items). Both are UTC. Returns ms since epoch, or null.
 */
export function parseServerDate(value: string | null | undefined): number | null {
  if (!value) return null
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/.test(value)
  const ms = Date.parse(hasZone ? value : `${value}Z`)
  return Number.isNaN(ms) ? null : ms
}

/** "3 min ago", "yesterday 4:12 PM", "Dec 14". For finished prints. */
export function formatWhen(timestamp: number, now = Date.now()): string {
  const minutes = Math.round((now - timestamp) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const date = new Date(timestamp)
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const today = new Date(now)
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
  if (timestamp >= startOfToday) return `today ${time}`
  if (timestamp >= startOfToday - 86_400_000) return `yesterday ${time}`
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

/** "Benchy.gcode.3mf" → "Benchy". */
export function stripPrintExtension(filename: string): string {
  return filename.replace(/(\.gcode)?\.3mf$|\.gcode$/i, '')
}

/** A library file's display name: its print name, else the file name without extensions. */
export function libraryFileName(file: { filename: string; print_name?: string | null }): string {
  return file.print_name || stripPrintExtension(file.filename)
}

/** A queue item's display name: its label, else the archive or library file name. */
export function queueItemName(item: {
  id: number
  label?: string | null
  archive_name?: string | null
  library_file_name?: string | null
}): string {
  return (
    item.label ||
    item.archive_name ||
    (item.library_file_name ? stripPrintExtension(item.library_file_name) : '') ||
    `Job ${item.id}`
  )
}

const ARCHIVE_STATUS_LABELS: Record<string, string> = {
  completed: 'Finished',
  failed: 'Failed',
  cancelled: 'Cancelled',
  stopped: 'Stopped',
  printing: 'Printing',
}

export function formatArchiveStatus(status: string): string {
  return ARCHIVE_STATUS_LABELS[status] ?? status.charAt(0).toUpperCase() + status.slice(1)
}

/** Seconds as "38 min" or "1 h 12 min". */
export function formatSeconds(seconds: number): string {
  return formatDuration(seconds / 60)
}

export type WifiStrength = 'excellent' | 'good' | 'fair' | 'weak'

/** Rough bands for a printer's Wi-Fi signal in dBm. */
export function wifiStrength(dbm: number): WifiStrength {
  if (dbm >= -55) return 'excellent'
  if (dbm >= -65) return 'good'
  if (dbm >= -72) return 'fair'
  return 'weak'
}

/** Bytes per second as an hourly figure: "about 80 MB an hour", "about 2.7 GB an hour". */
export function formatHourlyData(bytesPerSecond: number): string {
  const perHour = bytesPerSecond * 3600
  if (perHour >= 1e9) {
    const gb = perHour / 1e9
    return `about ${gb >= 10 ? Math.round(gb) : gb.toFixed(1)} GB an hour`
  }
  return `about ${Math.max(1, Math.round(perHour / 1e6 / 10) * 10)} MB an hour`
}

/** A clip's length: "0:45", "3:10". */
export function formatClipLength(seconds: number): string {
  const whole = Math.round(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** A file size: "850 KB", "14 MB", "1.2 GB". */
export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(bytes >= 1e10 ? 0 : 1)} GB`
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`
}
