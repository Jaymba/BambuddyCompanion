import type { AmsTray } from '../../api/types'
import { asNumber, type BoundSpool, formatGrams } from '../../lib/ams'
import { isEmptyTray, trayColor, trayRemain } from '../../lib/trays'

const BAR_TONES = { danger: 'bg-danger', warn: 'bg-warn', ok: 'bg-accent' } as const

/**
 * One AMS slot or external spool: what's in it, how much is left, and the
 * filament's nozzle and drying temperatures as the printer has them.
 */
export function TrayRow({
  name,
  tray,
  inUse,
  spool,
  external = false,
}: {
  /** "A1", "HT1", "Ext". */
  name: string
  tray: AmsTray
  inUse: boolean
  /** The inventory spool bound to this slot, for grams left and its colour name. */
  spool: BoundSpool | null
  /** The external spool has no sensor, so its `remain` means nothing. */
  external?: boolean
}) {
  const empty = isEmptyTray(tray)
  const color = empty ? null : trayColor(tray.tray_color)
  const percent = empty || external ? null : trayRemain(tray)
  const material = empty ? 'Empty' : tray.tray_sub_brands || tray.tray_type || 'Unknown'
  const identity = empty ? [] : [spool?.colorName, spool?.brand].filter(Boolean)

  const details: string[] = []
  if (!empty) {
    const nozzleMin = asNumber(tray.nozzle_temp_min)
    const nozzleMax = asNumber(tray.nozzle_temp_max)
    const dryTemp = asNumber(tray.drying_temp)
    const dryHours = asNumber(tray.drying_time)
    if (nozzleMin && nozzleMax) details.push(`Nozzle ${nozzleMin}–${nozzleMax} °C`)
    if (dryTemp && dryHours) details.push(`dry at ${dryTemp} °C for ${dryHours} h`)
  }
  const detailText = details.join(', ')
  const unknownAmount =
    !empty && percent === null && !spool
      ? external
        ? 'The external spool isn’t measured.'
        : 'No RFID tag, so the AMS can’t tell how much is left.'
      : null
  const barTone = percent === null ? null : percent <= 10 ? 'danger' : percent <= 25 ? 'warn' : 'ok'

  return (
    <li className="flex gap-3 py-3" aria-label={`${name}: ${material}${inUse ? ', in use' : ''}`}>
      <span
        aria-hidden
        className={`mt-0.5 size-10 shrink-0 rounded-full border-2 ${
          color ? 'border-text/25' : 'border-dashed border-muted'
        } ${inUse ? 'ring-2 ring-accent ring-offset-2 ring-offset-surface' : ''}`}
        style={color ? { backgroundColor: color } : undefined}
      />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-2">
              <span className="text-sm text-muted tabular-nums">{name}</span>
              <span className={`truncate font-medium ${empty ? 'text-muted' : ''}`}>
                {material}
              </span>
              {inUse && (
                <span className="shrink-0 rounded-full bg-accent/15 px-2 py-0.5 text-xs font-medium text-accent">
                  In use
                </span>
              )}
            </p>
            {identity.length > 0 && (
              <p className="truncate text-sm text-muted">{identity.join(' · ')}</p>
            )}
          </div>
          {(percent !== null || spool) && (
            <div className="shrink-0 text-right tabular-nums">
              <p className="font-semibold">
                {percent !== null ? `${percent}%` : formatGrams(spool!.grams)}
              </p>
              {percent !== null && spool && (
                <p className="text-xs text-muted">{formatGrams(spool.grams)}</p>
              )}
            </div>
          )}
        </div>
        {barTone && (
          <div
            className="h-1.5 overflow-hidden rounded-full bg-surface-2"
            role="meter"
            aria-label={`${name} remaining`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent ?? 0}
          >
            <div
              className={`h-full rounded-full ${BAR_TONES[barTone]}`}
              style={{ width: `${percent}%` }}
            />
          </div>
        )}
        {detailText && (
          <p className="text-xs text-muted">
            {detailText.charAt(0).toUpperCase() + detailText.slice(1)}
          </p>
        )}
        {unknownAmount && <p className="text-xs text-muted">{unknownAmount}</p>}
      </div>
    </li>
  )
}
