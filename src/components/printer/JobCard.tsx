import { printerCoverUrl } from '../../api/media'
import type { PrinterStatus } from '../../api/types'
import { formatDuration, formatEta, formatPrinterState } from '../../lib/format'
import { useNow } from '../../lib/useNow'
import { Card } from '../Card'
import { Thumb } from '../Thumb'
import { Freshness } from './Freshness'

/** The job on the printer: cover, progress, time left, ETA and layer. */
export function JobCard({ status, updatedAt }: { status: PrinterStatus; updatedAt: number }) {
  const now = useNow()
  const progress = Math.max(0, Math.min(100, status.progress ?? 0))
  const remaining = typeof status.remaining_time === 'number' ? status.remaining_time : null
  const paused = status.state === 'PAUSE'
  const name = status.subtask_name || status.current_print || 'Current print'
  // Sub-stage such as "Auto bed leveling" or "Heatbed preheating"; "Printing" adds nothing.
  const stage =
    status.stg_cur_name && status.stg_cur_name !== 'Printing' ? status.stg_cur_name : null
  const totalLayers = status.total_layers ?? 0

  return (
    <Card
      title={formatPrinterState(status.state)}
      tone={paused ? 'warn' : undefined}
      aside={<Freshness updatedAt={updatedAt} />}
    >
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <Thumb src={printerCoverUrl(status)} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-semibold">{name}</p>
            {stage && <p className="truncate text-sm text-muted">{stage}</p>}
            {totalLayers > 0 && (
              <p className="text-sm text-muted tabular-nums">
                Layer {status.layer_num ?? 0} of {totalLayers}
              </p>
            )}
          </div>
        </div>

        <div
          className="h-2.5 overflow-hidden rounded-full bg-surface-2"
          role="progressbar"
          aria-label="Print progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-700 ${paused ? 'bg-warn' : 'bg-accent'}`}
            style={{ width: `${progress}%` }}
          />
        </div>

        <dl className="grid grid-cols-3 gap-2">
          <Stat label="Progress" value={`${Math.round(progress)}%`} />
          <Stat label="Time left" value={remaining !== null ? formatDuration(remaining) : '–'} />
          <Stat
            label="Done at"
            value={remaining !== null && !paused ? formatEta(remaining, now) : '–'}
          />
        </dl>
      </div>
    </Card>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  )
}
