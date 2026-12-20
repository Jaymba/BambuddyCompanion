import type { BambuddyVersion, Printer, PrinterStatus } from '../types'

// Fixture data for `npm run dev:mock`. Shapes follow a real P2S on Bambuddy
// 1.4.0. Only the fields the UI reads are filled in, hence the casts.

export const mockVersion: BambuddyVersion = { version: '1.4.0-mock', repo: 'maziggy/bambuddy' }

export const mockPrinters: Printer[] = [
  {
    id: 1,
    name: 'P2S',
    model: 'P2S',
    serial_number: 'MOCK00000000001',
    is_active: true,
    require_plate_clear: null,
  } as unknown as Printer,
]

/** Mutable so the mock socket can advance the print over time. */
export const mockStatus = {
  id: 1,
  name: 'P2S',
  connected: true,
  state: 'RUNNING',
  subtask_name: 'Benchy',
  progress: 12,
  remaining_time: 34,
  layer_num: 29,
  total_layers: 240,
  temperatures: {
    bed: 55,
    bed_target: 55,
    nozzle: 220,
    nozzle_target: 220,
    chamber: 31,
    chamber_target: 0,
  },
  wifi_signal: -61,
  door_open: false,
  chamber_light: true,
  awaiting_plate_clear: false,
  speed_level: 2,
  hms_errors: [],
  ams: [],
  vt_tray: [],
} as unknown as PrinterStatus
