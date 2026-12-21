import { useState } from 'react'
import { useQueueActions } from '../../api/actions'
import { useSkippedAfterFailure } from '../../api/queries'
import { queueItemName } from '../../lib/format'
import { buttonStyles } from '../ui/buttons'
import { ConfirmSheet } from '../ui/ConfirmSheet'

/**
 * After a failed or stopped print, Bambuddy skips this printer's jobs that
 * need a successful previous print, and the loop stops. This shows them and
 * puts them back (POST /queue/printer/{id}/resume).
 */
export function SkippedBanner({ printerId }: { printerId: number }) {
  const skipped = useSkippedAfterFailure(printerId)
  const { resumeAfterFailure } = useQueueActions()
  const [confirming, setConfirming] = useState(false)
  const items = skipped.data ?? []
  if (items.length === 0) return null

  const names = items.map(queueItemName)
  const summary =
    names.length <= 3
      ? names.join(', ')
      : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`

  return (
    <div className="space-y-3 rounded-2xl border border-warn/40 bg-warn/10 px-4 py-3">
      <div>
        <p className="font-medium">
          {items.length === 1 ? '1 job was skipped' : `${items.length} jobs were skipped`} because
          the last print failed
        </p>
        <p className="text-sm text-muted">{summary}</p>
      </div>
      <button
        type="button"
        disabled={resumeAfterFailure.isPending}
        onClick={() => setConfirming(true)}
        className={`${buttonStyles.secondary} w-full`}
      >
        Put back in the queue
      </button>

      <ConfirmSheet
        open={confirming}
        title="Put skipped jobs back?"
        confirmLabel={items.length === 1 ? 'Put it back' : `Put all ${items.length} back`}
        onConfirm={() => resumeAfterFailure.mutate(printerId)}
        onClose={() => setConfirming(false)}
      >
        <p>
          These go back into the queue and can start as soon as the printer is ready, so check the
          plate first:
        </p>
        <ul className="mt-2 list-disc pl-5 text-text">
          {names.map((name, index) => (
            <li key={items[index].id}>{name}</li>
          ))}
        </ul>
      </ConfirmSheet>
    </div>
  )
}
