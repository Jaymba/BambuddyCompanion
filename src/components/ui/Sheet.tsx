import { type ReactNode, useEffect, useRef } from 'react'

/**
 * A bottom sheet on a native <dialog>: focus stays inside, Escape and a tap on
 * the dimmed backdrop close it. Content renders only while open.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      // A tap on the dimmed backdrop lands on the <dialog> itself.
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose()
      }}
      aria-label={title}
      className="mx-auto mt-auto mb-0 max-h-[85dvh] w-full max-w-xl rounded-t-2xl border border-b-0 border-line bg-surface p-0 text-text backdrop:bg-black/60"
    >
      {open && (
        <div className="pb-safe px-safe space-y-4 pt-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              className="-mr-2 min-h-11 rounded-xl px-3 font-medium text-accent active:bg-surface-2"
            >
              Close
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  )
}
