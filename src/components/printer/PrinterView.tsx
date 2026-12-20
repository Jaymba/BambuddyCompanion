import { useActiveQueue, useLastArchives, usePrinterStatus } from '../../api/queries'
import type { Printer } from '../../api/types'
import { isPrinting } from '../../lib/printer'
import { Camera } from '../camera/Camera'
import { Card } from '../Card'
import { AmsStrip } from './AmsStrip'
import { HmsBanner } from './HmsBanner'
import { IdleCard } from './IdleCard'
import { JobCard } from './JobCard'
import { StatusChips } from './StatusChips'
import { Temperatures } from './Temperatures'

/** The Printer tab (PLAN §7.1), read-only. Actions arrive in Phase 2. */
export function PrinterView({ printer }: { printer: Printer }) {
  const status = usePrinterStatus(printer.id)
  const queue = useActiveQueue(printer.id)
  const archives = useLastArchives()
  const s = status.data

  const items = queue.data ?? []
  const currentJob = items.find((item) => item.status === 'printing')
  const nextJob = items
    .filter((item) => item.status === 'pending')
    .sort((a, b) => a.position - b.position)[0]
  const lastPrint = archives.data?.find((archive) => archive.printer_id === printer.id)

  const cameraUnavailable = !s
    ? status.isError
      ? "Can't load the printer's status."
      : 'Loading…'
    : !s.connected
      ? 'The printer is offline.'
      : null

  return (
    <div className="space-y-4">
      {s && <HmsBanner printerId={printer.id} errors={s.hms_errors} />}

      <Camera
        printerId={printer.id}
        rotation={printer.camera_rotation}
        unavailableReason={cameraUnavailable}
      />

      {status.isPending ? (
        <Card title="Status">
          <p className="text-muted">Loading…</p>
        </Card>
      ) : !s ? (
        <Card title="Status" tone="danger">
          <p className="text-muted">
            {status.error?.message ?? "Can't load the printer's status."}
          </p>
        </Card>
      ) : (
        <>
          {isPrinting(s) ? (
            <JobCard status={s} updatedAt={status.dataUpdatedAt} />
          ) : (
            <IdleCard
              status={s}
              lastPrint={lastPrint}
              nextJob={nextJob}
              updatedAt={status.dataUpdatedAt}
            />
          )}
          {/* While the printer is offline these are only its last readings: leave them out. */}
          {s.connected && (
            <>
              <Temperatures status={s} />
              <StatusChips status={s} currentJob={currentJob} />
              <AmsStrip status={s} />
            </>
          )}
        </>
      )}
    </div>
  )
}
