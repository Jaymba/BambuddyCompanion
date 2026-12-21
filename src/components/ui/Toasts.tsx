import { dismissToast, useToasts } from '../../state/toasts'

/** Notices from actions, just above the tab bar. Tap to dismiss. */
export function Toasts() {
  const toasts = useToasts()
  if (toasts.length === 0) return null

  return (
    <div
      aria-live="polite"
      className="px-safe pointer-events-none fixed inset-x-0 z-30 flex flex-col items-center gap-2"
      style={{ bottom: 'calc(4.5rem + env(safe-area-inset-bottom))' }}
    >
      {toasts.map((toast) => (
        <button
          key={toast.id}
          type="button"
          onClick={() => dismissToast(toast.id)}
          className={`pointer-events-auto w-full max-w-xl rounded-xl px-4 py-3 text-left text-sm font-medium shadow-lg ${
            toast.tone === 'danger' ? 'bg-danger text-white' : 'bg-text text-canvas'
          }`}
        >
          {toast.message}
        </button>
      ))}
    </div>
  )
}
