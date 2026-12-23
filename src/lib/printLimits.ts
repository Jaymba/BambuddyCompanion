import { PRINT_LIMITS } from '../config'

/**
 * One outline from the plate JSON, in bed coordinates (mm): a part's first
 * layer (its brim and first support layer included when it has a brim), or
 * the prime tower.
 */
export interface PartOutline {
  /** The object's name in the slicer; "wipe_tower" for the prime tower. */
  name: string
  minX: number
  maxX: number
  minY: number
  maxY: number
}

/** A sliced plate's extent, in bed coordinates (mm). */
export interface PrintSize {
  /** Left and right edges of everything on the plate (X). */
  minX: number
  maxX: number
  /** Front and back (Y). */
  minY: number
  maxY: number
  /** Tallest point the G-code reaches (Z), when the slicer recorded it. */
  height: number | null
  /** Each outline the plate JSON lists. Empty when it lists none. */
  outlines: PartOutline[]
  /**
   * Parts on the plate, every copy counted, from `slice_info.config`; null
   * when the file doesn't say. Copies added as instances of one object share
   * a single outline, so this can be more than the parts in `outlines`.
   */
  partCount: number | null
}

export interface LimitWarning {
  key: 'height' | 'clips' | 'width'
  text: string
}

/** Bambu's 256 mm bed, for files whose build volume Bambuddy doesn't report. */
export const DEFAULT_BED_WIDTH = 256

export const mm = (value: number) => `${Math.round(value * 10) / 10} mm`

/**
 * Warnings for a print that won't fit this setup: taller than the height
 * limit, or reaching into the strip at each side of the bed that the plate
 * clips cover. `bedWidth` is the printer's build width (X).
 */
export function limitWarnings(size: PrintSize, bedWidth: number): LimitWarning[] {
  const warnings: LimitWarning[] = []
  const { maxHeightMm, sideClearanceMm } = PRINT_LIMITS
  const left = sideClearanceMm
  const right = bedWidth - sideClearanceMm

  if (size.height !== null && size.height > maxHeightMm) {
    warnings.push({
      key: 'height',
      text: `It's ${mm(size.height)} tall, over the ${maxHeightMm} mm limit.`,
    })
  }
  const width = size.maxX - size.minX
  if (width > right - left) {
    warnings.push({
      key: 'width',
      text: `It's ${mm(width)} wide; between the plate clips there's only ${mm(right - left)}.`,
    })
  } else if (size.minX < left || size.maxX > right) {
    const side =
      size.minX < left
        ? `its left edge is at ${mm(size.minX)}`
        : `its right edge is at ${mm(size.maxX)}`
    warnings.push({
      key: 'clips',
      text: `It reaches the plate clips: ${side}, and the clear area is ${mm(left)}–${mm(right)} from the left. Move it in the slicer.`,
    })
  }
  return warnings
}

/** "39 × 16 × 48 mm" (width × depth × height). */
export function formatPrintSize(size: PrintSize): string {
  const round = (v: number) => Math.round(v)
  const footprint = `${round(size.maxX - size.minX)} × ${round(size.maxY - size.minY)}`
  return size.height !== null ? `${footprint} × ${round(size.height)} mm` : `${footprint} mm`
}
