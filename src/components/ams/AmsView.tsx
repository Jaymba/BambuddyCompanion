import { useEffect, useRef, useState } from 'react'
import { useDryingActions } from '../../api/actions'
import {
  useAmsLabels,
  useAmsSettings,
  useInventoryRemain,
  usePrinterStatus,
} from '../../api/queries'
import type {
  AmsThresholds,
  AmsUnit,
  InventoryRemain,
  Printer,
  PrinterStatus,
} from '../../api/types'
import {
  amsActivity,
  asNumber,
  boundSpool,
  dryingState,
  type Level,
  readingLevel,
} from '../../lib/ams'
import {
  DEFAULT_DRYING_PRESETS,
  type DryingPreset,
  dryingBlockedReason,
  dryingSupport,
  unitCanDry,
} from '../../lib/drying'
import { formatDuration } from '../../lib/format'
import { amsModelName, amsUnitLabel, globalTrayId, isTrayInUse, trayName } from '../../lib/trays'
import { Card } from '../Card'
import { buttonStyles } from '../ui/buttons'
import { ConfirmSheet } from '../ui/ConfirmSheet'
import { DryingSheet } from './DryingSheet'
import { TrayRow } from './TrayRow'

/** How long to wait for the AMS to report a cycle it was told to start. */
const DRYING_START_WAIT_MS = 90_000

/** Bambuddy's defaults, until its settings load. */
const DEFAULT_THRESHOLDS: AmsThresholds = {
  humidityGood: 40,
  humidityFair: 60,
  tempGood: 28,
  tempFair: 35,
}

/**
 * The AMS tab: each AMS unit's humidity, temperature and drying, and every
 * slot's filament with how much is left. Drying can be started and stopped
 * here; the rest is to look at. Live through the same printer status as the
 * Printer tab; grams and colour names come from Bambuddy's spool inventory
 * (or Spoolman) when a spool is bound to the slot.
 */
export function AmsView({ printer }: { printer: Printer }) {
  const status = usePrinterStatus(printer.id)
  const labels = useAmsLabels(printer.id)
  const inventory = useInventoryRemain(printer.id)
  const settings = useAmsSettings().data
  const thresholds = settings?.thresholds ?? DEFAULT_THRESHOLDS
  const presets = settings?.dryingPresets ?? DEFAULT_DRYING_PRESETS
  const s = status.data

  if (status.isPending) {
    return (
      <Card title="AMS">
        <p className="text-muted">Loading…</p>
      </Card>
    )
  }
  if (!s) {
    return (
      <Card title="AMS" tone="danger">
        <p className="text-muted">{status.error?.message ?? "Can't load the printer's status."}</p>
      </Card>
    )
  }
  if (!s.connected) {
    return (
      <Card title="AMS" tone="warn">
        <p className="text-muted">
          The printer is offline, so Bambuddy can’t read the AMS. It shows here once the printer is
          back.
        </p>
      </Card>
    )
  }

  const units = s.ams ?? []
  const external = s.vt_tray ?? []
  if (units.length === 0 && external.length === 0) {
    return (
      <Card title="AMS">
        <p className="text-muted">This printer doesn’t report an AMS or an external spool.</p>
      </Card>
    )
  }
  const activity = amsActivity(s)

  return (
    <div className="space-y-4">
      {activity && (
        <p
          role="status"
          className="rounded-xl border border-accent/40 bg-accent/10 px-3 py-2 text-sm font-medium"
        >
          {activity}…
        </p>
      )}

      {units.map((unit) => (
        <UnitCard
          key={unit.id}
          printerId={printer.id}
          unit={unit}
          label={labels.data?.[String(unit.id)] ?? null}
          status={s}
          inventory={inventory.data}
          thresholds={thresholds}
          presets={presets}
        />
      ))}

      {external.length > 0 && (
        <Card title="External spool">
          <ul className="-my-3 divide-y divide-line">
            {external.map((tray, index) => (
              <TrayRow
                key={tray.id}
                name={external.length > 1 ? `Ext ${index + 1}` : 'Ext'}
                tray={tray}
                inUse={isTrayInUse(s.tray_now, tray.id)}
                spool={boundSpool(inventory.data, tray.id)}
                external
              />
            ))}
          </ul>
        </Card>
      )}

      {typeof s.ams_filament_backup === 'boolean' && (
        <p className="px-1 text-sm text-muted">
          {s.ams_filament_backup
            ? 'Filament backup is on: if a spool runs out mid-print, the AMS carries on with a matching one.'
            : 'Filament backup is off: if a spool runs out mid-print, the printer pauses.'}
        </p>
      )}
    </div>
  )
}

