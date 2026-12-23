import { libraryThumbnailUrl, plateThumbnailUrl } from '../../api/media'
import type { PlateInfo, Printer } from '../../api/types'
import type { FarmLoopWarning } from '../../lib/farmLoop'
import type { Clearance } from '../../lib/farmLoopClearance'
import { formatSeconds, libraryFileName, printerName } from '../../lib/format'
import { FarmLoopClearanceNote } from '../FarmLoopClearanceNote'
import { Badge } from '../queue/QueueCard'
import { PlateCheck } from '../printer/PlateCheck'
import { PrintSizeCheck } from '../PrintSizeCheck'
import { Thumb } from '../Thumb'
import type { Draft } from './draft'
import type { useFilamentPlan } from './useFilamentPlan'

const START_TEXT = {
  free: 'When the printer is free',
  top: 'Top of the queue',
  hold: 'Held until you start it in the queue',
}

/** Step 5: everything at a glance before queueing. */
export function ReviewStep({
  draft,
  plate,
  isMultiPlate,
  printer,
  plan,
  warnings,
  clearance,
  onRetryClearance,
  bedWidth,
}: {
  draft: Draft
  plate: PlateInfo | undefined
  isMultiPlate: boolean
  printer: Printer | undefined
  plan: ReturnType<typeof useFilamentPlan>
  warnings: FarmLoopWarning[]
  /** Whether the parts clear the push-off; a failed check queues the job with FarmLoop off. */
  clearance: Clearance
  onRetryClearance: () => void
  /** Build width in mm, for the plate-clip check. */
  bedWidth: number | null
}) {
  const file = draft.file
  if (!file) return null
  const seconds = plate?.print_time_seconds ?? file.print_time_seconds ?? null
  const farmLoopBlocked = draft.farmLoop && clearance.state === 'blocked'

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3">
        <Thumb
          src={
            isMultiPlate && plate?.has_thumbnail
              ? plateThumbnailUrl(file.id, plate.index)
              : libraryThumbnailUrl(file.id)
          }
          className="size-20"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold">{libraryFileName(file)}</p>
          {isMultiPlate && plate && (
            <p className="truncate text-sm text-muted">{plate.name || `Plate ${plate.index}`}</p>
          )}
          <p className="text-sm text-muted">
            {[
              seconds ? `${formatSeconds(seconds)}${draft.quantity > 1 ? ' each' : ''}` : null,
              draft.quantity > 1 ? `${draft.quantity} copies` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      </div>

      <PrintSizeCheck fileId={file.id} plateIndex={plate?.index ?? null} bedWidth={bedWidth} />

      {farmLoopBlocked && (
        <FarmLoopClearanceNote clearance={clearance} onRetry={onRetryClearance} />
      )}

      <dl className="divide-y divide-line rounded-2xl border border-line bg-surface px-4">
        <Row label="Printer">{printer ? printerName(printer) : '–'}</Row>
        <Row label="Start">{START_TEXT[draft.start]}</Row>
        <Row label="FarmLoop">
          {!draft.farmLoop ? (
            <span className="text-muted">Off: waits for “Plate is clear”</span>
          ) : clearance.state === 'checking' ? (
            <span className="text-muted">Checking the parts clear the push-off…</span>
          ) : clearance.state === 'blocked' ? (
            <span className="flex flex-wrap items-center gap-2">
              <Badge tone="warn">Off for this job</Badge>
              <span className="text-muted">waits for “Plate is clear”</span>
            </span>
          ) : (
            <Badge tone="ok">On</Badge>
          )}
        </Row>
        <Row label="Filament">
          {plan.matches.length === 0 ? (
            <span className="text-muted">Picked by Bambuddy at the start</span>
          ) : (
            <ul className="space-y-1">
              {plan.matches.map((m) => (
                <li key={m.slot_id} className="flex items-center gap-2">
                  <span
                    aria-hidden
                    className="size-4 rounded-full border border-text/25"
                    style={{ backgroundColor: m.loaded?.color ?? 'transparent' }}
                  />
                  <span>
                    {m.loaded ? `${m.loaded.label} · ${m.loaded.type}` : `${m.type}: no tray`}
                  </span>
                  {m.status !== 'match' && (
                    <Badge tone={m.status === 'mismatch' ? 'danger' : 'warn'}>
                      {m.status === 'mismatch' ? 'Wrong material' : 'Different colour'}
                    </Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Row>
        {(draft.bedLevelling !== 'auto' ||
          draft.flowCali !== 'auto' ||
          draft.timelapse ||
          draft.requirePreviousSuccess !== draft.farmLoop) && (
          <Row label="Advanced">
            {[
              draft.bedLevelling !== 'auto' ? `Bed levelling ${draft.bedLevelling}` : null,
              draft.flowCali !== 'auto' ? `Flow calibration ${draft.flowCali}` : null,
              draft.timelapse ? 'Timelapse' : null,
              draft.requirePreviousSuccess
                ? 'Only after a successful print'
                : 'Runs even if the print before fails',
            ]
              .filter(Boolean)
              .join(' · ')}
          </Row>
        )}
      </dl>

      {draft.farmLoop && !farmLoopBlocked && printer && (
        <section className="space-y-2 rounded-2xl border border-line bg-surface p-4">
          <p className="text-sm text-muted">
            If the printer is free, the first copy starts straight away, so the plate should be
            empty now.
          </p>
          <PlateCheck printerId={printer.id} plateType={plate?.bed_type} />
        </section>
      )}

      {(warnings.length > 0 || plan.hasMissing || plan.hasWrongType) && (
        <ul className="space-y-2">
          {plan.hasMissing && (
            <li className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm">
              A filament this print needs isn't loaded. Bambuddy will hold the job until it is.
            </li>
          )}
          {plan.hasWrongType && !plan.hasMissing && (
            <li className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm">
              A slot is set to a different material than the file was sliced for.
            </li>
          )}
          {warnings.map((w) => (
            <li
              key={w.key}
              className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm"
            >
              {w.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-4 py-3">
      <dt className="w-20 shrink-0 text-sm text-muted">{label}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  )
}
