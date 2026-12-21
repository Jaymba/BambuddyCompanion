import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { restrictToVerticalAxis } from '@dnd-kit/modifiers'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { type ReactNode, useEffect, useRef } from 'react'
import { useQueueActions } from '../../api/actions'
import type { QueueBatch } from '../../api/types'
import { type QueueGroup, reorderPositions } from '../../lib/queue'
import { QueueCard } from './QueueCard'
import { QueueItemMenu } from './QueueItemMenu'
import { useStartJob } from './useStartJob'

/**
 * Pending jobs in queue order. Drag by the handle to reorder (on a phone,
 * press and hold the handle briefly first, so scrolling still works).
 */
export function UpNextList({
  groups,
  batches,
  printerLabel,
  preheatingIds,
  highlightId,
}: {
  groups: QueueGroup[]
  batches: Map<number, QueueBatch>
  printerLabel: (printerId: number | null) => string | null
  preheatingIds: Set<number>
  highlightId: number | null
}) {
  const { reorder } = useQueueActions()
  const { startJob, sheet: startSheet } = useStartJob()
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const move = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0) return
    reorder.mutate(reorderPositions(groups, from, to))
  }

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over) return
    const keys = groups.map((group) => group.key)
    move(keys.indexOf(String(active.id)), keys.indexOf(String(over.id)))
  }

  return (
    <>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[restrictToVerticalAxis]}
        onDragEnd={onDragEnd}
      >
        <SortableContext items={groups.map((g) => g.key)} strategy={verticalListSortingStrategy}>
          <ul className="space-y-2">
            {groups.map((group, index) => (
              <SortableRow
                key={group.key}
                id={group.key}
                highlighted={group.items.some((item) => item.id === highlightId)}
              >
                {(handle, dragging) => (
                  <QueueCard
                    item={group.lead}
                    copies={group.items.length}
                    batch={
                      group.lead.batch_id != null ? batches.get(group.lead.batch_id) : undefined
                    }
                    printerLabel={printerLabel(group.lead.printer_id)}
                    badges={
                      preheatingIds.has(group.lead.id) ? (
                        <span className="text-xs font-medium text-warn">Preheating</span>
                      ) : null
                    }
                    dragging={dragging}
                    highlighted={group.items.some((item) => item.id === highlightId)}
                    handle={handle}
                    menu={
                      <QueueItemMenu
                        items={group.items}
                        canMoveUp={index > 0}
                        preheating={preheatingIds.has(group.lead.id)}
                        onMoveToTop={() => move(index, 0)}
                        onStart={() => startJob(group.items)}
                      />
                    }
                  />
                )}
              </SortableRow>
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      {startSheet}
    </>
  )
}

function SortableRow({
  id,
  highlighted,
  children,
}: {
  id: string
  highlighted: boolean
  children: (handle: ReactNode, dragging: boolean) => ReactNode
}) {
  const rowRef = useRef<HTMLLIElement | null>(null)
  useEffect(() => {
    if (highlighted) rowRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [highlighted])

  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id })

  const handle = (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      aria-label="Drag to reorder"
      className="-ml-1 flex h-14 w-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-muted active:bg-surface-2"
    >
      <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
        <circle cx="9" cy="6" r="1.6" />
        <circle cx="15" cy="6" r="1.6" />
        <circle cx="9" cy="12" r="1.6" />
        <circle cx="15" cy="12" r="1.6" />
        <circle cx="9" cy="18" r="1.6" />
        <circle cx="15" cy="18" r="1.6" />
      </svg>
    </button>
  )

  return (
    <li
      ref={(node) => {
        setNodeRef(node)
        rowRef.current = node
      }}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        position: 'relative',
        zIndex: isDragging ? 10 : undefined,
      }}
    >
      {children(handle, isDragging)}
    </li>
  )
}
