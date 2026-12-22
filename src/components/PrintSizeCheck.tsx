import { usePrintSize } from '../api/queries'
import { PRINT_LIMITS } from '../config'
import { DEFAULT_BED_WIDTH, formatPrintSize, limitWarnings } from '../lib/printLimits'

/**
 * The sliced print's size, with a warning when it's taller than this setup
 * allows or reaches under the plate clips (PRINT_LIMITS in config.ts). Only
 * warns; queueing is still up to you.
 */
export function PrintSizeCheck({
  fileId,
  plateIndex,
  bedWidth,
}: {
  fileId: number
  plateIndex: number | null
  bedWidth?: number | null
}) {
  const size = usePrintSize(fileId, plateIndex)

  if (size.isPending) {
    return <p className="text-sm text-muted">Checking the print's size…</p>
  }
  if (size.isError || !size.data) {
    return (
      <p className="text-sm text-muted">
        Couldn't read the print's size from the file, so the {PRINT_LIMITS.maxHeightMm} mm height
        and plate-clip checks didn't run.
      </p>
    )
  }

  const warnings = limitWarnings(size.data, bedWidth ?? DEFAULT_BED_WIDTH)
  return (
    <div className="space-y-2">
      {warnings.length > 0 && (
        <ul className="space-y-2" role="alert">
          {warnings.map((w) => (
            <li
              key={w.key}
              className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-text"
            >
              {w.text}
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted">
        Size {formatPrintSize(size.data)}
        {warnings.length === 0 &&
          ` · within the ${PRINT_LIMITS.maxHeightMm} mm height and clear of the plate clips`}
      </p>
    </div>
  )
}
