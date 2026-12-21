import { useState } from 'react'
import { usePrinterActions, useQueueActions } from '../../api/actions'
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
import { isFarmLoop } from '../../lib/queue'
import { useNow } from '../../lib/useNow'
import { Card } from '../Card'
import { useStartJob } from '../queue/useStartJob'
import { Thumb } from '../Thumb'
import { buttonStyles } from '../ui/buttons'
import { ConfirmSheet } from '../ui/ConfirmSheet'
import { Freshness } from './Freshness'
import { PlateCheck } from './PlateCheck'

/**
 * Nothing printing: "Plate is clear" when Bambuddy is waiting for it, the
 * last print, and what's next in the queue (with Start for a held job).
 */
export function IdleCard({
  printerId,
  status,
  lastPrint,
  nextJob,
  updatedAt,
}: {
  printerId: number
  status: PrinterStatus
  lastPrint: Archive | undefined
  nextJob: QueueItem | undefined
  updatedAt: number
}) {
  const now = useNow(30_000)
  const offline = !status.connected
  const failed = status.state === 'FAILED'
  const { plateClear } = usePrinterActions(printerId)
  const { skipPreheat } = useQueueActions()
  const { startJob, starting, sheet: startSheet } = useStartJob()
  const [confirmingPlate, setConfirmingPlate] = useState(false)
  const preheating = nextJob && status.queue_preheat?.queue_item_id === nextJob.id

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
          <div className="space-y-2 rounded-xl border border-warn/40 bg-warn/10 p-3">
            <p className="text-sm">
              Bambuddy is waiting for the plate to be cleared before it starts the next job.
            </p>
            <button
              type="button"
              disabled={plateClear.isPending}
              onClick={() => setConfirmingPlate(true)}
              className={`${buttonStyles.primary} w-full`}
            >
              Plate is clear — start next
            </button>
          </div>
        )}

        {lastPrint ? (
          <LastPrint archive={lastPrint} now={now} />
        ) : (
          !offline && <p className="text-muted">Ready for a print.</p>
        )}

        {nextJob && (
          <div className="space-y-3 border-t border-line pt-3">
            <p className="text-xs font-semibold tracking-wide text-muted uppercase">Up next</p>
            <div className="flex items-center gap-3">
              <Thumb src={queueItemThumbnailUrl(nextJob)} className="size-12" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{queueItemName(nextJob)}</p>
                <p className="truncate text-sm text-muted">
                  {[
                    nextJob.print_time_seconds ? formatSeconds(nextJob.print_time_seconds) : null,
                    isFarmLoop(nextJob) ? 'FarmLoop' : null,
                    preheating
                      ? 'Preheating'
                      : nextJob.manual_start
                        ? 'Held until you start it'
                        : nextJob.waiting_reason,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            </div>
            {nextJob.manual_start && !offline && (
              <button
                type="button"
                disabled={starting}
                onClick={() => startJob([nextJob])}
                className={`${buttonStyles.secondary} w-full`}
              >
                Start {queueItemName(nextJob)}
              </button>
            )}
            {preheating && (
              <button
                type="button"
                disabled={skipPreheat.isPending}
                onClick={() => skipPreheat.mutate(nextJob.id)}
                className={`${buttonStyles.secondary} w-full`}
              >
                Skip the preheat and start now
              </button>
            )}
          </div>
        )}
      </div>

      <ConfirmSheet
        open={confirmingPlate}
        title="Is the plate clear?"
        confirmLabel="Plate is clear"
        onConfirm={() => plateClear.mutate()}
        onClose={() => setConfirmingPlate(false)}
      >
        <p>
          {nextJob ? (
            <>
              Bambuddy starts <strong className="text-text">{queueItemName(nextJob)}</strong> as
              soon as you confirm.
            </>
          ) : (
            'Bambuddy can start the next job as soon as you confirm.'
          )}{' '}
          Check the camera first.
        </p>
        <div className="mt-3">
          <PlateCheck printerId={printerId} plateType={nextJob?.bed_type} />
        </div>
      </ConfirmSheet>
      {startSheet}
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
