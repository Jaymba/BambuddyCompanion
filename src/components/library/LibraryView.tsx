import { useMemo, useState } from 'react'
import { useLibraryActions } from '../../api/actions'
import { useLibraryFiles, useLibraryFolders } from '../../api/queries'
import type { LibraryFile } from '../../api/types'
import { libraryFileName } from '../../lib/format'
import {
  flattenFolders,
  folderPath,
  type LibrarySort,
  matchesQuery,
  sortFiles,
  subfolders,
} from '../../lib/library'
import { Segmented } from '../Segmented'
import { buttonStyles } from '../ui/buttons'
import { ConfirmSheet } from '../ui/ConfirmSheet'
import { Sheet } from '../ui/Sheet'
import { type FileAction, FileDetailSheet } from './FileDetailSheet'
import { LibraryFileRow } from './LibraryFileRow'
import { MakerWorldButton } from './MakerWorldImport'
import { UploadButton } from './UploadButton'

const SORTS = [
  { value: 'recent', label: 'Recent' },
  { value: 'popular', label: 'Most printed' },
  { value: 'name', label: 'Name' },
] as const

/** File extensions a rename keeps, longest first. */
const EXTENSION = /(\.gcode\.3mf|\.3mf|\.stl|\.step|\.stp|\.gcode)$/i

type Pending = { action: 'rename' | 'move' | 'delete'; file: LibraryFile } | null

/**
 * The Library tab: Bambuddy's file library by folder, with search, upload,
 * MakerWorld import, new folders, and a detail sheet per file to print,
 * rename, move or delete it.
 */
