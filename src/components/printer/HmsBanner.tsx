import { useEffect } from 'react'
import type { HmsError } from '../../api/types'
import { useStoredState } from '../../lib/storage'

const isStringList = (value: unknown) =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')

// Bambu HMS severity: 1 fatal, 2 serious, 3 common, 4 info.
const SERIOUS = 2

function errorKey(printerId: number, error: HmsError): string {
  return `${printerId}:${error.full_code}`
}

/** "0300960000030001" → "0300-9600-0003-0001", as Bambu writes HMS codes. */
function formatHmsCode(code: string): string {
  return /^[0-9a-f]{16}$/i.test(code) ? (code.match(/.{4}/g) ?? [code]).join('-') : code
}

/**
 * Printer errors (HMS). "Dismiss" only hides an error in this app; it doesn't
 * clear it on the printer (PLAN §5.1). A dismissed error shows again if it
 * goes away and later comes back.
 */
export function HmsBanner({ printerId, errors }: { printerId: number; errors: HmsError[] }) {
  const [dismissed, setDismissed] = useStoredState<string[]>('hms-dismissed', [], isStringList)

  // Forget dismissals for errors the printer no longer reports.
  useEffect(() => {
    const prefix = `${printerId}:`
    const active = new Set(errors.map((error) => errorKey(printerId, error)))
    const kept = dismissed.filter((key) => !key.startsWith(prefix) || active.has(key))
    if (kept.length !== dismissed.length) setDismissed(kept)
  }, [printerId, errors, dismissed, setDismissed])

  const visible = errors.filter((error) => !dismissed.includes(errorKey(printerId, error)))
  if (visible.length === 0) return null

  return (
    <div className="space-y-2">
      {visible.map((error) => {
        const serious = error.severity > 0 && error.severity <= SERIOUS
        return (
          <div
            key={error.full_code}
            role="alert"
            className={`flex items-start gap-3 rounded-2xl border px-4 py-3 ${
              serious ? 'border-danger/40 bg-danger/10' : 'border-warn/40 bg-warn/10'
            }`}
          >
            <span
              aria-hidden
              className={`mt-0.5 font-bold ${serious ? 'text-danger' : 'text-warn'}`}
            >
              !
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-medium">{error.description || 'Printer error'}</p>
              <p className="text-xs text-muted">HMS {formatHmsCode(error.full_code)}</p>
            </div>
            <button
              type="button"
              onClick={() => setDismissed([...dismissed, errorKey(printerId, error)])}
              aria-label="Dismiss"
              className="-my-2 -mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-muted active:bg-surface-2"
            >
              <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
                <path
                  d="M6 6l12 12M18 6L6 18"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        )
      })}
    </div>
  )
}
