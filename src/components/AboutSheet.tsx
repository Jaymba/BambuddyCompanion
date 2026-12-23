import { usePrinters, useVersion } from '../api/queries'
import { SCHEMA_BAMBUDDY_VERSION } from '../api/schema-version'
import { IS_MOCK } from '../config'
import { printerName } from '../lib/format'
import { applyUpdate, checkForUpdate, useUpdateStatus } from '../state/updates'
import { buttonStyles } from './ui/buttons'
import { Sheet } from './ui/Sheet'

/**
 * Bambuddy's connection and version (warns when it differs from the version
 * the API types were generated from), and this app's build.
 */
export function AboutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="About">
      <AboutContent />
    </Sheet>
  )
}

function AboutContent() {
  const version = useVersion()
  const printers = usePrinters()
  const mismatch =
    !IS_MOCK && version.data && version.data.version !== SCHEMA_BAMBUDDY_VERSION
      ? version.data.version
      : null

  return (
    <div className="space-y-5">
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
            This app was built against Bambuddy {SCHEMA_BAMBUDDY_VERSION}, but yours runs{' '}
            {`${mismatch}.`} Run <code>npm run gen:api</code> and check for changes.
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
        <AppUpdate />
      </section>
    </div>
  )
}

/** A new version waiting (the sheet being open holds back the automatic switch), or a check. */
function AppUpdate() {
  const status = useUpdateStatus()
  if (status === 'off') return null
  if (status === 'ready') {
    return (
      <div className="space-y-2 pt-2">
        <p className="text-sm">A new version is ready.</p>
        <button type="button" onClick={applyUpdate} className={`${buttonStyles.primary} w-full`}>
          Update now
        </button>
      </div>
    )
  }
  return (
    <div className="space-y-2 pt-2">
      {status === 'latest' && <p className="text-sm text-muted">This is the newest version.</p>}
      <button
        type="button"
        disabled={status === 'checking'}
        onClick={() => void checkForUpdate(true)}
        className={`${buttonStyles.secondary} w-full`}
      >
        {status === 'checking' ? 'Checking…' : 'Check for updates'}
      </button>
    </div>
  )
}
