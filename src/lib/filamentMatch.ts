import type { FilamentRequirement, PrinterStatus } from '../api/types'
import { amsUnitLabel, globalTrayId } from './trays'

// Matching a print's filament slots to the trays loaded in the printer.
// Ported from Bambuddy's frontend (hooks/useFilamentMapping.ts and
// utils/amsHelpers.ts, Dec 2026) so the app picks the same trays Bambuddy's own
// print dialog and scheduler would. Left out: per-user filament policies,
// "prefer lowest remaining", nozzle racks and the filament-track switch, none
// of which a single-nozzle P2S uses. Keep in step with Bambuddy.

/** A filament loaded in the printer: an AMS tray or the external spool. */
export interface LoadedFilament {
  globalTrayId: number
  /** "A1", "HT1", "External". */
  label: string
  type: string
  /** "#rrggbb". */
  color: string
  trayInfoIdx: string
  subBrand: string
  /** 0–100, or -1 when unknown. */
  remain: number
  /** Which nozzle it feeds, on dual-nozzle printers. */
  extruderId?: number
}

export type MatchStatus = 'match' | 'type_only' | 'mismatch'

export interface SlotMatch extends FilamentRequirement {
  loaded: LoadedFilament | undefined
  status: MatchStatus
  isManual: boolean
}

// ---- Colour and type helpers (amsHelpers.ts) ------------------------------------

function compareHex(color: string | undefined): string {
  return color ? color.replace('#', '').toLowerCase().substring(0, 6) : ''
}

const TYPE_GROUPS = [['PA-CF', 'PA12-CF', 'PAHT-CF']]
const canonicalType = new Map(TYPE_GROUPS.flatMap((group) => group.map((t) => [t, group[0]])))

export function typesCompatible(a: string | undefined, b: string | undefined): boolean {
  const ua = (a ?? '').toUpperCase()
  const ub = (b ?? '').toUpperCase()
  return (canonicalType.get(ua) ?? ua) === (canonicalType.get(ub) ?? ub)
}

/** Within 40 per RGB channel: Bambuddy's "similar enough to count as the colour". */
function colorsSimilar(a: string | undefined, b: string | undefined, threshold = 40): boolean {
  const h1 = compareHex(a)
  const h2 = compareHex(b)
  if (h1.length < 6 || h2.length < 6) return false
  for (const i of [0, 2, 4]) {
    if (Math.abs(parseInt(h1.slice(i, i + 2), 16) - parseInt(h2.slice(i, i + 2), 16)) > threshold) {
      return false
    }
  }
  return true
}

