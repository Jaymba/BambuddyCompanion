import type { PresetRef, SlicerPreset, SlicerPresets } from '../api/types'

// Picking slicer presets, ported from Bambuddy's frontend
// (utils/slicePresetPicker.ts, Dec 2026) so a slice from the phone starts from
// the same defaults as Bambuddy's own slice dialog. The printer-compatibility
// check is simplified from utils/slicerPrinterMatch.ts: a preset's own
// `compatible_printers` list decides when it has one (every standard Bambu
// filament and process preset does), else the "@BBL <model> [<nozzle>]" in its
// name. Keep in step with Bambuddy.

export type PresetSlot = 'printer' | 'process' | 'filament'
type Compatibility = 'match' | 'mismatch' | 'unknown'

/** Local imports first, then Orca cloud, Bambu cloud, and the bundled standard presets. */
export const TIER_ORDER = ['local', 'orca_cloud', 'cloud', 'standard'] as const
const TIER_BONUS = { local: 1.75, orca_cloud: 1.5, cloud: 1.0, standard: 0.5 }

const refOf = (p: SlicerPreset): PresetRef => ({ source: p.source, id: p.id })

export function sameRef(a: PresetRef | null | undefined, b: PresetRef | null | undefined): boolean {
  return !!a && !!b && a.source === b.source && a.id === b.id
}

export function allPresets(by: SlicerPresets, slot: PresetSlot): SlicerPreset[] {
  return TIER_ORDER.flatMap((tier) => by[tier][slot])
}

export function findPreset(
  by: SlicerPresets,
  ref: PresetRef | null | undefined,
  slot: PresetSlot,
): SlicerPreset | null {
  if (!ref) return null
  return by[ref.source][slot].find((p) => p.id === ref.id) ?? null
}

export function findPresetByName(
  by: SlicerPresets,
  slot: PresetSlot,
  name: string | null | undefined,
): PresetRef | null {
  if (!name) return null
  for (const tier of TIER_ORDER) {
    const hit = by[tier][slot].find((p) => p.name === name)
    if (hit) return refOf(hit)
  }
  return null
}

function firstPreset(by: SlicerPresets, slot: PresetSlot): PresetRef | null {
  for (const tier of TIER_ORDER) if (by[tier][slot].length > 0) return refOf(by[tier][slot][0])
  return null
}

// ---- Printer compatibility ------------------------------------------------------

/** "0.6 nozzle" or "0.6" at the end of a name; Bambu leaves the default 0.4 off. */
function splitNozzle(text: string): { rest: string; nozzle: string | null } {
  const m = text.match(/^(.*?)\s+(\d+(?:\.\d+)?)\s*(?:mm)?\s*(?:nozzle)?\s*$/i)
  if (m && (m[2].includes('.') || /nozzle/i.test(text))) return { rest: m[1].trim(), nozzle: m[2] }
  return { rest: text.trim(), nozzle: null }
}

const normalize = (s: string) => s.replace(/\s+/g, '').toLowerCase()
const sameNozzle = (a: string | null, b: string | null) =>
  Number.parseFloat(a ?? '0.4') === Number.parseFloat(b ?? '0.4')

/**
 * Whether `preset` suits the printer preset called `printerName`
 * ("Bambu Lab P2S 0.4 nozzle"). `shortCodes` maps "Bambu Lab X1 Carbon" to
 * "X1C", the form preset names use.
 */
export function compatibility(
  preset: SlicerPreset,
  printerName: string | null,
  shortCodes: Record<string, string>,
): Compatibility {
  if (!printerName) return 'unknown'
  const listed = preset.compatible_printers
  if (listed && listed.length > 0) return listed.includes(printerName) ? 'match' : 'mismatch'

  const printer = printerName.replace(/^#\s*/, '').match(/^(Bambu Lab\s+.+)$/i)
  const tagAt = preset.name.indexOf('@BBL ')
  if (!printer || tagAt < 0) return 'unknown'
  const { rest: printerLong, nozzle: printerNozzle } = splitNozzle(printer[1])
  const printerCode = shortCodes[printerLong] ?? printerLong.replace(/^Bambu Lab\s+/i, '')
  const { rest: tag, nozzle } = splitNozzle(
    preset.name.slice(tagAt + 5).replace(/\s*\([^)]*\)\s*$/, ''),
  )
  if (normalize(tag) !== normalize(printerCode)) return 'mismatch'
  return sameNozzle(nozzle, printerNozzle) ? 'match' : 'mismatch'
}

// ---- Defaults --------------------------------------------------------------------

/**
 * The printer preset: the one the 3MF was made for when listed, else
 * "Bambu Lab <model> <nozzle> nozzle" for the chosen printer, else the first.
 */
export function pickPrinterPreset(
  by: SlicerPresets,
  embeddedName: string | null | undefined,
  printerModel: string | null | undefined,
  nozzle: string | null | undefined,
  shortCodes: Record<string, string>,
): PresetRef | null {
  const embedded = findPresetByName(by, 'printer', embeddedName)
  if (embedded) return embedded
  if (printerModel) {
    const longName =
      Object.entries(shortCodes).find(([, code]) => code === printerModel)?.[0] ??
      `Bambu Lab ${printerModel}`
    const byName = findPresetByName(by, 'printer', `${longName} ${nozzle || '0.4'} nozzle`)
    if (byName) return byName
  }
  return firstPreset(by, 'printer')
}

