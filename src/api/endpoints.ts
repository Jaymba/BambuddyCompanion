import { api } from './client'
import type { Archive, BambuddyVersion, Printer, PrinterStatus, QueueItem } from './types'

export const getVersion = () => api.get<BambuddyVersion>('/updates/version')

export const getPrinters = () => api.get<Printer[]>('/printers/')

export const getPrinterStatus = (printerId: number) =>
  api.get<PrinterStatus>(`/printers/${printerId}/status`)

/** The printer's pending and printing queue items, in queue order. */
export const getActiveQueue = (printerId: number) =>
  api.get<QueueItem[]>('/queue/', { status: 'pending,printing', printer_id: printerId })

/** The latest archived print of every printer (the current one while printing). */
export const getLastArchives = () => api.get<Archive[]>('/archives/last-per-printer')

/**
 * One full-quality camera frame (JPEG, about 2.5 s to capture on a P2S).
 * Fetched rather than set as an <img src>, so a Cloudflare sign-in page is
 * caught like any other API call and each refresh is swapped in only once it
 * has fully loaded. `t` keeps any cache from answering.
 */
export const getCameraSnapshot = (printerId: number, signal?: AbortSignal) =>
  api.get<Blob>(`/printers/${printerId}/camera/snapshot`, { t: Date.now() }, signal)

/**
 * Asks Bambuddy to end the printer's shared camera stream. It skips this while
 * any viewer is still attached and says so with `skipped: true`.
 */
export const postCameraStop = (printerId: number) =>
  api.post<{ stopped?: number; skipped?: boolean }>(`/printers/${printerId}/camera/stop`)
