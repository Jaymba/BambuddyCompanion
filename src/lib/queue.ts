import type { QueueItem } from '../api/types'

/** The text Bambuddy puts on jobs it skipped because the previous print failed. */
export const PREVIOUS_FAILED_MESSAGE = 'Previous print failed or was aborted'

/** FarmLoop is both flags on (PLAN §6). */
export function isFarmLoop(item: Pick<QueueItem, 'gcode_injection' | 'clears_plate'>): boolean {
  return item.gcode_injection && item.clears_plate
}

/**
 * One card in the "Up next" list: a single job, or consecutive copies of the
 * same multi-copy job (batch), which move and change together.
 */
export interface QueueGroup {
  key: string
  items: QueueItem[]
  /** The first item; what the card shows. */
  lead: QueueItem
}

export function byPosition(a: QueueItem, b: QueueItem): number {
  return a.position - b.position || a.id - b.id
}

/** Pending items in queue order, with consecutive copies of a batch folded together. */
export function groupPending(items: QueueItem[]): QueueGroup[] {
  const pending = items.filter((item) => item.status === 'pending').sort(byPosition)
  const groups: QueueGroup[] = []
  for (const item of pending) {
    const last = groups[groups.length - 1]
    if (
      last &&
      item.batch_id !== null &&
      item.batch_id !== undefined &&
      last.lead.batch_id === item.batch_id &&
      last.lead.printer_id === item.printer_id
    ) {
      last.items.push(item)
    } else {
      groups.push({ key: `item-${item.id}`, items: [item], lead: item })
    }
  }
  return groups
}

/**
 * Positions after moving one group to a new index. Reuses the pending items'
 * existing position numbers in the new order, so nothing outside the pending
 * list (printing or finished jobs, other printers' scoped items) shifts.
 */
export function reorderPositions(
  groups: QueueGroup[],
  fromIndex: number,
  toIndex: number,
): { id: number; position: number }[] {
  const moved = [...groups]
  const [group] = moved.splice(fromIndex, 1)
  moved.splice(toIndex, 0, group)
  const slots = groups
    .flatMap((g) => g.items)
    .map((item) => item.position)
    .sort((a, b) => a - b)
  return moved
    .flatMap((g) => g.items)
    .map((item, index) => ({ id: item.id, position: slots[index] }))
}

/** Applies new positions to a cached list (for an optimistic reorder). */
export function applyPositions(
  items: QueueItem[],
  positions: { id: number; position: number }[],
): QueueItem[] {
  const byId = new Map(positions.map((p) => [p.id, p.position]))
  return items.map((item) =>
    byId.has(item.id) ? { ...item, position: byId.get(item.id) as number } : item,
  )
}
