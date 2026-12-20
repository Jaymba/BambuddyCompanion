import type { Archive, BambuddyVersion, Printer, PrinterStatus, QueueItem } from '../types'

// Fixture data for `npm run dev:mock`. Shapes follow a real P2S on Bambuddy
// 1.4.0. Only the fields the UI reads are filled in, hence the casts.
//
// Add `?scenario=idle`, `?scenario=plate` or `?scenario=offline` to the URL to
// see the other printer states.

export const mockVersion: BambuddyVersion = { version: '1.4.0-mock', repo: 'maziggy/bambuddy' }

export const mockPrinters: Printer[] = [
  {
    id: 1,
    name: 'P2S',
    model: 'P2S',
    serial_number: 'MOCK00000000001',
    is_active: true,
    require_plate_clear: null,
    camera_rotation: 0,
  } as unknown as Printer,
]

const tray = (id: number, type: string, color: string, remain: number, subBrand = '') => ({
  id,
  tray_type: type,
  tray_color: color,
  tray_sub_brands: subBrand,
  remain,
  exists: type !== '',
})

/** Mutable so the mock socket can advance the print over time. */
export const mockStatus = {
  id: 1,
  name: 'P2S',
  connected: true,
  state: 'RUNNING',
  subtask_name: 'Benchy',
  stg_cur_name: 'Printing',
  progress: 12,
  remaining_time: 34,
  layer_num: 29,
  total_layers: 240,
  cover_url: '/api/v1/printers/1/cover',
  current_archive_id: 2,
  temperatures: {
    bed: 55,
    bed_target: 55,
    nozzle: 220,
    nozzle_target: 220,
    chamber: 31,
    chamber_target: 0,
  },
  wifi_signal: -61,
  wired_network: false,
  door_open: false,
  chamber_light: true,
  awaiting_plate_clear: false,
  speed_level: 2,
  hms_errors: [
    {
      code: '0x30001',
      attr: 0,
      module: 3,
      severity: 3,
      actions: [],
      full_code: '0300960000030001',
      description: 'The front door is open.',
    },
  ],
  ams: [
    {
      id: 0,
      humidity: 23,
      is_ams_ht: false,
      ams_type: 3,
      tray: [
        tray(0, 'PLA', 'D02727FF', 92, 'PLA Silk+'),
        tray(1, 'PETG', '161616FF', -1),
        tray(2, 'PLA', 'FEC600FF', 97, 'PLA Basic'),
        tray(3, '', '00000000', -1),
      ],
    },
  ],
  vt_tray: [tray(254, 'TPU', '161616FF', 0)],
  tray_now: 2,
} as unknown as PrinterStatus

export const mockQueue = [
  {
    id: 23,
    printer_id: 1,
    status: 'printing',
    position: 3,
    archive_id: 2,
    library_file_id: 3,
    archive_name: 'Benchy',
    library_file_name: 'Benchy.gcode.3mf',
    print_time_seconds: 2386,
    gcode_injection: true,
    clears_plate: true,
    manual_start: false,
    waiting_reason: null,
  },
  {
    id: 24,
    printer_id: 1,
    status: 'pending',
    position: 4,
    archive_id: null,
    library_file_id: 22,
    archive_name: null,
    library_file_name: 'Cable clips.gcode.3mf',
    print_time_seconds: 4250,
    gcode_injection: true,
    clears_plate: true,
    manual_start: false,
    waiting_reason: 'Busy: P2S',
  },
] as unknown as QueueItem[]

export const mockArchives = [
  {
    id: 2,
    printer_id: 1,
    filename: 'Benchy.gcode.3mf',
    print_name: 'Benchy',
    status: 'printing',
    started_at: new Date(Date.now() - 20 * 60_000).toISOString().replace('Z', ''),
    completed_at: null,
    print_time_seconds: 2386,
    actual_time_seconds: null,
    failure_reason: null,
  },
] as unknown as Archive[]

function applyScenario(scenario: string | null): void {
  const status = mockStatus as unknown as Record<string, unknown>
  const finished = () => {
    Object.assign(status, {
      state: 'FINISH',
      progress: 100,
      remaining_time: 0,
      layer_num: 240,
      hms_errors: [],
    })
    Object.assign(mockQueue[0], { status: 'completed' })
    Object.assign(mockArchives[0], {
      status: 'completed',
      completed_at: new Date(Date.now() - 42 * 60_000).toISOString().replace('Z', ''),
      actual_time_seconds: 2410,
    })
  }
  if (scenario === 'idle') finished()
  if (scenario === 'plate') {
    finished()
    status.awaiting_plate_clear = true
  }
  if (scenario === 'offline') {
    finished()
    status.connected = false
  }
}

applyScenario(new URLSearchParams(window.location.search).get('scenario'))
