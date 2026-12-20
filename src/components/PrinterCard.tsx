import { usePrinterStatus } from '../api/queries'
import type { Printer } from '../api/types'
import {
  formatAgo,
  formatDuration,
  formatEta,
  formatPrinterState,
  formatTemp,
  printerName,
} from '../lib/format'
import { useNow } from '../lib/useNow'
import { useConnection } from '../state/connection'
import { CameraCheck } from './CameraCheck'
import { Card } from './Card'

type Temperatures = Partial<Record<string, number | boolean>>

const ACTIVE_STATES = new Set(['RUNNING', 'PAUSE', 'PREPARE'])

/** Phase 0: proves live updates arrive. The full printer view comes in Phase 1. */
export function PrinterCard({ printer }: { printer: Printer }) {
  const status = usePrinterStatus(printer.id)
  const offline = useConnection((s) => s.api === 'offline')
  const now = useNow()
  const s = status.data
  const temps = (s?.temperatures ?? {}) as Temperatures
  const active = s ? ACTIVE_STATES.has(s.state ?? '') : false
  const progress = Math.max(0, Math.min(100, s?.progress ?? 0))

  return (
    <Card
      title={printerName(printer)}
      aside={
        status.dataUpdatedAt > 0 && (
          <span className={`text-xs ${offline ? 'text-warn' : 'text-muted'}`}>
            {offline ? 'Stale · ' : 'Updated '}
            {formatAgo(status.dataUpdatedAt, now)}
          </span>
        )
      }
    >
      {status.isPending ? (
        <p className="text-muted">Loading status…</p>
      ) : !s ? (
        <p className="text-danger">{status.error?.message ?? 'No status.'}</p>
      ) : (
        <div className="space-y-4">
          <div>
            <p className="text-lg font-semibold">
              {s.connected ? formatPrinterState(s.state) : 'Printer offline'}
            </p>
            {active && s.subtask_name && <p className="truncate text-muted">{s.subtask_name}</p>}
          </div>

          {active && (
            <div className="space-y-2">
              <div
                className="h-2 overflow-hidden rounded-full bg-surface-2"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
              >
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-700"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm">
                <span className="font-semibold tabular-nums">{Math.round(progress)}%</span>
                {typeof s.remaining_time === 'number' && (
                  <span className="text-muted tabular-nums">
                    {formatDuration(s.remaining_time)} left · done ~
                    {formatEta(s.remaining_time, now)}
                  </span>
                )}
                {typeof s.total_layers === 'number' && s.total_layers > 0 && (
                  <span className="text-muted tabular-nums">
                    Layer {s.layer_num ?? 0} / {s.total_layers}
                  </span>
                )}
              </div>
            </div>
          )}

          <dl className="grid grid-cols-3 gap-2 text-center">
            {(
              [
                ['Nozzle', temps.nozzle, temps.nozzle_target],
                ['Bed', temps.bed, temps.bed_target],
                ['Chamber', temps.chamber, temps.chamber_target],
              ] as const
            ).map(([label, current, target]) => (
              <div key={label} className="rounded-xl bg-surface-2 px-2 py-2">
                <dt className="text-xs text-muted">{label}</dt>
                <dd className="font-semibold tabular-nums">{formatTemp(current, target)}</dd>
              </div>
            ))}
          </dl>

          <CameraCheck printerId={printer.id} />
        </div>
      )}
    </Card>
  )
}
