import type { Printer } from '../api/types'
import { IS_MOCK } from '../config'
import { printerName } from '../lib/format'
import { ConnectionPill } from './ConnectionPill'

/**
 * Printer name (a switcher when there's more than one), connection state and
 * the About button.
 */
export function Header({
  printers,
  printer,
  onSelectPrinter,
  onOpenAbout,
}: {
  printers: Printer[]
  printer: Printer | undefined
  onSelectPrinter: (printerId: number) => void
  onOpenAbout: () => void
}) {
  return (
    <header className="pt-safe px-safe sticky top-0 z-20 border-b border-line bg-canvas/85 pb-2 backdrop-blur">
      <div className="mx-auto flex max-w-xl items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {printers.length > 1 && printer ? (
            <label className="relative min-w-0">
              <span className="sr-only">Printer</span>
              <select
                value={printer.id}
                onChange={(event) => onSelectPrinter(Number(event.target.value))}
                className="max-w-full appearance-none truncate rounded-lg bg-transparent py-1 pr-6 text-xl font-semibold"
              >
                {printers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {printerName(p)}
                  </option>
                ))}
              </select>
              <span
                aria-hidden
                className="pointer-events-none absolute top-1/2 right-1 -translate-y-1/2 text-muted"
              >
                ▾
              </span>
            </label>
          ) : (
            <h1 className="truncate text-xl font-semibold">
              {printer ? printerName(printer) : 'Bambuddy Go'}
            </h1>
          )}
          {IS_MOCK && <span className="text-sm text-warn">mock</span>}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <ConnectionPill />
          <button
            type="button"
            onClick={onOpenAbout}
            aria-label="About"
            className="flex size-11 items-center justify-center rounded-full text-muted active:bg-surface-2"
          >
            <svg
              viewBox="0 0 24 24"
              className="size-6"
              fill="none"
              stroke="currentColor"
              aria-hidden
            >
              <circle cx="12" cy="12" r="9" strokeWidth="1.8" />
              <path d="M12 11v6M12 7.5v.01" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>
    </header>
  )
}
