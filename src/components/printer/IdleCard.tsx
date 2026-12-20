import { archiveThumbnailUrl, queueItemThumbnailUrl } from '../../api/media'
import type { Archive, PrinterStatus, QueueItem } from '../../api/types'
import {
  formatArchiveStatus,
  formatPrinterState,
  formatSeconds,
  formatWhen,
  parseServerDate,
  queueItemName,
  stripPrintExtension,
} from '../../lib/format'
import { useNow } from '../../lib/useNow'
import { Card } from '../Card'
import { Thumb } from '../Thumb'
import { Freshness } from './Freshness'

/**
 * Nothing printing: the last print, what's next in the queue, and whether
 * Bambuddy is waiting for the plate. Starting the next job and "Plate is
 * clear" are actions, so they arrive with Phase 2.
 */
export function IdleCard({
  status,
  lastPrint,
  nextJob,
  updatedAt,
}: {
  status: PrinterStatus
  lastPrint: Archive | undefined
  nextJob: QueueItem | undefined
  updatedAt: number
}) {
  const now = useNow(30_000)
  const offline = !status.connected
  const failed = status.state === 'FAILED'

  return (
    <Card
      title={offline ? 'Printer offline' : formatPrinterState(status.state)}
      tone={offline ? 'danger' : failed ? 'warn' : undefined}
      aside={<Freshness updatedAt={updatedAt} />}
    >
      <div className="space-y-4">
        {offline && (
          <p className="text-sm text-muted">
            Bambuddy can't reach the printer. Check that it's on and connected to the network.
          </p>
        )}

        {status.awaiting_plate_clear && (
          <p className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm">
            Bambuddy is waiting for the plate to be cleared before it starts the next job.
          </p>
        )}

        {lastPrint ? (
          <LastPrint archive={lastPrint} now={now} />
        ) : (
          !offline && <p className="text-muted">Ready for a print.</p>
        )}

        {nextJob && (
          <div className="border-t border-line pt-3">
            <p className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Up next</p>
            <div className="flex items-center gap-3">
              <Thumb src={queueItemThumbnailUrl(nextJob)} className="size-12" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{queueItemName(nextJob)}</p>
                <p className="truncate text-sm text-muted">
                  {[
                    nextJob.print_time_seconds ? formatSeconds(nextJob.print_time_seconds) : null,
                    nextJob.gcode_injection && nextJob.clears_plate ? 'FarmLoop' : null,
                    nextJob.manual_start ? 'Waiting for manual start' : nextJob.waiting_reason,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </Card>
  )
}

function LastPrint({ archive, now }: { archive: Archive; now: number }) {
  const finishedAt = parseServerDate(archive.completed_at ?? archive.started_at)
  const seconds = archive.actual_time_seconds ?? archive.print_time_seconds
  const name = archive.print_name || stripPrintExtension(archive.filename)
  const failed = archive.status === 'failed'

  return (
    <div>
      <p className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Last print</p>
      <div className="flex items-center gap-3">
        <Thumb src={archiveThumbnailUrl(archive.id)} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold">{name}</p>
          <p className={`text-sm ${failed ? 'text-danger' : 'text-muted'}`}>
            {[
              formatArchiveStatus(archive.status),
              finishedAt !== null ? formatWhen(finishedAt, now) : null,
              seconds ? formatSeconds(seconds) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {failed && archive.failure_reason && (
            <p className="truncate text-sm text-muted">{archive.failure_reason}</p>
          )}
        </div>
      </div>
    </div>
  )
}