function hexToLab(color: string | undefined): [number, number, number] | null {
  const hex = compareHex(color)
  if (hex.length < 6) return null
  const channels = [0, 2, 4].map((i) => parseInt(hex.substring(i, i + 2), 16) / 255)
  if (channels.some(Number.isNaN)) return null
  const [r, g, b] = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  const xyz = [
    0.4124564 * r + 0.3575761 * g + 0.1804375 * b,
    0.2126729 * r + 0.7151522 * g + 0.072175 * b,
    0.0193339 * r + 0.119192 * g + 0.9503041 * b,
  ]
  const white = [0.95047, 1.0, 1.08883]
  const delta = 6 / 29
  const f = (t: number) => (t > delta ** 3 ? Math.cbrt(t) : t / (3 * delta * delta) + 4 / 29)
  const [fx, fy, fz] = xyz.map((v, i) => f(v / white[i]))
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

/** CIEDE2000 colour difference, as Bambuddy computes it on both sides. */
function ciede2000(lab1: [number, number, number], lab2: [number, number, number]): number {
  const [l1, a1, b1] = lab1
  const [l2, a2, b2] = lab2
  const rad = (deg: number) => (deg * Math.PI) / 180
  const c1 = Math.hypot(a1, b1)
  const c2 = Math.hypot(a2, b2)
  const cBar7 = ((c1 + c2) / 2) ** 7
  const g = 0.5 * (1 - Math.sqrt(cBar7 / (cBar7 + 25 ** 7)))
  const a1p = (1 + g) * a1
  const a2p = (1 + g) * a2
  const c1p = Math.hypot(a1p, b1)
  const c2p = Math.hypot(a2p, b2)
  const hue = (ap: number, bp: number) => {
    if (ap === 0 && bp === 0) return 0
    const deg = (Math.atan2(bp, ap) * 180) / Math.PI
    return deg < 0 ? deg + 360 : deg
  }
  const h1p = hue(a1p, b1)
  const h2p = hue(a2p, b2)
  const dlp = l2 - l1
  const dcp = c2p - c1p
  const chromaProduct = c1p * c2p
  let dhp = 0
  if (chromaProduct !== 0) {
    dhp = h2p - h1p
    if (dhp > 180) dhp -= 360
    else if (dhp < -180) dhp += 360
  }
  const dhpBig = 2 * Math.sqrt(chromaProduct) * Math.sin(rad(dhp) / 2)
  const lBar = (l1 + l2) / 2
  const cBar = (c1p + c2p) / 2
  let hBar: number
  if (chromaProduct === 0) hBar = h1p + h2p
  else if (Math.abs(h1p - h2p) <= 180) hBar = (h1p + h2p) / 2
  else if (h1p + h2p < 360) hBar = (h1p + h2p + 360) / 2
  else hBar = (h1p + h2p - 360) / 2
  const t =
    1 -
    0.17 * Math.cos(rad(hBar - 30)) +
    0.24 * Math.cos(rad(2 * hBar)) +
    0.32 * Math.cos(rad(3 * hBar + 6)) -
    0.2 * Math.cos(rad(4 * hBar - 63))
  const cBarP7 = cBar ** 7
  const rc = 2 * Math.sqrt(cBarP7 / (cBarP7 + 25 ** 7))
  const sl = 1 + (0.015 * (lBar - 50) ** 2) / Math.sqrt(20 + (lBar - 50) ** 2)
  const sc = 1 + 0.045 * cBar
  const sh = 1 + 0.015 * cBar * t
  const rt = -Math.sin(rad(2 * (30 * Math.exp(-(((hBar - 275) / 25) ** 2))))) * rc
  const dL = dlp / sl
  const dC = dcp / sc
  const dH = dhpBig / sh
  return Math.sqrt(dL * dL + dC * dC + dH * dH + rt * dC * dH)
}

function colorDistance(a: string | undefined, b: string | undefined): number | null {
  const lab1 = hexToLab(a)
  const lab2 = hexToLab(b)
  return lab1 && lab2 ? ciede2000(lab1, lab2) : null
}

/** The closest of the candidates that is similar enough, keeping the earlier one on ties. */
function nearestSimilar(candidates: LoadedFilament[], color: string): LoadedFilament | undefined {
  let best: LoadedFilament | undefined
  let bestDistance = Infinity
  for (const candidate of candidates) {
    if (!colorsSimilar(candidate.color, color)) continue
    const distance = colorDistance(candidate.color, color)
    if (distance !== null && distance < bestDistance) {
      best = candidate
      bestDistance = distance
    }
  }
  return best
}

/** The closest of the candidates however far, keeping the earlier one on ties. */
function nearestAny(candidates: LoadedFilament[], color: string): LoadedFilament | undefined {
  let best: LoadedFilament | undefined
  let bestDistance = Infinity
  for (const candidate of candidates) {
    const distance = colorDistance(candidate.color, color) ?? Infinity
    if (best === undefined || distance < bestDistance) {
      best = candidate
      bestDistance = distance
    }
  }
  return best
}

/** A requirement without a colour accepts any colour. */
function coloursMatch(loaded: string | undefined, required: string | undefined): boolean {
  const want = compareHex(required)
  if (!want) return true
  return compareHex(loaded) === want || colorsSimilar(loaded, required)
}

// ---- Loaded filaments and matching (useFilamentMapping.ts) ----------------------

/** Bambuddy matches on the tray's RGB whatever its alpha; grey only when there's none. */
function matchColor(raw: string | null | undefined): string {
  return raw ? `#${raw.replace('#', '').substring(0, 6)}` : '#808080'
}

/** Every loaded tray and external spool, in AMS order. Empty trays are left out. */
export function loadedFilaments(status: PrinterStatus | undefined): LoadedFilament[] {
  if (!status) return []
  const extruderMap = status.ams_extruder_map ?? {}
  const dualNozzle =
    Boolean(status.nozzles?.[1]?.nozzle_diameter) || Object.keys(extruderMap).length > 0
  const result: LoadedFilament[] = []
  for (const unit of status.ams ?? []) {
    for (const tray of unit.tray) {
      if (!tray.tray_type) continue
      result.push({
        globalTrayId: globalTrayId(unit.id, tray.id, unit.ams_type),
        label: unit.tray.length > 1 ? `${amsUnitLabel(unit)}${tray.id + 1}` : amsUnitLabel(unit),
        type: tray.tray_type,
        color: matchColor(tray.tray_color),
        trayInfoIdx: tray.tray_info_idx ?? '',
        subBrand: tray.tray_sub_brands ?? '',
        remain: tray.remain,
        extruderId: extruderMap[String(unit.id)],
      })
    }
  }
  for (const tray of status.vt_tray ?? []) {
    if (!tray.tray_type) continue
    const many = (status.vt_tray?.length ?? 0) > 1
    result.push({
      globalTrayId: tray.id,
      label: many ? (tray.id === 254 ? 'Ext-L' : 'Ext-R') : 'External',
      type: tray.tray_type,
      color: matchColor(tray.tray_color),
      trayInfoIdx: tray.tray_info_idx ?? '',
      subBrand: tray.tray_sub_brands ?? '',
      remain: tray.remain,
      extruderId: dualNozzle ? 255 - tray.id : undefined,
    })
  }
  return result
}

/**
 * Picks a tray for every required slot. Manual picks (slot id → global tray id)
 * come first; then every slot takes a good match (the right variant in the
 * right colour, the exact colour, a similar one) before any slot falls back to
 * another colour, so a fallback never takes a tray a later slot matches.
 */
export function matchFilaments(
  requirements: FilamentRequirement[],
  loaded: LoadedFilament[],
  manual: Record<number, number>,
): SlotMatch[] {
  const used = new Set(Object.values(manual))
  const results: (SlotMatch | undefined)[] = requirements.map((req) => {
    const pick = manual[req.slot_id]
    if (pick === undefined) return undefined
    const tray = loaded.find((f) => f.globalTrayId === pick)
    if (!tray) return undefined
    const typeOk = typesCompatible(tray.type, req.type)
    const colorOk = coloursMatch(tray.color, req.color)
    const status: MatchStatus = typeOk && colorOk ? 'match' : typeOk ? 'type_only' : 'mismatch'
    return { ...req, loaded: tray, status, isManual: true }
  })

  const available = (req: FilamentRequirement) =>
    loaded.filter(
      (f) =>
        !used.has(f.globalTrayId) &&
        (req.nozzle_id == null || f.extruderId === undefined || f.extruderId === req.nozzle_id),
    )

  const goodMatch = (req: FilamentRequirement) => {
    const candidates = available(req)
    const idx = req.tray_info_idx || ''
    if (idx) {
      const sameVariant = candidates.filter((f) => f.trayInfoIdx === idx)
      if (sameVariant.length === 1) {
        if (coloursMatch(sameVariant[0].color, req.color)) return sameVariant[0]
      } else if (sameVariant.length > 1) {
        const typed = sameVariant.filter((f) => typesCompatible(f.type, req.type))
        const hit =
          typed.find((f) => compareHex(f.color) === compareHex(req.color)) ??
          nearestSimilar(typed, req.color)
        if (hit) return hit
      }
    }
    const typed = candidates.filter((f) => typesCompatible(f.type, req.type))
    return (
      typed.find((f) => compareHex(f.color) === compareHex(req.color)) ??
      nearestSimilar(typed, req.color)
    )
  }

  const fallbackMatch = (req: FilamentRequirement) => {
    const candidates = available(req)
    const idx = req.tray_info_idx || ''
    if (idx) {
      const sameVariant = candidates.filter((f) => f.trayInfoIdx === idx)
      const narrowed =
        sameVariant.length === 1
          ? sameVariant
          : sameVariant.filter((f) => typesCompatible(f.type, req.type))
      const hit = nearestAny(narrowed, req.color)
      if (hit) return hit
    }
    return nearestAny(
      candidates.filter((f) => typesCompatible(f.type, req.type)),
      req.color,
    )
  }

  const auto = (req: FilamentRequirement, tray: LoadedFilament | undefined): SlotMatch => {
    if (tray) used.add(tray.globalTrayId)
    const status: MatchStatus = !tray
      ? 'mismatch'
      : coloursMatch(tray.color, req.color)
        ? 'match'
        : 'type_only'
    return { ...req, loaded: tray, status, isManual: false }
  }

  requirements.forEach((req, i) => {
    if (results[i]) return
    const tray = goodMatch(req)
    if (tray) results[i] = auto(req, tray)
  })
  requirements.forEach((req, i) => {
    if (!results[i]) results[i] = auto(req, fallbackMatch(req))
  })
  return results as SlotMatch[]
}

/**
 * The `ams_mapping` for the queue item: position = slot_id - 1, value = global
 * tray id, -1 for a slot with no tray. Undefined when the printer's trays
 * aren't known, so Bambuddy maps at dispatch instead of being told "no tray
 * anywhere" (Bambuddy #2589).
 */
export function amsMapping(matches: SlotMatch[], loaded: LoadedFilament[]): number[] | undefined {
  if (loaded.length === 0 || matches.length === 0) return undefined
  const maxSlot = Math.max(...matches.map((m) => m.slot_id || 0))
  if (maxSlot <= 0) return undefined
  const mapping = new Array<number>(maxSlot).fill(-1)
  for (const m of matches) {
    if (m.slot_id > 0) mapping[m.slot_id - 1] = m.loaded?.globalTrayId ?? -1
  }
  return mapping
}
