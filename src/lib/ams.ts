import type { AmsUnit, InventoryRemain, PrinterStatus } from '../api/types'

export type Level = 'ok' | 'warn' | 'danger'

/**
 * A reading as a number. Bambuddy's WebSocket updates send some AMS fields as
 * strings ("55", "0": the tray temperatures, as MQTT has them) where REST
 * sends numbers, so a plain truthiness check would take "0" for a value.
 */
export function asNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

/** Good, fair or poor against Bambuddy's thresholds: at or below `good` is good. */
export function readingLevel(value: number, good: number, fair: number): Level {
  if (value <= good) return 'ok'
  if (value <= fair) return 'warn'
  return 'danger'
}

/**
 * What the AMS is busy with, from `ams_status_main` (0 idle, 1 filament
 * change, 2 RFID, 3 assist, 4 calibration; Bambuddy's api/client.ts). Null
 * when there's nothing worth saying.
 */
export function amsActivity(status: Pick<PrinterStatus, 'ams_status_main'>): string | null {
  switch (status.ams_status_main) {
    case 1:
      return 'Changing filament'
    case 2:
      return 'Reading a spool’s RFID tag'
    case 4:
      return 'Calibrating'
    default:
      return null
  }
}

export interface DryingState {
  /** False when the countdown is set but not ticking: paused, or never started. */
  running: boolean
  minutesLeft: number
  filament: string | null
  targetTemp: number | null
}

/** A unit's drying cycle, or null when it isn't drying (`dry_time` is minutes left). */
export function dryingState(unit: AmsUnit): DryingState | null {
  const minutesLeft = asNumber(unit.dry_time) ?? 0
  if (minutesLeft <= 0) return null
  return {
    running: !unit.dry_countdown_stalled,
    minutesLeft,
    filament: unit.dry_filament ?? null,
    targetTemp: asNumber(unit.dry_target_temp),
  }
}

export interface BoundSpool {
  grams: number
  colorName: string | null
  brand: string | null
}

/**
 * The inventory spool (Bambuddy's own or Spoolman) in a slot, by global tray
 * id. Only for slots Bambuddy counts as loaded and bound, so a stale binding
 * to a spool that's since come out isn't shown.
 */
export function boundSpool(
  inventory: InventoryRemain | undefined,
  globalId: number,
): BoundSpool | null {
  const grams = inventory?.inventory_remain_g?.[String(globalId)]
  if (typeof grams !== 'number') return null
  const material = inventory?.slot_materials?.find((m) => m.global_tray_id === globalId)
  return {
    grams,
    colorName: material?.spool?.color_name || null,
    brand: material?.spool?.brand || null,
  }
}

/** "920 g", "1.2 kg". */
export function formatGrams(grams: number): string {
  return grams >= 1000 ? `${(grams / 1000).toFixed(1)} kg` : `${Math.round(grams)} g`
}
