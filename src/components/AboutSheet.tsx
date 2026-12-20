import { useEffect, useRef } from 'react'
import { usePrinters, useVersion } from '../api/queries'
import { SCHEMA_BAMBUDDY_VERSION } from '../api/schema-version'
import { IS_MOCK } from '../config'
import { printerName } from '../lib/format'

/**
 * Bottom sheet with the Bambuddy connection and version (warns when it differs
 * from the version the API types were generated from), and this app's build.
 */
export function AboutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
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
      aria-labelledby="about-title"
      className="mx-auto mt-auto mb-0 max-h-[85dvh] w-full max-w-xl rounded-t-2xl border border-b-0 border-line bg-surface p-0 text-text backdrop:bg-black/60"
    >
      {open && <AboutContent onClose={onClose} />}
    </dialog>
  )
}

function AboutContent({ onClose }: { onClose: () => void }) {
  const version = useVersion()
  const printers = usePrinters()
  const mismatch =
    !IS_MOCK && version.data && version.data.version !== SCHEMA_BAMBUDDY_VERSION
      ? version.data.version
      : null

  return (
    <div className="pb-safe px-safe space-y-5 pt-4">
      <div className="flex items-center justify-between">
        <h2 id="about-title" className="text-lg font-semibold">
          About
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="min-h-11 rounded-xl px-3 font-medium text-accent active:bg-surface-2"
        >
          Done
        </button>
      </div>

      <section className="space-y-1">
        <h3 className="text-sm font-semibold tracking-wide text-muted uppercase">Bambuddy</h3>
        {version.isPending ? (
          <p className="text-muted">Connecting…</p>
        ) : version.data ? (
          <p className="flex items-center gap-2 font-semibold">
            <span aria-hidden className="text-ok">
              ✓
            </span>
            Connected to Bambuddy {version.data.version}
          </p>
        ) : (
          <p className="text-danger">{version.error?.message ?? "Can't reach Bambuddy."}</p>
        )}
        {printers.data && (
          <p className="text-muted">
            {printers.data.length === 0
              ? 'No printers set up in Bambuddy yet.'
              : `Printers: ${printers.data.map(printerName).join(', ')}`}
          </p>
        )}
        {mismatch && (
          <p className="text-sm text-warn">
            This app was built against Bambuddy {SCHEMA_BAMBUDDY_VERSION}, but yours runs {mismatch}
            . Run <code>npm run gen:api</code> and check for changes.
          </p>
        )}
      </section>

      <section className="space-y-1">
        <h3 className="text-sm font-semibold tracking-wide text-muted uppercase">This app</h3>
        <p>
          Bambuddy Go {__APP_VERSION__}
          {IS_MOCK && <span className="text-warn"> · mock mode</span>}
        </p>
        <p className="text-sm text-muted">Built {new Date(__BUILD_TIME__).toLocaleString()}</p>
      </section>
    </div>
  )
}