export function LibraryView({
  printerModel,
  onPrint,
}: {
  printerModel: string | null
  onPrint: (file: LibraryFile) => void
}) {
  const files = useLibraryFiles()
  const folders = useLibraryFolders()
  const actions = useLibraryActions()
  const [folderId, setFolderId] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<LibrarySort>('recent')
  const [openFile, setOpenFile] = useState<LibraryFile | null>(null)
  const [pending, setPending] = useState<Pending>(null)
  const [creatingFolder, setCreatingFolder] = useState(false)

  const tree = useMemo(() => folders.data ?? [], [folders.data])
  const path = folderPath(tree, folderId)
  const folderNames = useMemo(
    () => new Map(flattenFolders(tree).map(({ folder }) => [folder.id, folder.name])),
    [tree],
  )
  const nameOf = (id: number | null) =>
    id === null ? 'Library' : (folderNames.get(id) ?? 'Library')
  const searching = query.trim() !== ''

  const shown = useMemo(
    () =>
      sortFiles(
        (files.data ?? []).filter((file) =>
          searching ? matchesQuery(file, query) : file.folder_id === folderId,
        ),
        sort,
      ),
    [files.data, searching, query, folderId, sort],
  )
  const folderRows = searching ? [] : subfolders(tree, folderId)

  const act = (action: FileAction, file: LibraryFile) => {
    if (action === 'print') onPrint(file)
    else setPending({ action, file })
  }

  return (
    <div className="space-y-4">
      <nav aria-label="Folder" className="flex min-w-0 flex-wrap items-center gap-1 text-lg">
        {[{ id: null, name: 'Library' }, ...path].map((crumb, index, all) => {
          const last = index === all.length - 1
          return (
            <span key={crumb.id ?? 'root'} className="flex min-w-0 items-center gap-1">
              {index > 0 && <span className="text-muted">›</span>}
              {last ? (
                <h2 className="truncate font-semibold">{crumb.name}</h2>
              ) : (
                <button
                  type="button"
                  onClick={() => setFolderId(crumb.id)}
                  className="min-h-11 truncate rounded-lg px-1 font-medium text-accent active:bg-surface-2"
                >
                  {crumb.name}
                </button>
              )}
            </span>
          )
        })}
      </nav>

      <div className="space-y-2">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search all folders"
          aria-label="Search the library"
          className="min-h-12 w-full rounded-xl border border-line bg-surface px-4 text-text placeholder:text-muted"
        />
        <Segmented label="Sort" options={SORTS} value={sort} onChange={setSort} />
      </div>

      <div className="grid grid-cols-[1fr_auto] gap-2">
        <UploadButton folderId={folderId} onUploaded={setOpenFile} />
        <button
          type="button"
          onClick={() => setCreatingFolder(true)}
          aria-label="New folder"
          className={`${buttonStyles.secondary} px-3`}
        >
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" aria-hidden>
            <path
              d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 11v5M9.5 13.5h5"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <div className="col-span-2">
          <MakerWorldButton
            folderId={folderId}
            folderName={nameOf(folderId)}
            onImported={(file) => {
              // Show it where it landed: Bambuddy's MakerWorld folder, unless a folder was open.
              setQuery('')
              setFolderId(file.folder_id ?? null)
              setOpenFile(file)
            }}
          />
        </div>
      </div>

      {files.isPending || folders.isPending ? (
        <p className="text-center text-muted">Loading the library…</p>
      ) : files.isError ? (
        <p className="text-center text-danger">{files.error.message}</p>
      ) : (
        <ul className="space-y-2">
          {folderRows.map((folder) => (
            <li key={`folder-${folder.id}`}>
              <button
                type="button"
                onClick={() => setFolderId(folder.id)}
                className="flex min-h-14 w-full items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-left active:bg-surface-2"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="size-7 shrink-0 text-accent"
                  fill="currentColor"
                  aria-hidden
                >
                  <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                </svg>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{folder.name}</span>
                  <span className="block text-sm text-muted">
                    {folder.file_count === 1 ? '1 file' : `${folder.file_count} files`}
                    {folder.children.length > 0 &&
                      ` · ${folder.children.length} folder${folder.children.length === 1 ? '' : 's'}`}
                  </span>
                </span>
                <span aria-hidden className="text-muted">
                  ›
                </span>
              </button>
            </li>
          ))}
          {shown.map((file) => (
            <li key={file.id}>
              <LibraryFileRow
                file={file}
                folderName={searching && file.folder_id !== null ? nameOf(file.folder_id) : null}
                printerModel={printerModel}
                onClick={() => setOpenFile(file)}
              />
            </li>
          ))}
          {folderRows.length === 0 && shown.length === 0 && (
            <li className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-muted">
              {searching ? 'No files match.' : 'Nothing in this folder yet.'}
            </li>
          )}
        </ul>
      )}

      <FileDetailSheet
        file={openFile}
        folderName={nameOf(openFile?.folder_id ?? null)}
        onAction={act}
        onClose={() => setOpenFile(null)}
      />

      {pending?.action === 'rename' && (
        <NameSheet
          title="Rename"
          label="File name"
          initial={libraryFileNameWithoutExtension(pending.file)}
          suffix={pending.file.filename.match(EXTENSION)?.[0] ?? ''}
          confirmLabel="Rename"
          onSubmit={(name) =>
            actions.rename.mutate({
              fileId: pending.file.id,
              filename: name + (pending.file.filename.match(EXTENSION)?.[0] ?? ''),
            })
          }
          onClose={() => setPending(null)}
        />
      )}

      <Sheet
        open={pending?.action === 'move'}
        onClose={() => setPending(null)}
        title={pending ? `Move ${libraryFileName(pending.file)}` : ''}
      >
        {pending?.action === 'move' && (
          <ul className="-mx-3">
            {[
              { folder: { id: null as number | null, name: 'Library (top level)' }, depth: 0 },
              ...flattenFolders(tree),
            ].map(({ folder, depth }) => {
              const here = folder.id === pending.file.folder_id
              return (
                <li key={folder.id ?? 'root'}>
                  <button
                    type="button"
                    disabled={here}
                    onClick={() => {
                      actions.move.mutate({
                        fileIds: [pending.file.id],
                        folderId: folder.id,
                        folderName: folder.name,
                      })
                      setPending(null)
                    }}
                    className="flex min-h-12 w-full items-center rounded-xl px-3 text-left active:bg-surface-2 disabled:text-muted"
                    style={{ paddingLeft: `${0.75 + depth * 1.25}rem` }}
                  >
                    {folder.name}
                    {here && ' (here now)'}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </Sheet>

      <ConfirmSheet
        open={pending?.action === 'delete'}
        title="Delete this file?"
        confirmLabel="Delete"
        tone="danger"
        onConfirm={() => pending && actions.remove.mutate(pending.file.id)}
        onClose={() => setPending(null)}
      >
        {pending && (
          <p>
            <strong className="text-text">{libraryFileName(pending.file)}</strong>{' '}
            {pending.file.is_external
              ? 'is in an external folder: Bambuddy forgets it, but the file stays on disk.'
              : "goes to Bambuddy's trash, where you can restore it from Bambuddy's library."}
          </p>
        )}
      </ConfirmSheet>

      {creatingFolder && (
        <NameSheet
          title={folderId === null ? 'New folder' : `New folder in ${nameOf(folderId)}`}
          label="Folder name"
          initial=""
          confirmLabel="Create"
          onSubmit={(name) => actions.createFolder.mutate({ name, parentId: folderId })}
          onClose={() => setCreatingFolder(false)}
        />
      )}
    </div>
  )
}

function libraryFileNameWithoutExtension(file: LibraryFile): string {
  return file.filename.replace(EXTENSION, '')
}

/** A one-field form in a sheet: a new name for a file or folder. */
function NameSheet({
  title,
  label,
  initial,
  suffix = '',
  confirmLabel,
  onSubmit,
  onClose,
}: {
  title: string
  label: string
  initial: string
  suffix?: string
  confirmLabel: string
  onSubmit: (name: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState(initial)
  const trimmed = name.trim()
  const unchanged = trimmed === initial.trim()

  return (
    <Sheet open onClose={onClose} title={title}>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (!trimmed || unchanged) return
          onSubmit(trimmed)
          onClose()
        }}
      >
        <label className="block space-y-1">
          <span className="text-sm text-muted">{label}</span>
          <span className="flex items-center gap-2">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoFocus
              className="min-h-12 min-w-0 flex-1 rounded-xl border border-line bg-surface-2 px-4 text-text"
            />
            {suffix && <span className="shrink-0 text-muted">{suffix}</span>}
          </span>
        </label>
        <button
          type="submit"
          disabled={!trimmed || unchanged}
          className={`${buttonStyles.primary} w-full`}
        >
          {confirmLabel}
        </button>
      </form>
    </Sheet>
  )
}
