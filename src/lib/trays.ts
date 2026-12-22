import type { AmsTray, AmsUnit } from '../api/types'

// Global tray ids, ported from Bambuddy's frontend/src/utils/trayIds.ts
// (globalTrayId and unitAmsType). A global tray id is what the printer's
// `tray_now` and a print's `ams_mapping` hold. Keep in step with Bambuddy;
// Phase 3's filament mapping uses the same numbering.
//
//   AMS / AMS Lite / AMS 2 Pro   ams_id * 4 + slot
//   A2L AMS Lite                 24 + slot
//   AMS 3H (rack AMS, type 6)    28 + slot
//   AMS 3P (rack AMS, type 7)    37 + slot
//   AMS-HT (units 128-135)       ams_id
//   external spool               254 / 255 (the vt_tray entry's own id)

const AMS_TYPE = { AMS: 1, N3S: 4, AMS_LITE_MIXED: 5, ZMULTI_A: 6, ZMULTI_B: 7 } as const
const RACK_TRAY_BASE: Record<number, number> = { [AMS_TYPE.ZMULTI_A]: 28, [AMS_TYPE.ZMULTI_B]: 37 }
const AMS_LITE_MIXED_TRAY_BASE = 24
const AMS3H_UNIT_ID = 32
const AMS3P_UNIT_ID = 33

function isAmsHtId(amsId: number): boolean {
  return amsId >= 128 && amsId <= 135
}

function unitAmsType(amsId: number, explicit?: number | null): number {
  if (isAmsHtId(amsId)) return AMS_TYPE.N3S
  if (typeof explicit === 'number' && explicit > 0 && explicit <= AMS_TYPE.ZMULTI_B) return explicit
  if (amsId >= 128) return AMS_TYPE.N3S
  if (amsId === AMS3H_UNIT_ID) return AMS_TYPE.ZMULTI_A
  if (amsId === AMS3P_UNIT_ID) return AMS_TYPE.ZMULTI_B
  return AMS_TYPE.AMS
}

export function globalTrayId(amsId: number, slot: number, amsType?: number | null): number {
  const kind = unitAmsType(amsId, amsType)
  if (kind === AMS_TYPE.N3S) return amsId
  if (kind === AMS_TYPE.AMS_LITE_MIXED) return AMS_LITE_MIXED_TRAY_BASE + slot
  const rackBase = RACK_TRAY_BASE[kind]
  if (rackBase !== undefined) return rackBase + slot
  return amsId * 4 + slot
}

/** "D02727FF" → "#D02727". Null when missing or fully transparent. */
export function trayColor(raw: string | null | undefined): string | null {
  if (!raw || !/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(raw)) return null
  if (raw.length === 8 && raw.slice(6).toLowerCase() === '00') return null
  return `#${raw.slice(0, 6)}`
}

/** A, B, C… for AMS units (as on the printer's screen); HT1, HT2… for AMS-HT. */
export function amsUnitLabel(unit: Pick<AmsUnit, 'id' | 'is_ams_ht'>): string {
  if (unit.is_ams_ht || isAmsHtId(unit.id)) return `HT${unit.id - 127}`
  return unit.id < 26 ? String.fromCharCode(65 + unit.id) : String(unit.id)
}

export function isEmptyTray(tray: AmsTray): boolean {
  return tray.exists === false || !tray.tray_type
}

/** Remaining filament in percent, or null when the printer doesn't know (-1). */
export function trayRemain(tray: AmsTray): number | null {
  return tray.remain >= 0 && tray.remain <= 100 ? tray.remain : null
}

/** "A1"… as on the printer's screen; just the unit's label for a one-tray AMS-HT. */
export function trayName(unit: Pick<AmsUnit, 'id' | 'is_ams_ht' | 'tray'>, slot: number): string {
  return unit.tray.length > 1 ? `${amsUnitLabel(unit)}${slot + 1}` : amsUnitLabel(unit)
}

/** Whether the printer reports this global tray as loaded. 255 means nothing is. */
export function isTrayInUse(trayNow: number | null | undefined, globalId: number): boolean {
  return trayNow !== 255 && trayNow === globalId
}

// The AMS model, from the module name Bambuddy reads off the printer
// (backend/app/services/bambu_mqtt.py, _AMS_MODULE_PREFIXES).
const AMS_MODELS: Record<string, string> = {
  ams: 'AMS',
  ams_f1: 'AMS Lite',
  n3f: 'AMS 2 Pro',
  n3s: 'AMS HT',
  n10a: 'AMS 3H',
  n11a: 'AMS 3P',
}

/** "AMS 2 Pro", or null when the printer hasn't said. */
export function amsModelName(
  unit: Pick<AmsUnit, 'id' | 'module_type' | 'ams_type' | 'is_ams_ht'>,
): string | null {
  const byModule = unit.module_type ? AMS_MODELS[unit.module_type] : undefined
  if (byModule) return byModule
  const kind = unitAmsType(unit.id, unit.ams_type)
  if (kind === AMS_TYPE.ZMULTI_A) return 'AMS 3H'
  if (kind === AMS_TYPE.ZMULTI_B) return 'AMS 3P'
  if (kind === AMS_TYPE.N3S || unit.is_ams_ht) return 'AMS HT'
  return null
}
