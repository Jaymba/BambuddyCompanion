import { useQueries, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { getPrinterStatus } from '../../api/endpoints'
import { queryKeys, useActiveQueue, usePrinters, useQueueBatches } from '../../api/queries'
import type { Printer, QueueItem } from '../../api/types'
import { printerName } from '../../lib/format'
import { byPosition, groupPending } from '../../lib/queue'
import { Segmented } from '../Segmented'
import { HistoryList } from './HistoryList'
import { Badge, QueueCard } from './QueueCard'
import { QueueItemMenu } from './QueueItemMenu'
import { SkippedBanner } from './SkippedBanner'
import { UpNextList } from './UpNextList'

type Section = 'next' | 'done'

const SECTIONS = [
  { value: 'next', label: 'Up next' },
  { value: 'done', label: 'Done' },
] as const

/** The Queue tab (PLAN §7.2). */
export function QueueView({ highlightId = null }: { highlightId?: number | null }) {
  const [section, setSection] = useState<Section>('next')
  const queryClient = useQueryClient()
  const printers = usePrinters()
  const active = useActiveQueue({ fast: true })
  const refreshing = active.isFetching

  const list = printers.data ?? []
  const printerLabel = (printerId: number | null): string | null => {
    if (list.length <= 1) return null
    if (printerId === null) return 'Any printer'
    const printer = list.find((p) => p.id === printerId)
    return printer ? printerName(printer) : null
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Segmented label="Queue section" options={SECTIONS} value={section} onChange={setSection} />
        <button
          type="button"
          onClick={() => void queryClient.invalidateQueries({ queryKey: queryKeys.queueAll })}
          aria-label="Refresh"
          className="flex size-11 items-center justify-center rounded-full text-muted active:bg-surface-2"
        >
          <svg
            viewBox="0 0 24 24"
            className={`size-5 ${refreshing ? 'animate-spin' : ''}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden
          >
            <path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v4h-4" />
          </svg>
        </button>
      </div>

      {section === 'next' ? (
        <UpNext
          printers={list}
          items={active.data}
          error={active.error}
          printerLabel={printerLabel}
          highlightId={highlightId}
        />
      ) : (
        <HistoryList printerLabel={printerLabel} />
      )}
    </div>
  )
}

function UpNext({
  printers,
  items,
  error,
  printerLabel,
  highlightId,
}: {
  printers: Printer[]
  items: QueueItem[] | undefined
  error: Error | null
  printerLabel: (printerId: number | null) => string | null
  highlightId: number | null
}) {
  const hasBatches = (items ?? []).some((item) => item.batch_id != null)
  const batches = useQueueBatches({ enabled: hasBatches })
  const batchMap = new Map((batches.data ?? []).map((batch) => [batch.id, batch]))

  // Which pending job each printer is preheating for, to offer "Skip the preheat".
  const statuses = useQueries({
    queries: printers.map((printer) => ({
      queryKey: queryKeys.printerStatus(printer.id),
      queryFn: () => getPrinterStatus(printer.id),
      staleTime: 10_000,
    })),
  })
  const preheatingIds = new Set(
    statuses
      .map((status) => status.data?.queue_preheat?.queue_item_id)
      .filter((id): id is number => typeof id === 'number'),
  )

  if (!items) {
    return <p className="text-center text-muted">{error ? error.message : 'Loading…'}</p>
  }

  const printing = items.filter((item) => item.status === 'printing').sort(byPosition)
  const groups = groupPending(items)

  return (
    <div className="space-y-4">
      {printers.map((printer) => (
        <SkippedBanner key={printer.id} printerId={printer.id} />
      ))}

      {printing.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold tracking-wide text-muted uppercase">Printing</h2>
          <ul className="space-y-2">
            {printing.map((item) => (
              <li key={item.id}>
                <QueueCard
                  item={item}
                  batch={item.batch_id != null ? batchMap.get(item.batch_id) : undefined}
                  printerLabel={printerLabel(item.printer_id)}
                  badges={<Badge tone="accent">Printing</Badge>}
                  highlighted={item.id === highlightId}
                  detail={null}
                  menu={
                    <QueueItemMenu
                      items={[item]}
                      canMoveUp={false}
                      preheating={false}
                      onMoveToTop={() => {}}
                      onStart={() => {}}
                    />
                  }
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold tracking-wide text-muted uppercase">Up next</h2>
        {groups.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-muted">
            Nothing waiting. Jobs you queue in Bambuddy show up here.
          </p>
        ) : (
          <UpNextList
            groups={groups}
            batches={batchMap}
            printerLabel={printerLabel}
            preheatingIds={preheatingIds}
            highlightId={highlightId}
          />
        )}
      </section>
    </div>
  )
}