/** Bambu's default layer height; among equally good processes, the one nearest it wins. */
function nearestStandardLayer(candidates: SlicerPreset[]): SlicerPreset | null {
  let best: SlicerPreset | null = null
  let bestDistance = Infinity
  let bestHeight = -Infinity
  for (const p of candidates) {
    const m = /^\s*([\d.]+)\s*mm\b/i.exec(p.name)
    const height = m ? Number.parseFloat(m[1]) : Number.NaN
    const usable = Number.isFinite(height) && height > 0
    const distance = usable ? Math.abs(height - 0.2) : Infinity
    // Deviation from Bambuddy: on an exact tie, Bambu's own default ("Standard")
    // beats alphabetical order ("0.20mm High Quality" sorts first).
    const standardTie =
      distance === bestDistance && height === bestHeight && /standard/i.test(p.name)
    if (
      !best ||
      distance < bestDistance ||
      (distance === bestDistance && usable && height > bestHeight) ||
      standardTie
    ) {
      best = p
      bestDistance = distance
      bestHeight = usable ? height : -Infinity
    }
  }
  return best
}

/**
 * The process preset: the 3MF's own when it suits the printer, else the
 * compatible one nearest 0.20 mm layers ("0.20mm Standard").
 */
export function pickProcessPreset(
  by: SlicerPresets,
  printerName: string | null,
  shortCodes: Record<string, string>,
  embeddedName?: string | null,
): PresetRef | null {
  const embedded = findPresetByName(by, 'process', embeddedName)
  const embeddedPreset = findPreset(by, embedded, 'process')
  if (embeddedPreset && compatibility(embeddedPreset, printerName, shortCodes) !== 'mismatch') {
    return embedded
  }
  for (const wanted of ['match', 'unknown'] as const) {
    for (const tier of TIER_ORDER) {
      const chosen = nearestStandardLayer(
        by[tier].process.filter((p) => compatibility(p, printerName, shortCodes) === wanted),
      )
      if (chosen) return refOf(chosen)
    }
  }
  return firstPreset(by, 'process')
}

function statesDifferentMaterial(preset: SlicerPreset, requiredType: string): boolean {
  const required = requiredType.trim().toUpperCase()
  const stated = (preset.filament_type ?? '').trim().toUpperCase()
  return Boolean(required) && Boolean(stated) && required !== stated
}

function colourScore(presetColour: string | null | undefined, wanted: string): number {
  const a = (presetColour ?? '').replace('#', '').toLowerCase().slice(0, 6)
  const b = wanted.replace('#', '').toLowerCase().slice(0, 6)
  if (a.length < 6 || b.length < 6) return 0
  if (a === b) return 5
  const close = [0, 2, 4].every(
    (i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 40,
  )
  return close ? 2 : 0
}

/**
 * A filament preset for one slot: the right material on the right printer,
 * the closest colour, the higher tier. A wrong-printer or wrong-material
 * preset is only a last resort.
 */
export function pickFilamentPreset(
  by: SlicerPresets,
  required: { type: string; color: string },
  printerName: string | null,
  shortCodes: Record<string, string>,
): PresetRef | null {
  const type = required.type.trim().toUpperCase()
  const buckets: ({ ref: PresetRef; score: number } | null)[] = [null, null, null, null]
  for (const tier of TIER_ORDER) {
    for (const p of by[tier].filament) {
      const score =
        (type && (p.filament_type ?? '').trim().toUpperCase() === type ? 10 : 0) +
        colourScore(p.filament_colour, required.color) +
        TIER_BONUS[tier]
      const wrongPrinter = compatibility(p, printerName, shortCodes) === 'mismatch'
      const bucket = (statesDifferentMaterial(p, type) ? 2 : 0) + (wrongPrinter ? 1 : 0)
      const best = buckets[bucket]
      if (!best || score > best.score) buckets[bucket] = { ref: refOf(p), score }
    }
  }
  return buckets.find((b) => b !== null)?.ref ?? firstPreset(by, 'filament')
}

/**
 * The filament preset for a loaded spool, by Bambu's naming: "Bambu PLA Basic
 * @BBL P2S" for a Bambu "PLA Basic" spool, "Generic PETG @BBL P2S" for a
 * third-party one; else the best match for its material and colour.
 */
export function presetForSpool(
  by: SlicerPresets,
  spool: { type: string; subBrand: string; color: string },
  printerName: string | null,
  shortCodes: Record<string, string>,
): PresetRef | null {
  const fits = (p: SlicerPreset) => compatibility(p, printerName, shortCodes) !== 'mismatch'
  const named = (name: string) =>
    allPresets(by, 'filament').find((p) => fits(p) && p.name.split(' @')[0] === name)
  const hit =
    (spool.subBrand ? named(`Bambu ${spool.subBrand}`) : undefined) ??
    named(`Generic ${spool.type}`)
  if (hit) return refOf(hit)
  return pickFilamentPreset(by, { type: spool.type, color: spool.color }, printerName, shortCodes)
}
