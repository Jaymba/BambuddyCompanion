import type { ReactNode } from 'react'
import { queueItemThumbnailUrl } from '../../api/media'
import type { QueueBatch, QueueItem } from '../../api/types'
import { formatSeconds, queueItemName } from '../../lib/format'
import { isFarmLoop } from '../../lib/queue'
import { Thumb } from '../Thumb'

export function Badge({
  tone = 'muted',
  children,
}: {
  tone?: 'ok' | 'warn' | 'accent' | 'muted' | 'danger'
  children: ReactNode
}) {
  const tones = {
    ok: 'border-ok/40 text-ok',
    warn: 'border-warn/40 text-warn',
    accent: 'border-accent/40 text-accent',
    muted: 'border-line text-muted',
    danger: 'border-danger/40 text-danger',
  }
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${tones[tone]}`}
    >
      {children}
    </span>
  )
}

/**
 * One queue job (or several copies of it): thumbnail, name, time, filament,
 * FarmLoop, batch progress and why it's waiting. `handle` and `menu` are the
 * drag handle and ⋯ button, supplied by the list.
 */
export function QueueCard({
  item,
  copies = 1,
  batch,
  printerLabel,
  badges,
  detail,
  handle,
  menu,
  dragging = false,
  highlighted = false,
}: {
  item: QueueItem
  copies?: number
  batch?: QueueBatch
  /** Shown when there's more than one printer. */
  printerLabel?: string | null
  badges?: ReactNode
  /** Replaces the waiting reason line. */
  detail?: ReactNode
  handle?: ReactNode
  menu?: ReactNode
  dragging?: boolean
  /** Just queued from the New tab. */
  highlighted?: boolean
}) {
  const time = item.print_time_seconds ? formatSeconds(item.print_time_seconds) : null
  // Why a pending job is waiting. Finished jobs keep their last reason; it no longer applies.
  const reason =
    item.status === 'pending' && item.waiting_reason && !item.manual_start
      ? item.waiting_reason
      : null

  return (
    <div
      className={`flex items-center gap-3 rounded-2xl border bg-surface p-3 select-none [-webkit-touch-callout:none] ${
        dragging
          ? 'border-accent shadow-xl'
          : highlighted
            ? 'border-accent ring-2 ring-accent/40'
            : 'border-line'
      }`}
    >
      {handle}
      <Thumb src={queueItemThumbnailUrl(item)} className="size-14" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="truncate font-semibold">
          {queueItemName(item)}
          {copies > 1 && <span className="font-normal text-muted"> ×{copies}</span>}
        </p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
          {time && <span className="tabular-nums">{copies > 1 ? `${time} each` : time}</span>}
          {item.filament_type && (
            <span className="inline-flex items-center gap-1">
              <span
                aria-hidden
                className="size-3 rounded-full border border-black/20"
                style={{ backgroundColor: item.filament_color ?? 'transparent' }}
              />
              {item.filament_type}
            </span>
          )}
          {printerLabel && <span className="truncate">{printerLabel}</span>}
        </div>
        <div className="flex flex-wrap gap-1">
          {isFarmLoop(item) && <Badge tone="ok">FarmLoop</Badge>}
          {item.manual_start && item.status === 'pending' && <Badge tone="warn">Held</Badge>}
          {batch && (
            <Badge>
              {batch.completed_count} of {batch.quantity} done
            </Badge>
          )}
          {badges}
        </div>
        {detail ?? (reason && <p className="truncate text-xs text-muted">{reason}</p>)}
      </div>
      {menu}
    </div>
  )
}
