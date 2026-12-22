import type { AmsTray, PrinterStatus } from '../../api/types'
import {
  amsUnitLabel,
  globalTrayId,
  isEmptyTray,
  isTrayInUse,
  trayColor,
  trayName,
  trayRemain,
} from '../../lib/trays'
import { Card } from '../Card'

/** Every AMS tray and the external spool, with the tray in use highlighted. */
export function AmsStrip({ status }: { status: PrinterStatus }) {
  const units = status.ams ?? []
  const external = status.vt_tray ?? []
  if (units.length === 0 && external.length === 0) return null

  return (
    <Card title="Filament">
      <div className="space-y-3">
        {units.map((unit) => (
          <div key={unit.id}>
            <p className="mb-1.5 flex justify-between text-xs text-muted">
              <span>AMS {amsUnitLabel(unit)}</span>
              {typeof unit.humidity === 'number' && <span>Humidity {unit.humidity}%</span>}
            </p>
            <ul className="grid grid-cols-4 gap-2">
              {unit.tray.map((tray) => {
                const globalId = globalTrayId(unit.id, tray.id, unit.ams_type)
                return (
                  <TrayChip
                    key={tray.id}
                    tray={tray}
                    name={trayName(unit, tray.id)}
                    inUse={isTrayInUse(status.tray_now, globalId)}
                  />
                )
              })}
            </ul>
          </div>
        ))}
        {external.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs text-muted">External spool</p>
            <ul className="grid grid-cols-4 gap-2">
              {external.map((tray) => (
                <TrayChip
                  key={tray.id}
                  tray={tray}
                  name="Ext"
                  inUse={isTrayInUse(status.tray_now, tray.id)}
                  external
                />
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  )
}

function TrayChip({
  tray,
  name,
  inUse,
  external = false,
}: {
  tray: AmsTray
  name: string
  inUse: boolean
  /** No sensor on the external spool: its `remain` means nothing. */
  external?: boolean
}) {
  const empty = isEmptyTray(tray)
  const color = empty ? null : trayColor(tray.tray_color)
  const remain = empty || external ? null : trayRemain(tray)
  const material = empty ? 'Empty' : (tray.tray_type ?? '')
  const detail = tray.tray_sub_brands || material

  return (
    <li
      title={empty ? `${name}: empty` : `${name}: ${detail}`}
      className={`flex flex-col items-center gap-1 rounded-xl border px-1 py-2 text-center ${
        inUse ? 'border-accent bg-accent/10' : 'border-line bg-surface-2'
      }`}
    >
      <span
        aria-hidden
        className={`size-6 rounded-full border ${color ? 'border-text/25' : 'border-dashed border-muted'}`}
        style={color ? { backgroundColor: color } : undefined}
      />
      <span className={`w-full truncate text-xs font-medium ${empty ? 'text-muted' : ''}`}>
        {material}
      </span>
      <span className="text-[11px] text-muted tabular-nums">
        {inUse ? 'In use' : remain !== null ? `${remain}%` : name}
      </span>
    </li>
  )
}
