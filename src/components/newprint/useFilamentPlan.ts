import { useMemo } from 'react'
import { useFilamentRequirements, usePrinterStatus } from '../../api/queries'
import { amsMapping, loadedFilaments, matchFilaments } from '../../lib/filamentMatch'

/**
 * The print's filament slots matched to the printer's loaded trays, with any
 * manual picks (slot id → global tray id) applied, and the resulting
 * `ams_mapping`.
 */
export function useFilamentPlan(
  fileId: number | null,
  plateId: number | null,
  printerId: number,
  manual: Record<number, number>,
) {
  const requirements = useFilamentRequirements(fileId, plateId)
  const status = usePrinterStatus(printerId)

  const loaded = useMemo(() => loadedFilaments(status.data), [status.data])
  const matches = useMemo(
    () => matchFilaments(requirements.data?.filaments ?? [], loaded, manual),
    [requirements.data, loaded, manual],
  )
  const mapping = useMemo(() => amsMapping(matches, loaded), [matches, loaded])

  return {
    loading: requirements.isPending || status.isPending,
    error: requirements.error,
    loaded,
    matches,
    mapping,
    hasMissing: matches.some((m) => !m.loaded),
    hasWrongType: matches.some((m) => m.status === 'mismatch'),
    hasWrongColor: matches.some((m) => m.status === 'type_only'),
    /** A material the user picked by hand that isn't the one sliced for. */
    substitutesMaterial: matches.some((m) => m.isManual && m.status === 'mismatch'),
  }
}
