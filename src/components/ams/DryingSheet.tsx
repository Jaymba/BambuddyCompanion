import { type ReactNode, useState } from 'react'
import { useDryingActions } from '../../api/actions'
import { useDryingPlan } from '../../api/queries'
import type { AmsUnit, DryingPlan, DryingPlanTray } from '../../api/types'
import {
  canRotateSpools,
  clamp,
  DRYING_MAX_HOURS,
  DRYING_MIN_HOURS,
  DRYING_MIN_TEMP,
  type DryingPreset,
  dryingMaxTemp,
  presetKey,
  presetSettings,
} from '../../lib/drying'
import { isEmptyTray, trayName } from '../../lib/trays'
import { buttonStyles } from '../ui/buttons'
import { Sheet } from '../ui/Sheet'
import { Toggle } from '../ui/Toggle'

/**
 * Starting a drying cycle on one AMS (PLAN §7.5). Opens on Bambuddy's own
 * suggestion for the spools loaded, the plan its auto-drying uses, and says
 * why; a material sets Bambuddy's table values, and both can be adjusted.
 */
export function DryingSheet({
  printerId,
  unit,
  title,
  presets,
  open,
  onClose,
  onStarted,
}: {
  printerId: number
  unit: AmsUnit
  title: string
  presets: Record<string, DryingPreset>
  open: boolean
  onClose: () => void
  onStarted: () => void
}) {
  const plan = useDryingPlan(printerId, open ? unit.id : null)

  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {plan.isPending ? (
        <p className="pb-4 text-muted">Getting Bambuddy’s suggestion…</p>
      ) : (
        <DryingForm
          printerId={printerId}
          unit={unit}
          plan={plan.data ?? null}
          presets={presets}
          onStarted={() => {
            onStarted()
            onClose()
          }}
        />
      )}
    </Sheet>
  )
}

