import type { FarmLoopSettings, Printer } from '../api/types'

export interface FarmLoopWarning {
  key: string
  text: string
}

/**
 * What stands in the way of a FarmLoop job looping on its own (PLAN §6).
 * With FarmLoop off, the plate-clear setting still matters: off means the next
 * job starts straight after this one, onto whatever is on the plate.
 */
export function farmLoopWarnings(
  farmLoop: boolean,
  settings: FarmLoopSettings | undefined,
  printer: Printer | undefined,
): FarmLoopWarning[] {
  if (!settings || !printer) return []
  const warnings: FarmLoopWarning[] = []
  const model = printer.model ?? ''

  if (farmLoop && !settings.endGcodeByModel[model]?.trim()) {
    warnings.push({
      key: 'gcode',
      text: `No FarmLoop G-code is set for the ${model || 'printer'} in Bambuddy (Settings → G-code snippets), so nothing pushes the part off.`,
    })
  }
  if (!settings.requirePlateClear) {
    warnings.push({
      key: 'setting',
      text: farmLoop
        ? "Bambuddy's “require plate clear” setting is off, so it never waits for the plate on any job. Turn it on so only FarmLoop jobs start back to back."
        : "Bambuddy's “require plate clear” setting is off: the next job will start right after this one, onto whatever is on the plate.",
    })
  }
  const override = printer.require_plate_clear
  if (farmLoop && override !== null && override !== undefined) {
    warnings.push({
      key: 'override',
      text: `This printer has its own plate-clear setting (${override ? 'always wait' : 'never wait'}), which overrides FarmLoop. Set it to follow Bambuddy's setting.`,
    })
  }
  return warnings
}

/** Printable as-is: sliced G-code, in a 3MF or bare. */
export function isSliced(file: { file_type: string }): boolean {
  return file.file_type === 'gcode.3mf' || file.file_type === 'gcode'
}

/** Bambuddy can slice STL and unsliced 3MF; its slicers can't read STEP (Bambuddy 1.4). */
export function canSlice(file: { file_type: string }): boolean {
  return file.file_type === '3mf' || file.file_type === 'stl'
}
