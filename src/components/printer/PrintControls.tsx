import { useState } from 'react'
import { usePrinterActions } from '../../api/actions'
import type { PrinterStatus, QueueItem } from '../../api/types'
import { buttonStyles } from '../ui/buttons'
import { ConfirmSheet } from '../ui/ConfirmSheet'

type Confirming = 'pause' | 'stop' | null

/** Pause/Resume and Stop for the job on the printer. */
export function PrintControls({
  printerId,
  status,
  currentJob,
}: {
  printerId: number
  status: PrinterStatus
  currentJob: QueueItem | undefined
}) {
  const actions = usePrinterActions(printerId)
  const [confirming, setConfirming] = useState<Confirming>(null)
  const paused = status.state === 'PAUSE'
  const name = status.subtask_name || 'this print'
  const busy = actions.pause.isPending || actions.resume.isPending || actions.stop.isPending

  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        {paused ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => actions.resume.mutate()}
            className={buttonStyles.primary}
          >
            <Icon path="M7 5l12 7-12 7z" />
            Resume
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirming('pause')}
            className={buttonStyles.secondary}
          >
            <Icon path="M7 5h3v14H7zM14 5h3v14h-3z" />
            Pause
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => setConfirming('stop')}
          className={buttonStyles.dangerOutline}
        >
          <Icon path="M6 6h12v12H6z" />
          Stop
        </button>
      </div>

      <ConfirmSheet
        open={confirming === 'pause'}
        title="Pause the print?"
        confirmLabel="Pause"
        onConfirm={() => actions.pause.mutate()}
        onClose={() => setConfirming(null)}
      >
        <p>
          The printer pauses <strong className="text-text">{name}</strong> and waits. You can resume
          it from here.
        </p>
      </ConfirmSheet>

      <ConfirmSheet
        open={confirming === 'stop'}
        title="Stop the print?"
        confirmLabel="Hold to stop"
        hold
        onConfirm={() => actions.stop.mutate(currentJob?.id ?? null)}
        onClose={() => setConfirming(null)}
      >
        <p>
          <strong className="text-text">{name}</strong> stops for good; it can't be resumed.
          {currentJob && ' Bambuddy marks the queue job as cancelled.'}
        </p>
      </ConfirmSheet>
    </>
  )
}

/** Chamber light on/off. Works whether or not anything is printing. */
export function LightSwitch({ printerId, status }: { printerId: number; status: PrinterStatus }) {
  const { light } = usePrinterActions(printerId)
  const on = status.chamber_light

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => light.mutate(!on)}
      className="flex min-h-12 w-full items-center justify-between rounded-xl border border-line bg-surface px-4 active:bg-surface-2"
    >
      <span className="font-medium">Chamber light</span>
      <span
        aria-hidden
        className={`relative h-7 w-12 rounded-full transition-colors ${on ? 'bg-ok' : 'bg-surface-2 ring-1 ring-line'}`}
      >
        <span
          className={`absolute top-0.5 size-6 rounded-full bg-white shadow transition-[left] ${on ? 'left-[1.375rem]' : 'left-0.5'}`}
        />
      </span>
    </button>
  )
}

function Icon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
      <path d={path} />
    </svg>
  )
}
