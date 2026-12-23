import { type ReactNode, useRef, useState } from 'react'

export type SwipeSide = 'left' | 'right'

/** How far (px) a card has to be dragged before letting go files it. */
const THRESHOLD = 96
const FLY_MS = 180

/**
 * A card to fling left or right with a finger (or the mouse); up and down
 * still scroll. `left` and `right` show over the card as it's dragged that
 * way. Key it per item so each one starts in the middle.
 */
export function SwipeCard({
  left,
  right,
  onSwipe,
  children,
}: {
  left: ReactNode
  right: ReactNode
  onSwipe: (side: SwipeSide) => void
  children: ReactNode
}) {
  const [dx, setDx] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [gone, setGone] = useState<SwipeSide | null>(null)
  /** Where the finger went down, less how far the card already was. */
  const origin = useRef<number | null>(null)

  const release = () => {
    if (origin.current === null) return
    origin.current = null
    setDragging(false)
    if (Math.abs(dx) < THRESHOLD) {
      setDx(0)
      return
    }
    const side: SwipeSide = dx > 0 ? 'right' : 'left'
    setGone(side)
    window.setTimeout(() => onSwipe(side), FLY_MS)
  }

  const offset = gone ? (gone === 'right' ? 1 : -1) * window.innerWidth : dx
  const strength = Math.min(1, Math.abs(dx) / THRESHOLD)

  return (
    <div
      className="relative cursor-grab touch-pan-y select-none active:cursor-grabbing"
      style={{
        transform: `translateX(${offset}px) rotate(${offset / 24}deg)`,
        transition: dragging ? 'none' : `transform ${FLY_MS}ms ease-out`,
      }}
      onPointerDown={(event) => {
        if (gone) return
        origin.current = event.clientX - dx
        setDragging(true)
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        if (origin.current !== null) setDx(event.clientX - origin.current)
      }}
      onPointerUp={release}
      // The page took over to scroll.
      onPointerCancel={() => {
        origin.current = null
        setDragging(false)
        setDx(0)
      }}
    >
      {children}
      <div
        aria-hidden
        className="pointer-events-none absolute top-3 left-3"
        style={{ opacity: gone === 'right' ? 1 : dx > 0 ? strength : 0 }}
      >
        {right}
      </div>
      <div
        aria-hidden
        className="pointer-events-none absolute top-3 right-3"
        style={{ opacity: gone === 'left' ? 1 : dx < 0 ? strength : 0 }}
      >
        {left}
      </div>
    </div>
  )
}