function UnitCard({
  printerId,
  unit,
  label,
  status,
  inventory,
  thresholds,
  presets,
}: {
  printerId: number
  unit: AmsUnit
  label: string | null
  status: PrinterStatus
  inventory: InventoryRemain | undefined
  thresholds: AmsThresholds
  presets: Record<string, DryingPreset>
}) {
  const name = `AMS ${amsUnitLabel(unit)}`
  const model = amsModelName(unit)
  const humidity = asNumber(unit.humidity)
  const temp = asNumber(unit.temp)
  const dryerHumidity = asNumber(unit.dryer_humidity)
  const dryerTemp = asNumber(unit.dryer_temp)

  return (
    <Card
      title={label ? `${name} · ${label}` : name}
      aside={model && <span className="text-sm text-muted">{model}</span>}
    >
      <div className="space-y-3">
        <dl className="grid grid-cols-2 gap-2">
          {humidity !== null && (
            <Reading
              label="Humidity"
              value={`${humidity}%`}
              level={readingLevel(humidity, thresholds.humidityGood, thresholds.humidityFair)}
              words={HUMIDITY_WORDS}
            />
          )}
          {temp !== null && (
            <Reading
              label="Temperature"
              value={`${Math.round(temp * 10) / 10} °C`}
              level={readingLevel(temp, thresholds.tempGood, thresholds.tempFair)}
              words={TEMP_WORDS}
            />
          )}
          {dryerHumidity !== null && (
            <Reading
              label="Dryer humidity"
              value={`${dryerHumidity}%`}
              level={readingLevel(dryerHumidity, thresholds.humidityGood, thresholds.humidityFair)}
              words={HUMIDITY_WORDS}
            />
          )}
          {dryerTemp !== null && (
            <Reading label="Dryer temperature" value={`${Math.round(dryerTemp)} °C`} />
          )}
        </dl>

        <DryingControls
          printerId={printerId}
          unit={unit}
          unitName={name}
          status={status}
          presets={presets}
        />

        <ul className="-mb-3 divide-y divide-line">
          {unit.tray.map((tray) => {
            const globalId = globalTrayId(unit.id, tray.id, unit.ams_type)
            return (
              <TrayRow
                key={tray.id}
                name={trayName(unit, tray.id)}
                tray={tray}
                inUse={isTrayInUse(status.tray_now, globalId)}
                spool={boundSpool(inventory, globalId)}
              />
            )
          })}
        </ul>
      </div>
    </Card>
  )
}

/**
 * The unit's drying: the cycle under way with Stop, or Dry… to start one
 * (PLAN §7.5). After a start, waits for the AMS to report the cycle and says
 * so if it never does: the printer can accept the command and still not dry.
 */
