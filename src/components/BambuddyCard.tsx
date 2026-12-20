import { usePrinters, useVersion } from '../api/queries'
import { SCHEMA_BAMBUDDY_VERSION } from '../api/schema-version'
import { IS_MOCK } from '../config'
import { printerName } from '../lib/format'
import { Card } from './Card'

/** Phase 0 check: can we reach Bambuddy, and which printers does it have? */
export function BambuddyCard() {
  const version = useVersion()
  const printers = usePrinters()

  const mismatch =
    !IS_MOCK && version.data && version.data.version !== SCHEMA_BAMBUDDY_VERSION
      ? version.data.version
      : null

  return (
    <Card title="Bambuddy">
      {version.isPending ? (
        <p className="text-muted">Connecting…</p>
      ) : version.data ? (
        <div className="space-y-2">
          <p className="flex items-center gap-2 text-lg font-semibold">
            <span aria-hidden className="text-ok">
              ✓
            </span>
            Connected to Bambuddy {version.data.version}
          </p>
          {printers.data && (
            <p className="text-muted">
              {printers.data.length === 0
                ? 'No printers set up in Bambuddy yet.'
                : `Printers: ${printers.data.map(printerName).join(', ')}`}
            </p>
          )}
          {mismatch && (
            <p className="text-sm text-warn">
              The app was built against Bambuddy {SCHEMA_BAMBUDDY_VERSION}, but this one runs{' '}
              {mismatch}. Run <code>npm run gen:api</code> and check for changes.
            </p>
          )}
        </div>
      ) : (
        <p className="text-danger">{version.error?.message ?? "Can't reach Bambuddy."}</p>
      )}
    </Card>
  )
}
