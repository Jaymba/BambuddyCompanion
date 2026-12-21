import type { ReactNode } from 'react'
import { type ButtonStyle, buttonStyles } from './buttons'
import { HoldButton } from './HoldButton'
import { Sheet } from './Sheet'

/**
 * "Are you sure?" as a bottom sheet. `hold` makes the confirm button
 * hold-to-confirm, for things that can't be undone.
 */
export function ConfirmSheet({
  open,
  title,
  children,
  confirmLabel,
  tone = 'primary',
  hold = false,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  children: ReactNode
  confirmLabel: string
  tone?: ButtonStyle
  hold?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  const confirm = () => {
    onClose()
    onConfirm()
  }

  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="text-muted">{children}</div>
      <div className="flex flex-col gap-2 pt-2">
        {hold ? (
          <HoldButton onConfirm={confirm}>{confirmLabel}</HoldButton>
        ) : (
          <button type="button" onClick={confirm} className={`${buttonStyles[tone]} w-full`}>
            {confirmLabel}
          </button>
        )}
        <button type="button" onClick={onClose} className={`${buttonStyles.secondary} w-full`}>
          Cancel
        </button>
      </div>
    </Sheet>
  )
}
