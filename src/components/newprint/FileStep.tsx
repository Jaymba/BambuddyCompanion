import { useMemo, useState } from 'react'
import { useLibraryFiles, useLibraryFolders } from '../../api/queries'
import type { LibraryFile } from '../../api/types'
import { showToast } from '../../state/toasts'
import {
  canPrint,
  flattenFolders,
  type LibrarySort,
  matchesQuery,
  sortFiles,
} from '../../lib/library'
import { LibraryFileRow } from '../library/LibraryFileRow'
import { UploadButton } from '../library/UploadButton'
import { Segmented } from '../Segmented'

const SORTS = [
  { value: 'recent', label: 'Recent' },
  { value: 'popular', label: 'Most printed' },
] as const

/**
 * Step 1: pick a file from the library (recent or most printed first, with
 * search and folders), or upload one from the phone. Unsliced files go on to
 * the slice step; STEP and other formats can't be picked.
 */
export function FileStep({
  printerModel,
  onPick,
}: {
  printerModel: string | null
  onPick: (file: LibraryFile) => void
}) {
  const files = useLibraryFiles()
  const folders = useLibraryFolders()
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<LibrarySort>('recent')
  const [folderId, setFolderId] = useState<number | 'all'>('all')

  const folderList = useMemo(() => flattenFolders(folders.data ?? []), [folders.data])
  const folderNames = useMemo(
    () => new Map(folderList.map(({ folder }) => [folder.id, folder.name])),
    [folderList],
  )

  const shown = useMemo(
    () =>
      sortFiles(
        (files.data ?? []).filter(
          (file) =>
            (folderId === 'all' || file.folder_id === folderId) && matchesQuery(file, query),
        ),
        sort,
      ),
    [files.data, query, sort, folderId],
  )

  const uploaded = (file: LibraryFile) => {
    if (canPrint(file)) onPick(file)
    else {
      showToast(
        `${file.filename} is in the library, but it can't be sliced here. Export it from your CAD app as STL or 3MF.`,
      )
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search the library"
          aria-label="Search the library"
          className="min-h-12 w-full rounded-xl border border-line bg-surface px-4 text-text placeholder:text-muted"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="Sort" options={SORTS} value={sort} onChange={setSort} />
          {folderList.length > 0 && (
            <select
              value={folderId}
              onChange={(event) =>
                setFolderId(event.target.value === 'all' ? 'all' : Number(event.target.value))
              }
              aria-label="Folder"
              className="min-h-12 max-w-full rounded-xl border border-line bg-surface px-3 text-text"
            >
              <option value="all">All folders</option>
              {folderList.map(({ folder, depth }) => (
                <option key={folder.id} value={folder.id}>
                  {'  '.repeat(depth)}
                  {folder.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      <UploadButton onUploaded={uploaded} />

      {files.isPending ? (
        <p className="text-center text-muted">Loading the library…</p>
      ) : files.isError ? (
        <p className="text-center text-danger">{files.error.message}</p>
      ) : shown.length === 0 ? (
        <p className="text-center text-muted">
          {query ? 'No files match.' : 'No files here yet. Upload one, or add files in Bambuddy.'}
        </p>
      ) : (
        <ul className="space-y-2">
          {shown.map((file) => (
            <li key={file.id}>
              <LibraryFileRow
                file={file}
                folderName={
                  folderId === 'all' && file.folder_id !== null
                    ? (folderNames.get(file.folder_id) ?? null)
                    : null
                }
                printerModel={printerModel}
                disabled={!canPrint(file)}
                onClick={() => onPick(file)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
