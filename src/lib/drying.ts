// AMS drying: which units can dry, the temperature range, the material table
// and why an AMS refuses. Ported from Bambuddy's services/drying_plan.py,
// services/drying_preflight.py and pages/PrintersPage.tsx.
import type { AmsUnit, PrinterStatus } from '../api/types'
import { asNumber } from './ams'

export const DRYING_MIN_TEMP = 45
export const DRYING_MIN_HOURS = 1
export const DRYING_MAX_HOURS = 24

/** module_type of the AMS models with a dryer: AMS 2 Pro, AMS HT, AMS 3H, AMS 3P. */
const DRYERS = new Set(['n3f', 'n3s', 'n10a', 'n11a'])

/** The material table has an AMS 2 Pro column and an AMS HT column; the rack AMS borrow one. */
const COLUMN: Record<string, 'n3f' | 'n3s'> = { n3f: 'n3f', n3s: 'n3s', n10a: 'n3s', n11a: 'n3f' }

export interface DryingPreset {
  n3f: number
  n3s: number
  n3f_hours: number
  n3s_hours: number
}

/** Bambuddy's built-in material table (from Bambu Studio's filament profiles). */
export const DEFAULT_DRYING_PRESETS: Record<string, DryingPreset> = {
  PLA: { n3f: 45, n3s: 45, n3f_hours: 12, n3s_hours: 12 },
  PETG: { n3f: 65, n3s: 65, n3f_hours: 12, n3s_hours: 12 },
  TPU: { n3f: 65, n3s: 75, n3f_hours: 12, n3s_hours: 18 },
  ABS: { n3f: 65, n3s: 80, n3f_hours: 12, n3s_hours: 8 },
  ASA: { n3f: 65, n3s: 80, n3f_hours: 12, n3s_hours: 8 },
  PA: { n3f: 65, n3s: 85, n3f_hours: 12, n3s_hours: 12 },
  PC: { n3f: 65, n3s: 80, n3f_hours: 12, n3s_hours: 8 },
  PVA: { n3f: 65, n3s: 85, n3f_hours: 12, n3s_hours: 18 },
}

/** Bambuddy's `drying_presets` setting (a JSON string) over its built-in table. */
export function parseDryingPresets(json: unknown): Record<string, DryingPreset> {
  if (typeof json !== 'string' || !json.trim()) return DEFAULT_DRYING_PRESETS
  try {
    const custom = JSON.parse(json) as Record<string, Partial<DryingPreset>>
    const merged = { ...DEFAULT_DRYING_PRESETS }
    for (const [key, row] of Object.entries(custom ?? {})) {
      const values = [row?.n3f, row?.n3s, row?.n3f_hours, row?.n3s_hours].map(Number)
      if (values.every((n) => Number.isFinite(n) && n > 0)) {
        merged[key.toUpperCase()] = {
          n3f: values[0],
          n3s: values[1],
          n3f_hours: values[2],
          n3s_hours: values[3],
        }
      }
    }
    return merged
  } catch {
    return DEFAULT_DRYING_PRESETS
  }
}

/** Whether this AMS unit has a dryer. */
export function unitCanDry(unit: AmsUnit): boolean {
  return DRYERS.has(unit.module_type ?? '')
}

/** The AMS 2 Pro (and AMS 3P) dry up to 65 °C; the AMS HT and AMS 3H up to 85 °C. */
export function dryingMaxTemp(unit: AmsUnit): number {
  return COLUMN[unit.module_type ?? ''] === 'n3s' ? 85 : 65
}

/** The AMS 3H can't turn its spools while drying. */
export function canRotateSpools(unit: AmsUnit): boolean {
  return unit.module_type !== 'n10a'
}

/** Nylon is "PA" in the table while Bambu's composites spell it out. */
const MATERIAL_ALIASES: Record<string, string> = {
  NYLON: 'PA',
  PA6: 'PA',
  PA11: 'PA',
  PA12: 'PA',
  PAHT: 'PA',
  PPA: 'PA',
}

/**
 * The table row for a filament type: "PLA-S" and "PETG-CF" dry as their base
 * material, and anything unknown as PLA, the coolest row, so an odd spool is
 * under-dried rather than deformed.
 */
export function presetKey(
  trayType: string | null | undefined,
  presets: Record<string, DryingPreset>,
): string {
  const raw = (trayType || '').split(' ')[0].toUpperCase()
  for (const candidate of [raw, raw.split('-')[0]]) {
    const key = MATERIAL_ALIASES[candidate] ?? candidate
    if (presets[key]) return key
  }
  return 'PLA'
}

/** A table row's temperature and hours for this unit's dryer. */
export function presetSettings(
  preset: DryingPreset,
  unit: AmsUnit,
): { temp: number; hours: number } {
  const column = COLUMN[unit.module_type ?? ''] ?? 'n3f'
  return {
    temp: column === 'n3s' ? preset.n3s : preset.n3f,
    hours: column === 'n3s' ? preset.n3s_hours : preset.n3f_hours,
  }
}

export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))

/** The AMS's own reasons it won't dry right now (`dry_sf_reason`). */
const BLOCK_REASONS: Record<number, string> = {
  0: 'The printer is busy.',
  1: 'Not enough power: too many AMS units are drying, or this one needs its power adapter.',
  2: 'The AMS is busy.',
  3: 'Filament is in the AMS outlet. Unload it first.',
  4: 'The AMS is already starting a drying cycle.',
  5: 'Drying isn’t available in 2D mode.',
  6: 'The AMS is already drying.',
  7: 'The AMS firmware is updating.',
  8: 'Plug in the AMS’s power adapter to dry.',
}

/**
 * Why the AMS won't start drying, or null. Power and filament-in-the-outlet
 * need you to do something, so they're named before the ones that clear on
 * their own (as Bambuddy picks).
 */
export function dryingBlockedReason(unit: AmsUnit): string | null {
  const codes = (unit.dry_sf_reason ?? [])
    .map((code) => asNumber(code))
    .filter((code): code is number => code !== null && code in BLOCK_REASONS)
  if (codes.length === 0) return null
  const code =
    codes.find((c) => c === 1 || c === 8) ?? codes.find((c) => c === 3) ?? (codes[0] as number)
  return BLOCK_REASONS[code]
}

/** What the printer allows: drying from the app, only from its screen, or not at all. */
export function dryingSupport(status: PrinterStatus): 'remote' | 'screen-only' | 'none' {
  if (status.drying_screen_only) return 'screen-only'
  return status.supports_drying ? 'remote' : 'none'
}
