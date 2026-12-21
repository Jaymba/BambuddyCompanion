import { useQueueHistory } from '../../api/queries'
import type { QueueItem } from '../../api/types'
import { formatWhen, parseServerDate } from '../../lib/format'
import { useNow } from '../../lib/useNow'
import { buttonStyles } from '../ui/buttons'
import { Badge, QueueCard } from './QueueCard'

const STATUS: Record<string, { label: string; tone: 'ok' | 'danger' | 'muted' | 'warn' }> = {
  completed: { label: 'Finished', tone: 'ok' },
  failed: { label: 'Failed', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
  skipped: { label: 'Skipped', tone: 'warn' },
}

/** Finished, failed, skipped and cancelled jobs, newest first, a page at a time. */
export function HistoryList({
  printerLabel,
}: {
  printerLabel: (printerId: number | null) => string | null
}) {
  const history = useQueueHistory()
  const now = useNow(60_000)
  const items: QueueItem[] = history.data?.pages.flatMap((page) => page.items) ?? []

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
    </div>
  )
}
