import type { LibraryFile, LibraryFolder } from '../api/types'
import { canSlice, isSliced } from './farmLoop'
import { parseServerDate } from './format'

export type LibrarySort = 'recent' | 'popular' | 'name'

export interface FlatFolder {
  folder: LibraryFolder
  depth: number
}

/** The folder tree as a list, parents before children, with their depth. */
export function flattenFolders(folders: LibraryFolder[], depth = 0): FlatFolder[] {
  return folders.flatMap((folder) => [
    { folder, depth },
    ...flattenFolders(folder.children, depth + 1),
  ])
}

/** From the top folder down to `folderId`, for a breadcrumb. Empty at the library root. */
export function folderPath(folders: LibraryFolder[], folderId: number | null): LibraryFolder[] {
  if (folderId === null) return []
  for (const folder of folders) {
    if (folder.id === folderId) return [folder]
    const below = folderPath(folder.children, folderId)
    if (below.length > 0) return [folder, ...below]
  }
  return []
}

/** The folders directly inside `folderId` (the top level for null). */
export function subfolders(folders: LibraryFolder[], folderId: number | null): LibraryFolder[] {
  if (folderId === null) return folders
  const path = folderPath(folders, folderId)
  return path.length > 0 ? path[path.length - 1].children : []
}

export function matchesQuery(file: LibraryFile, query: string): boolean {
  const needle = query.trim().toLowerCase()
  return (
    !needle ||
    file.filename.toLowerCase().includes(needle) ||
    (file.print_name ?? '').toLowerCase().includes(needle)
  )
}

const added = (file: LibraryFile) => parseServerDate(file.created_at) ?? 0

export function sortFiles(files: LibraryFile[], sort: LibrarySort): LibraryFile[] {
  return [...files].sort((a, b) => {
    if (sort === 'popular') return b.print_count - a.print_count || added(b) - added(a)
    if (sort === 'name') {
      return (a.print_name || a.filename).localeCompare(b.print_name || b.filename, undefined, {
        sensitivity: 'base',
        numeric: true,
      })
    }
    return added(b) - added(a)
  })
}

/** Whether a file can be printed from the app, as it is or after slicing. */
export function canPrint(file: { file_type: string }): boolean {
  return isSliced(file) || canSlice(file)
}

export function isStep(file: { file_type: string }): boolean {
  return /^(step|stp)$/i.test(file.file_type)
}

/** "2.4 MB". */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
