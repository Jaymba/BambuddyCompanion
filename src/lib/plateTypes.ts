/**
 * Build plates the slicer knows, by their Bambu Studio / OrcaSlicer
 * `curr_bed_type` names; the slicer CLI treats any other name as Cool Plate.
 * Smooth PEI is High Temp Plate there. Same list as Bambuddy's slice dialog
 * (SliceModal.tsx, BED_TYPE_OPTIONS).
 */
export const PLATE_TYPES = [
  { value: 'Cool Plate', label: 'Cool Plate' },
  { value: 'Supertack Plate', label: 'Cool Plate SuperTack' },
  { value: 'Engineering Plate', label: 'Engineering Plate' },
  { value: 'High Temp Plate', label: 'Smooth PEI / High Temp Plate' },
  { value: 'Textured PEI Plate', label: 'Textured PEI Plate' },
] as const

/** The friendly name for a plate type, or the raw name for one not in the list. */
export function plateTypeLabel(value: string): string {
  return PLATE_TYPES.find((p) => p.value === value)?.label ?? value
}
