import { useState } from 'react'
import { usePrinterActions, useQueueActions } from '../../api/actions'
import type { QueueItem } from '../../api/types'
import { queueItemName } from '../../lib/format'
import { isFarmLoop } from '../../lib/queue'
import { ConfirmSheet } from '../ui/ConfirmSheet'
import { Sheet } from '../ui/Sheet'

type Confirming = 'cancel' | 'delete' | 'stop' | null

function MenuButton({
  label,
  hint,
  danger = false,
  onClick,
}: {
  label: string
  hint?: string
  danger?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-12 w-full flex-col items-start justify-center rounded-xl px-3 py-2 text-left active:bg-surface-2"
    >
      <span className={`font-medium ${danger ? 'text-danger' : ''}`}>{label}</span>
      {hint && <span className="text-sm text-muted">{hint}</span>}
    </button>
  )
}

/**
 * The ⋯ menu for a pending job (or all copies of one), or for the job that's
 * printing. Actions that can't be undone ask first.
 */
export function QueueItemMenu({
  items,
  canMoveUp,
  preheating,
  onMoveToTop,
  onStart,
}: {
  items: QueueItem[]
  canMoveUp: boolean
  preheating: boolean
  onMoveToTop: () => void
  onStart: () => void
}) {
  const lead = items[0]
  const ids = items.map((item) => item.id)
  const copies = items.length
  const name = queueItemName(lead)
  const printing = lead.status === 'printing'
  const farmLoop = isFarmLoop(lead)

  const queue = useQueueActions()
  const printer = usePrinterActions(lead.printer_id ?? -1)
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState<Confirming>(null)

  const run = (action: () => void) => {
    setOpen(false)
    action()
  }
  const confirm = (which: Confirming) => {
    setOpen(false)
    setConfirming(which)
  }
  const all = copies > 1 ? ` all ${copies} copies` : ''

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Options for ${name}`}
        className="-mr-1 flex size-11 shrink-0 items-center justify-center rounded-full text-muted active:bg-surface-2"
      >
        <svg viewBox="0 0 24 24" className="size-6" fill="currentColor" aria-hidden>
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={copies > 1 ? `${name} ×${copies}` : name}
      >
        <div className="-mx-3 divide-y divide-line">
          {printing ? (
            <MenuButton
              label="Stop print"
              hint="Stops the printer and marks the job cancelled"
              danger
              onClick={() => confirm('stop')}
            />
          ) : (
            <>
              {lead.manual_start && (
                <MenuButton
                  label={copies > 1 ? `Start${all}` : 'Start'}
                  hint="Release it to print when the printer is ready"
                  onClick={() => run(onStart)}
                />
              )}
              {preheating && (
                <MenuButton
                  label="Skip the preheat"
                  hint="Start now instead of waiting for the chamber"
                  onClick={() => run(() => queue.skipPreheat.mutate(lead.id))}
                />
              )}
              {canMoveUp && <MenuButton label="Move to top" onClick={() => run(onMoveToTop)} />}
              <MenuButton
                label={farmLoop ? 'Turn FarmLoop off' : 'Turn FarmLoop on'}
                hint={
                  farmLoop
                    ? 'Bambuddy waits for "Plate is clear" after it'
                    : 'Pushes the part off and starts the next job by itself'
                }
                onClick={() =>
                  run(() =>
                    queue.update.mutate({
                      ids,
                      // FarmLoop is both flags; turning it on also keeps the
                      // previous-success safeguard on (PLAN §6).
                      changes: farmLoop
                        ? { gcode_injection: false, clears_plate: false }
                        : {
                            gcode_injection: true,
                            clears_plate: true,
                            require_previous_success: true,
                          },
                      message: farmLoop ? 'FarmLoop off' : 'FarmLoop on',
                    }),
                  )
                }
              />
              <MenuButton
                label={`Cancel${all}`}
                hint="Stays in the Done list as cancelled"
                danger
                onClick={() => confirm('cancel')}
              />
              <MenuButton
                label={`Delete${all}`}
                hint="Removes it from the queue entirely"
                danger
                onClick={() => confirm('delete')}
              />
            </>
          )}
        </div>
      </Sheet>

      <ConfirmSheet
        open={confirming === 'cancel'}
        title={copies > 1 ? `Cancel ${copies} copies?` : 'Cancel this job?'}
        confirmLabel={copies > 1 ? `Cancel ${copies} copies` : 'Cancel job'}
        tone="danger"
        onConfirm={() => queue.cancel.mutate(ids)}
        onClose={() => setConfirming(null)}
      >
        <p>
          <strong className="text-text">{name}</strong> won't print. It stays in the Done list as
          cancelled.
        </p>
      </ConfirmSheet>

      <ConfirmSheet
        open={confirming === 'delete'}
        title={copies > 1 ? `Delete ${copies} copies?` : 'Delete this job?'}
        confirmLabel="Delete"
        tone="danger"
        onConfirm={() => queue.remove.mutate(ids)}
        onClose={() => setConfirming(null)}
      >
        <p>
          <strong className="text-text">{name}</strong> is removed from the queue and won't show in
          the Done list.
        </p>
      </ConfirmSheet>

      <ConfirmSheet
        open={confirming === 'stop'}
        title="Stop the print?"
        confirmLabel="Hold to stop"
        hold
        onConfirm={() => printer.stop.mutate(lead.id)}
        onClose={() => setConfirming(null)}
      >
        <p>
          <strong className="text-text">{name}</strong> stops for good; it can't be resumed.
          Bambuddy marks the queue job as cancelled.
        </p>
      </ConfirmSheet>
    </>
  )
}
