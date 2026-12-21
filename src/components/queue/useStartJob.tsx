import { useState } from 'react'
import { useQueueActions } from '../../api/actions'
import type { QueueItem } from '../../api/types'
import { queueItemName } from '../../lib/format'
import { ConfirmSheet } from '../ui/ConfirmSheet'

/**
 * Releasing held jobs (manual start): one job, or every copy of a multi-copy
 * job. If Bambuddy says the loaded filament won't do, ask before starting
 * anyway. Render `sheet` somewhere in the caller.
 */
export function useStartJob() {
  const { start } = useQueueActions()
  const [blocked, setBlocked] = useState<QueueItem[] | null>(null)

  const startJob = (items: QueueItem[]) =>
    start.mutate({ ids: items.map((item) => item.id), onFilamentProblem: () => setBlocked(items) })

  const sheet = (
    <ConfirmSheet
      open={blocked !== null}
      title="Filament doesn't match"
      confirmLabel="Start anyway"
      onConfirm={() =>
        blocked && start.mutate({ ids: blocked.map((item) => item.id), skipFilamentCheck: true })
      }
      onClose={() => setBlocked(null)}
    >
      <p>
        Bambuddy says the filament loaded in the printer isn't enough for, or doesn't match,{' '}
        <strong className="text-text">{blocked ? queueItemName(blocked[0]) : ''}</strong>. Start it
        anyway?
      </p>
    </ConfirmSheet>
  )

  return { startJob, starting: start.isPending, sheet }
}
