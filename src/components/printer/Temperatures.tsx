import type { PrinterStatus } from '../../api/types'
import { formatTemp } from '../../lib/format'

type Temps = Partial<Record<string, unknown>>

/** Nozzle, bed and chamber: current / target. */
export function Temperatures({ status }: { status: PrinterStatus }) {
  const temps = (status.temperatures ?? {}) as Temps
  const rows = [
    ['Nozzle', temps.nozzle, temps.nozzle_target, temps.nozzle_heating],
    ['Bed', temps.bed, temps.bed_target, temps.bed_heating],
    ['Chamber', temps.chamber, temps.chamber_target, temps.chamber_heating],
  ] as const

  return (
    <dl className="grid grid-cols-3 gap-2 text-center">
      {rows.map(([label, current, target, heating]) => (
        <div key={label} className="rounded-xl border border-line bg-surface px-2 py-2.5">
          <dt className="text-xs text-muted">
            {label}
            {heating === true && (
              <span className="ml-1 text-warn" title="Heating">
                ▲
              </span>
            )}
          </dt>
          <dd className="font-semibold tabular-nums">{formatTemp(current, target)}</dd>
        </div>
      ))}
    </dl>
  )
}
