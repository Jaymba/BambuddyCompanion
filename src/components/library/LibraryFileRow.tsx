import { libraryThumbnailUrl } from '../../api/media'
import type { LibraryFile } from '../../api/types'
import { canSlice, isSliced } from '../../lib/farmLoop'
import { formatSeconds, libraryFileName } from '../../lib/format'
import { canPrint, isStep } from '../../lib/library'
import { Badge } from '../queue/QueueCard'
import { Thumb } from '../Thumb'

/**
 * One library file: thumbnail, name, time, filament, print count and what it
 * needs before it can print. `disabled` greys it out (the New tab's picker,
 * for files it can't print).
 */
export function LibraryFileRow({
  file,
  folderName = null,
  printerModel,
  disabled = false,
  onClick,
}: {
  file: LibraryFile
  /** Shown when the list spans folders, to tell same-named files apart. */
  folderName?: string | null
  printerModel: string | null
  disabled?: boolean
  onClick: () => void
}) {
  const sliced = isSliced(file)
  const otherModel =
    sliced && file.sliced_for_model && printerModel && file.sliced_for_model !== printerModel

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left active:bg-surface-2 disabled:opacity-60"
    >
      <Thumb src={libraryThumbnailUrl(file.id)} className="size-14" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="truncate font-semibold">{libraryFileName(file)}</p>
        <p className="truncate text-sm text-muted">
          {[
            file.print_time_seconds ? formatSeconds(file.print_time_seconds) : null,
            file.filament_used_grams ? `${Math.round(file.filament_used_grams)} g` : null,
            file.print_count > 0 ? `printed ${file.print_count}×` : null,
            folderName,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <div className="flex flex-wrap gap-1">
          {!sliced && canSlice(file) && <Badge tone="accent">Needs slicing</Badge>}
          {!canPrint(file) && (
            <Badge tone="warn">{isStep(file) ? 'STEP: export as STL or 3MF' : "Can't print"}</Badge>
          )}
          {otherModel && <Badge tone="warn">Sliced for {file.sliced_for_model}</Badge>}
        </div>
      </div>
    </button>
  )
}
