import { type ReactNode, useEffect, useRef, useState } from 'react'
import { HOLD_TO_CONFIRM_MS } from '../../config'
import { buttonStyles } from './buttons'

/**
 * A button that fires only after being held down, for actions that can't be
 * undone (Stop). Letting go early cancels. Works with touch, mouse and keyboard
 * (hold Space or Enter).
 */
export function HoldButton({
  onConfirm,
  children,
  disabled = false,
}: {
  onConfirm: () => void
  children: ReactNode
  disabled?: boolean
}) {
  const [holding, setHolding] = useState(false)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const begin = () => {
    if (disabled || timer.current !== undefined) return
    setHolding(true)
    timer.current = window.setTimeout(() => {
      timer.current = undefined
      setHolding(false)
      onConfirm()
    }, HOLD_TO_CONFIRM_MS)
  }
  const end = () => {
    window.clearTimeout(timer.current)
    timer.current = undefined
    setHolding(false)
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={begin}
      onPointerUp={end}
      onPointerLeave={end}
      onPointerCancel={end}
      onKeyDown={(event) => {
        if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) begin()
      }}
      onKeyUp={end}
      onContextMenu={(event) => event.preventDefault()}
      className={`${buttonStyles.danger} relative w-full touch-none overflow-hidden [-webkit-touch-callout:none]`}
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 bg-black/25"
        style={{
          width: holding ? '100%' : '0%',
          transition: holding ? `width ${HOLD_TO_CONFIRM_MS}ms linear` : 'none',
        }}
      />
      <span className="relative">{holding ? 'Keep holding…' : children}</span>
    </button>
  )
}
