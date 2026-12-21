import { plateThumbnailUrl } from '../../api/media'
import type { PlateInfo } from '../../api/types'
import { formatSeconds } from '../../lib/format'
import { Thumb } from '../Thumb'

/** Step 2, only for a multi-plate 3MF: which plate to print. */
export function PlateStep({
  fileId,
  plates,
  value,
  onChange,
}: {
  fileId: number
  plates: PlateInfo[]
  value: number | null
  onChange: (plateIndex: number) => void
}) {
  return (
    <ul className="grid grid-cols-2 gap-2">
      {plates.map((plate) => {
        const selected = plate.index === value
        return (
          <li key={plate.index}>
            <button
              type="button"
              onClick={() => onChange(plate.index)}
              aria-pressed={selected}
              className={`flex w-full flex-col gap-2 rounded-2xl border p-2 text-left ${
                selected
                  ? 'border-accent bg-accent/10'
                  : 'border-line bg-surface active:bg-surface-2'
              }`}
            >
              <Thumb
                src={plate.has_thumbnail ? plateThumbnailUrl(fileId, plate.index) : null}
                className="aspect-square w-full"
              />
              <span className="px-1">
                <span className="block truncate font-semibold">
                  {plate.name || `Plate ${plate.index}`}
                </span>
                <span className="block text-sm text-muted">
                  {[
                    `Plate ${plate.index}`,
                    plate.print_time_seconds ? formatSeconds(plate.print_time_seconds) : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
