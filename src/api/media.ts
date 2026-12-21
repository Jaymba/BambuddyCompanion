import { API_BASE, IS_MOCK } from '../config'
import { mockImage } from './camera'
import type { PrinterStatus } from './types'

/**
 * Thumbnail of the job on the printer. `v` changes with the job so the browser
 * doesn't keep showing the previous job's cover; Bambuddy ignores it.
 */
export function printerCoverUrl(status: PrinterStatus): string | null {
  if (!status.cover_url) return null
  if (IS_MOCK) return mockImage('Cover')
  const version = status.current_archive_id ?? status.subtask_name ?? ''
  return `${status.cover_url}?v=${encodeURIComponent(String(version))}`
}

export function archiveThumbnailUrl(archiveId: number): string {
  if (IS_MOCK) return mockImage('Thumbnail')
  return `${API_BASE}/archives/${archiveId}/thumbnail`
}

export function libraryThumbnailUrl(fileId: number): string {
  if (IS_MOCK) return mockImage('Thumbnail')
  return `${API_BASE}/library/files/${fileId}/thumbnail`
}

/** A queue item's thumbnail: from its library file, else from its archive. */
export function queueItemThumbnailUrl(item: {
  library_file_id: number | null
  archive_id: number | null
}): string | null {
  if (item.library_file_id !== null) return libraryThumbnailUrl(item.library_file_id)
  if (item.archive_id !== null) return archiveThumbnailUrl(item.archive_id)
  return null
}

export function plateThumbnailUrl(fileId: number, plateIndex: number): string {
  if (IS_MOCK) return mockImage(`Plate ${plateIndex}`)
  return `${API_BASE}/library/files/${fileId}/plate-thumbnail/${plateIndex}`
}
