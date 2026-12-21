import type { LibraryFile, QueueItemCreate } from '../../api/types'

export type StartWhen = 'free' | 'top' | 'hold'
export type TriState = 'auto' | 'on' | 'off'

/** Everything chosen in the New print steps so far. */
export interface Draft {
  file: LibraryFile | null
  /** Plate index; null until known (a single-plate file uses its only plate). */
  plate: number | null
  /** Slot id → global tray id, for trays picked by hand. */
  manual: Record<number, number>
  printerId: number
  quantity: number
  farmLoop: boolean
  start: StartWhen
  requirePreviousSuccess: boolean
  bedLevelling: TriState
  flowCali: TriState
  timelapse: boolean
}

export function newDraft(printerId: number, farmLoop: boolean): Draft {
  return {
    file: null,
    plate: null,
    manual: {},
    printerId,
    quantity: 1,
    farmLoop,
    start: 'free',
    // A second safeguard for FarmLoop jobs (PLAN §6): a failed copy stops the loop.
    requirePreviousSuccess: farmLoop,
    bedLevelling: 'auto',
    flowCali: 'auto',
    timelapse: false,
  }
}

/**
 * The POST /queue/ body. FarmLoop sets both of its flags, and `clears_plate`
 * is always sent explicitly (null would mean "take it from the library file").
 */
export function queueBody(
  draft: Draft,
  ams: { mapping: number[] | undefined; substitutesMaterial: boolean },
): QueueItemCreate {
  if (!draft.file) throw new Error('No file chosen')
  return {
    printer_id: draft.printerId,
    library_file_id: draft.file.id,
    plate_id: draft.plate,
    ams_mapping: ams.mapping,
    // A material picked by hand is the user's call; don't let the scheduler hold it back.
    skip_filament_check: ams.substitutesMaterial,
    use_ams: true,
    quantity: draft.quantity,
    gcode_injection: draft.farmLoop,
    clears_plate: draft.farmLoop,
    require_previous_success: draft.requirePreviousSuccess,
    manual_start: draft.start === 'hold',
    insert_at_top: draft.start === 'top',
    insert_position: draft.start === 'top' ? 1 : undefined,
    bed_levelling: draft.bedLevelling,
    flow_cali: draft.flowCali,
    vibration_cali: true,
    layer_inspect: false,
    timelapse: draft.timelapse,
    nozzle_offset_cali: 'auto',
    confirm_outcome: false,
    preheat_override: 'inherit',
    auto_off_after: false,
    cleanup_library_after_dispatch: false,
  }
}
