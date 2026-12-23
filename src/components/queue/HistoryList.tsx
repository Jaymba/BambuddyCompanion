import { useMemo, useState } from 'react'
import { useClips, useQueueHistory } from '../../api/queries'
import type { QueueItem } from '../../api/types'
import { formatWhen, parseServerDate, queueItemName } from '../../lib/format'
import { useNow } from '../../lib/useNow'
import { type ClipsJob, ClipsSheet, PlayIcon } from '../clips/ClipsSheet'
import { buttonStyles } from '../ui/buttons'
import { Badge, QueueCard } from './QueueCard'

const STATUS: Record<string, { label: string; tone: 'ok' | 'danger' | 'muted' | 'warn' }> = {
  completed: { label: 'Finished', tone: 'ok' },
  failed: { label: 'Failed', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
  skipped: { label: 'Skipped', tone: 'warn' },
}

/**
 * Finished, failed, skipped and cancelled jobs, newest first, a page at a
 * time. A job with a clip (PLAN §7.7) has a play button; without the capture
 * service there's simply none.
 */
export function HistoryList({
  printerLabel,
}: {
  printerLabel: (printerId: number | null) => string | null
}) {
  const history = useQueueHistory()
  const now = useNow(60_000)
  const items: QueueItem[] = history.data?.pages.flatMap((page) => page.items) ?? []
  const clips = useClips()
  const clipCount = useMemo(() => {
    const counts = new Map<number, number>()
    for (const clip of clips.data?.clips ?? []) {
      if (clip.queue_item_id !== null)
        counts.set(clip.queue_item_id, (counts.get(clip.queue_item_id) ?? 0) + 1)
    }
    return counts
  }, [clips.data])
  const [watching, setWatching] = useState<ClipsJob | null>(null)

  if (history.isPending) return <p className="text-center text-muted">Loading…</p>
  if (history.isError) return <p className="text-center text-danger">{history.error.message}</p>
  if (items.length === 0) return <p className="text-center text-muted">Nothing finished yet.</p>

  return (
    <div className="space-y-2">
      <ul className="space-y-2">
        {items.map((item) => {
          const status = STATUS[item.status] ?? { label: item.status, tone: 'muted' as const }
          const when = parseServerDate(item.completed_at)
          return (
            <li key={item.id}>
              <QueueCard
                item={item}
                printerLabel={printerLabel(item.printer_id)}
                badges={
                  <>
                    <Badge tone={status.tone}>{status.label}</Badge>
                    {when !== null && (
                      <span className="text-xs text-muted">{formatWhen(when, now)}</span>
                    )}
                  </>
                }
                detail={
                  item.error_message ? (
                    <p className="truncate text-xs text-muted">{item.error_message}</p>
                  ) : null
                }
                menu={
                  clipCount.has(item.id) && (
                    <button
                      type="button"
                      onClick={() =>
                        setWatching({ queueItemId: item.id, name: queueItemName(item) })
                      }
                      aria-label={`Watch the ${clipCount.get(item.id) === 1 ? 'clip' : 'clips'} of ${queueItemName(item)}`}
                      className="grid size-11 shrink-0 place-items-center rounded-full border border-line bg-surface-2 text-accent active:opacity-80"
                    >
                      <PlayIcon className="ml-0.5 size-5" />
                    </button>
                  )
                }
              />
            </li>
          )
        })}
      </ul>
      {history.hasNextPage && (
        <button
          type="button"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
          className={`${buttonStyles.secondary} w-full`}
        >
          {history.isFetchingNextPage ? 'Loading…' : 'Show more'}
        </button>
      )}
      <ClipsSheet open={watching !== null} onClose={() => setWatching(null)} job={watching} />
    </div>
  )
}