function DryingControls({
  printerId,
  unit,
  unitName,
  status,
  presets,
}: {
  printerId: number
  unit: AmsUnit
  unitName: string
  status: PrinterStatus
  presets: Record<string, DryingPreset>
}) {
  const { stop } = useDryingActions(printerId)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [confirmStop, setConfirmStop] = useState(false)
  const [startWatch, setStartWatch] = useState<'waiting' | 'failed' | null>(null)
  const drying = dryingState(unit)
  const dryingRef = useRef(drying !== null)

  useEffect(() => {
    dryingRef.current = drying !== null
  })
  useEffect(() => {
    if (startWatch !== 'waiting') return
    const timer = window.setTimeout(
      () => setStartWatch(dryingRef.current ? null : 'failed'),
      DRYING_START_WAIT_MS,
    )
    return () => window.clearTimeout(timer)
  }, [startWatch])

  const support = dryingSupport(status)
  const remote = support === 'remote' && unitCanDry(unit)

  // A cycle shows whatever started it; only Stop needs remote drying.
  if (drying) {
    return (
      <div
        className={`flex items-center gap-3 rounded-xl border px-3 py-2 text-sm ${
          drying.running ? 'border-warn/40 bg-warn/10' : 'border-line bg-surface-2'
        }`}
      >
        <p className="min-w-0 flex-1">
          <span className="font-medium">
            {drying.running ? 'Drying' : 'Drying set but not running'}
          </span>
          {drying.filament &&
            ` · ${drying.filament}${drying.targetTemp !== null ? ` at ${drying.targetTemp} °C` : ''}`}
          {` · ${formatDuration(drying.minutesLeft)} ${drying.running ? 'left' : 'on the timer'}`}
        </p>
        {remote && (
          <button
            type="button"
            disabled={stop.isPending}
            onClick={() => setConfirmStop(true)}
            className="min-h-11 shrink-0 rounded-xl border border-line bg-surface px-3 font-medium active:opacity-80 disabled:opacity-50"
          >
            Stop
          </button>
        )}
        <ConfirmSheet
          open={confirmStop}
          title={`Stop drying ${unitName}?`}
          confirmLabel="Stop drying"
          tone="danger"
          onConfirm={() => {
            setStartWatch(null)
            stop.mutate(unit.id)
          }}
          onClose={() => setConfirmStop(false)}
        >
          <p>It stops heating and cools down. You can start it again any time.</p>
        </ConfirmSheet>
      </div>
    )
  }

  if (!unitCanDry(unit) || support === 'none') return null
  if (!remote) {
    return (
      <p className="text-sm text-muted">
        This printer only dries from its own screen, so start drying there.
      </p>
    )
  }

  const blocked = dryingBlockedReason(unit)
  return (
    <div className="space-y-2">
      {startWatch === 'waiting' && (
        <p role="status" className="text-sm text-muted">
          Drying command sent. Waiting for the AMS to start…
        </p>
      )}
      {startWatch === 'failed' && (
        <p role="alert" className="text-sm text-warn">
          The printer took the command, but the AMS hasn’t started drying. Check the printer’s
          screen.
        </p>
      )}
      {blocked && <p className="text-sm text-muted">Can’t dry right now. {blocked}</p>}
      <button
        type="button"
        disabled={blocked !== null || startWatch === 'waiting'}
        onClick={() => setSheetOpen(true)}
        className={`${buttonStyles.secondary} w-full`}
      >
        Dry…
      </button>
      <DryingSheet
        printerId={printerId}
        unit={unit}
        title={`Dry ${unitName}`}
        presets={presets}
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onStarted={() => setStartWatch('waiting')}
      />
    </div>
  )
}

const LEVEL_TONES: Record<Level, string> = {
  ok: 'text-ok',
  warn: 'text-warn',
  danger: 'text-danger',
}
const HUMIDITY_WORDS: Record<Level, string> = { ok: 'Dry', warn: 'Fair', danger: 'Too humid' }
const TEMP_WORDS: Record<Level, string> = { ok: 'Good', warn: 'Warm', danger: 'Hot' }

/** A reading, coloured and worded against Bambuddy's thresholds when it has them. */
function Reading({
  label,
  value,
  level,
  words,
}: {
  label: string
  value: string
  level?: Level
  words?: Record<Level, string>
}) {
  return (
    <div className="rounded-xl bg-surface-2 px-3 py-2">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="flex items-baseline gap-2">
        <span className="text-lg font-semibold tabular-nums">{value}</span>
        {level && words && (
          <span className={`text-sm font-medium ${LEVEL_TONES[level]}`}>{words[level]}</span>
        )}
      </dd>
    </div>
  )
}
