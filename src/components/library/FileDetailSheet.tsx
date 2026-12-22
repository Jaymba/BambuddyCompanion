import { libraryThumbnailUrl, plateThumbnailUrl } from '../../api/media'
import { useFilamentRequirements, useLibraryFile, usePlates } from '../../api/queries'
import type { LibraryFile } from '../../api/types'
import { isSliced } from '../../lib/farmLoop'
import { formatSeconds, formatWhen, libraryFileName, parseServerDate } from '../../lib/format'
import { canPrint, formatFileSize, isStep } from '../../lib/library'
import { useNow } from '../../lib/useNow'
import { PrintSizeCheck } from '../PrintSizeCheck'
import { Thumb } from '../Thumb'
import { buttonStyles } from '../ui/buttons'
import { Sheet } from '../ui/Sheet'

export type FileAction = 'print' | 'rename' | 'move' | 'delete'

/**
 * Everything about one library file, with Print, Rename, Move and Delete.
 * The actions close this sheet and are carried out by the caller.
 */
export function FileDetailSheet({
  file,
  folderName,
  onAction,
  onClose,
}: {
  file: LibraryFile | null
  folderName: string
  onAction: (action: FileAction, file: LibraryFile) => void
  onClose: () => void
}) {
  return (
    <Sheet open={file !== null} onClose={onClose} title={file ? libraryFileName(file) : ''}>
      {file && (
        <Details
          file={file}
          folderName={folderName}
          onAction={(action) => {
            onClose()
            onAction(action, file)
          }}
        />
      )}
    </Sheet>
  )
}

function Details({
  file,
  folderName,
  onAction,
}: {
  file: LibraryFile
  folderName: string
  onAction: (action: FileAction) => void
}) {
  const detail = useLibraryFile(file.id)
  const plates = usePlates(file.file_type === 'stl' ? null : file.id)
  const filaments = useFilamentRequirements(file.file_type === 'stl' ? null : file.id, null)
  const now = useNow(60_000)
  const sliced = isSliced(file)
  const added = parseServerDate(file.created_at)
  const lastPrinted = parseServerDate(detail.data?.last_printed_at)

  const kind = sliced
    ? `Sliced${file.sliced_for_model ? ` for ${file.sliced_for_model}` : ''}`
    : canPrint(file)
      ? `${file.file_type.toUpperCase()}, needs slicing`
      : isStep(file)
        ? "STEP: Bambuddy can't slice it. Export it as STL or 3MF."
        : `${file.file_type.toUpperCase()}: can't be printed`

  const rows: [string, string | null][] = [
    ['File', kind],
    ['Print time', file.print_time_seconds ? formatSeconds(file.print_time_seconds) : null],
    ['Filament', file.filament_used_grams ? `${Math.round(file.filament_used_grams)} g` : null],
    [
      'Printed',
      file.print_count > 0
        ? `${file.print_count}×${lastPrinted !== null ? `, last ${formatWhen(lastPrinted, now)}` : ''}`
        : 'Never',
    ],
    ['Added', added !== null ? formatWhen(added, now) : null],
    ['Folder', folderName],
    [
      'Size',
      Number.isFinite(file.file_size) && file.file_size > 0 ? formatFileSize(file.file_size) : null,
    ],
  ]
  const plateList = plates.data?.is_multi_plate ? plates.data.plates : []
  // The size check reads the sliced G-code, so only for a sliced single-plate file.
  const sizePlate =
    sliced && plates.data && !plates.data.is_multi_plate
      ? (plates.data.plates[0]?.index ?? null)
      : undefined

  return (
    <div className="space-y-4">
      <Thumb src={libraryThumbnailUrl(file.id)} className="mx-auto h-44 w-full max-w-xs" />

      {sizePlate !== undefined && (
        <PrintSizeCheck
          fileId={file.id}
          plateIndex={sizePlate}
          bedWidth={plates.data?.build_volume?.x ?? null}
        />
      )}

      <dl className="divide-y divide-line rounded-2xl border border-line bg-surface-2/40 px-4">
        {rows
          .filter((row): row is [string, string] => row[1] !== null)
          .map(([label, value]) => (
            <div key={label} className="flex gap-4 py-2.5">
              <dt className="w-24 shrink-0 text-sm text-muted">{label}</dt>
              <dd className="min-w-0 flex-1 break-words">{value}</dd>
            </div>
          ))}
        {detail.data?.notes && (
          <div className="flex gap-4 py-2.5">
            <dt className="w-24 shrink-0 text-sm text-muted">Notes</dt>
            <dd className="min-w-0 flex-1 text-sm whitespace-pre-wrap">{detail.data.notes}</dd>
          </div>
        )}
      </dl>

      {(filaments.data?.filaments.length ?? 0) > 0 && (
        <section>
          <h3 className="mb-2 text-sm font-semibold tracking-wide text-muted uppercase">
            Filament
          </h3>
          <ul className="flex flex-wrap gap-2">
            {filaments.data!.filaments.map((f) => (
              <li
                key={f.slot_id}
                className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1 text-sm"
              >
                <span
                  aria-hidden
                  className="size-3.5 rounded-full border border-text/25"
                  style={{ backgroundColor: f.color || 'transparent' }}
                />
                {f.type || 'Any'}
                {f.used_grams > 0 && (
                  <span className="text-muted tabular-nums">{Math.round(f.used_grams)} g</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {plateList.length > 0 && (
        <section>
          <h3 className="mb-2 text-sm font-semibold tracking-wide text-muted uppercase">
            {plateList.length} plates
          </h3>
          <ul className="grid grid-cols-3 gap-2">
            {plateList.map((plate) => (
              <li key={plate.index} className="space-y-1 text-center">
                <Thumb
                  src={plate.has_thumbnail ? plateThumbnailUrl(file.id, plate.index) : null}
                  className="aspect-square w-full"
                />
                <p className="truncate text-xs">{plate.name || `Plate ${plate.index}`}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-col gap-2 pt-1">
        <button
          type="button"
          disabled={!canPrint(file)}
          onClick={() => onAction('print')}
          className={`${buttonStyles.primary} w-full`}
        >
          {sliced ? 'Print…' : 'Slice and print…'}
        </button>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onAction('rename')}
            className={buttonStyles.secondary}
          >
            Rename
          </button>
          <button type="button" onClick={() => onAction('move')} className={buttonStyles.secondary}>
            Move
          </button>
        </div>
        <button
          type="button"
          onClick={() => onAction('delete')}
          className={`${buttonStyles.dangerOutline} w-full`}
        >
          Delete
        </button>
      </div>
    </div>
  )
}