function DryingForm({
  printerId,
  unit,
  plan,
  presets,
  onStarted,
}: {
  printerId: number
  unit: AmsUnit
  /** Null when Bambuddy couldn't make one: its table's defaults are used instead. */
  plan: DryingPlan | null
  presets: Record<string, DryingPreset>
  onStarted: () => void
}) {
  const { start } = useDryingActions(printerId)
  const maxTemp = dryingMaxTemp(unit)
  const [initial] = useState(() => initialChoice(unit, plan, presets, maxTemp))
  const [material, setMaterial] = useState(initial.material)
  const [temp, setTemp] = useState(initial.temp)
  const [hours, setHours] = useState(initial.hours)
  const [rotate, setRotate] = useState(false)

  const name = (slot: number) => trayName(unit, slot)
  const trays = (plan?.trays ?? []).filter((tray) => tray.material && !tray.opted_out)
  const tooHot = trays.filter(
    (tray) => tray.temp !== null && tray.temp !== undefined && temp > tray.temp,
  )
  const pullOut =
    plan &&
    plan.pull_out_slots.length > 0 &&
    plan.inlet_safe_temp != null &&
    plan.temp != null &&
    plan.temp > plan.inlet_safe_temp
      ? { slots: plan.pull_out_slots, hot: plan.temp, safe: plan.inlet_safe_temp }
      : null

  const chooseMaterial = (key: string) => {
    const settings = presetSettings(presets[key], unit)
    setMaterial(key)
    setTemp(clamp(settings.temp, DRYING_MIN_TEMP, maxTemp))
    setHours(clamp(settings.hours, DRYING_MIN_HOURS, DRYING_MAX_HOURS))
  }

  return (
    <div className="space-y-4 pb-4">
      <div className="space-y-2 rounded-xl bg-surface-2 px-3 py-2 text-sm">
        {plan && plan.temp != null ? (
          <>
            <p>
              <span className="font-medium">
                Bambuddy suggests {initial.temp} °C for {initial.hours} h
              </span>{' '}
              for the spools in it.
            </p>
            {/* Against Bambu's setting: the box below explains a lower, inlet-safe one. */}
            <PlanReasons trays={trays} name={name} suggested={plan.temp} />
            {plan.printing && (
              <p className="text-muted">
                It’s printing, so the temperature is kept below what the filament being printed can
                take.
              </p>
            )}
          </>
        ) : (
          <p className="text-muted">
            {plan
              ? 'None of the spools has drying settings'
              : 'Bambuddy couldn’t suggest settings right now'}
            , so these are its defaults for {initial.material}.
          </p>
        )}
        {trays
          .filter((tray) => tray.fully_dryable === false)
          .map((tray) => (
            <p key={tray.slot} className="text-muted">
              Bambu says this AMS can’t fully dry {tray.name || tray.material} ({name(tray.slot)}).
            </p>
          ))}
      </div>

      {pullOut && (
        <div className="space-y-2 rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm">
          <p>
            Bambu’s setting for these spools is {pullOut.hot} °C, but the filament in{' '}
            {joinNames(pullOut.slots.map(name))} would soften in the AMS inlet at that heat. Unload
            it first to dry at {pullOut.hot} °C, or dry at {pullOut.safe} °C with it loaded.
          </p>
          <div className="flex flex-wrap gap-2">
            <Chip selected={temp === pullOut.safe} onClick={() => setTemp(pullOut.safe)}>
              {pullOut.safe} °C, kept loaded
            </Chip>
            <Chip selected={temp === pullOut.hot} onClick={() => setTemp(pullOut.hot)}>
              {pullOut.hot} °C, after unloading
            </Chip>
          </div>
        </div>
      )}

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm text-muted">Material</legend>
        <div role="radiogroup" aria-label="Material" className="flex flex-wrap gap-2">
          {Object.keys(presets).map((key) => (
            <Chip
              key={key}
              role="radio"
              selected={material === key}
              onClick={() => chooseMaterial(key)}
            >
              {key}
            </Chip>
          ))}
        </div>
      </fieldset>

      <Stepper
        label="Temperature"
        value={temp}
        unit="°C"
        min={DRYING_MIN_TEMP}
        max={maxTemp}
        step={5}
        onChange={setTemp}
      />
      {tooHot.length > 0 && (
        <p role="alert" className="-mt-2 text-sm text-warn">
          Hotter than {describeTrays(tooHot, name)} should be dried at (
          {Math.min(...tooHot.map((tray) => tray.temp as number))} °C).
        </p>
      )}
      <Stepper
        label="Time"
        value={hours}
        unit="h"
        min={DRYING_MIN_HOURS}
        max={DRYING_MAX_HOURS}
        step={1}
        onChange={setHours}
      />

      {canRotateSpools(unit) && (
        <Toggle
          label="Turn the spools"
          hint="Turns them now and then, so they dry evenly."
          checked={rotate}
          onChange={setRotate}
        />
      )}

      <button
        type="button"
        disabled={start.isPending}
        onClick={() =>
          start.mutate(
            {
              amsId: unit.id,
              temp,
              hours,
              filament: material,
              rotateTray: rotate && canRotateSpools(unit),
            },
            { onSuccess: onStarted },
          )
        }
        className={`${buttonStyles.primary} w-full`}
      >
        {start.isPending ? 'Sending…' : `Dry at ${temp} °C for ${hours} h`}
      </button>
    </div>
  )
}

/** The settings the sheet opens with: Bambuddy's plan, else its table row for the first spool. */
function initialChoice(
  unit: AmsUnit,
  plan: DryingPlan | null,
  presets: Record<string, DryingPreset>,
  maxTemp: number,
) {
  const firstLoaded = unit.tray.find((tray) => !isEmptyTray(tray))?.tray_type
  const material = presetKey(plan?.filament ?? firstLoaded, presets)
  const fallback = presetSettings(presets[material], unit)
  // Bambuddy's auto-drying starts at the temperature that's safe with every spool loaded.
  const temp = plan?.inlet_safe_temp ?? plan?.temp ?? fallback.temp
  const hours = plan?.hours ?? fallback.hours
  return {
    material,
    temp: clamp(temp, DRYING_MIN_TEMP, maxTemp),
    hours: clamp(hours, DRYING_MIN_HOURS, DRYING_MAX_HOURS),
  }
}

/** Which spools set the temperature, and which would like it hotter. */
function PlanReasons({
  trays,
  name,
  suggested,
}: {
  trays: DryingPlanTray[]
  name: (slot: number) => string
  suggested: number
}) {
  const hotter = new Map<number, DryingPlanTray[]>()
  for (const tray of trays) {
    if (tray.temp != null && tray.temp > suggested) {
      hotter.set(tray.temp, [...(hotter.get(tray.temp) ?? []), tray])
    }
  }
  if (hotter.size === 0) return null
  const limiting = trays.filter((tray) => tray.limiting)
  const parts = [
    ...(limiting.length > 0
      ? [
          `${describeTrays(limiting, name)} ${
            new Set(limiting.map((tray) => tray.material)).size > 1 ? 'keep' : 'keeps'
          } it at ${suggested} °C`,
        ]
      : []),
    ...[...hotter].map(
      ([temp, group]) => `${describeTrays(group, name)} would dry best at ${temp} °C`,
    ),
  ]
  return <p className="text-muted">{capitalise(parts.join('; '))}.</p>
}

/** "the PLA in A1 and A3", "the PETG in A2". */
function describeTrays(trays: DryingPlanTray[], name: (slot: number) => string): string {
  const byMaterial = new Map<string, number[]>()
  for (const tray of trays) {
    // "TPU-AMS" is Bambu's type code for TPU for AMS.
    const material = (tray.material ?? 'filament').replace(/-AMS$/, ' for AMS')
    byMaterial.set(material, [...(byMaterial.get(material) ?? []), tray.slot])
  }
  return joinNames(
    [...byMaterial].map(([material, slots]) => `the ${material} in ${joinNames(slots.map(name))}`),
  )
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

function Chip({
  selected,
  onClick,
  role,
  children,
}: {
  selected: boolean
  onClick: () => void
  role?: 'radio'
  children: ReactNode
}) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={role ? selected : undefined}
      aria-pressed={role ? undefined : selected}
      onClick={onClick}
      className={`min-h-11 rounded-xl border px-3 text-sm font-medium ${
        selected ? 'border-accent bg-accent/15 text-text' : 'border-line bg-surface text-muted'
      }`}
    >
      {children}
    </button>
  )
}

/** A number with − and + buttons, kept within its range. */
function Stepper({
  label,
  value,
  unit,
  min,
  max,
  step,
  onChange,
}: {
  label: string
  value: number
  unit: string
  min: number
  max: number
  step: number
  onChange: (value: number) => void
}) {
  const change = (by: number) => onChange(clamp(value + by, min, max))
  const button =
    'flex size-12 items-center justify-center rounded-xl border border-line bg-surface-2 text-xl font-semibold active:opacity-80 disabled:opacity-40'
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <p className="font-medium">{label}</p>
        <p className="text-sm text-muted">
          {min}–{max} {unit}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`Less ${label.toLowerCase()}`}
          disabled={value <= min}
          onClick={() => change(-step)}
          className={button}
        >
          −
        </button>
        <output
          aria-label={label}
          aria-live="polite"
          className="w-20 text-center text-lg font-semibold tabular-nums"
        >
          {value} {unit}
        </output>
        <button
          type="button"
          aria-label={`More ${label.toLowerCase()}`}
          disabled={value >= max}
          onClick={() => change(step)}
          className={button}
        >
          +
        </button>
      </div>
    </div>
  )
}
