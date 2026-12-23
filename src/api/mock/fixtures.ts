import type {
  Archive,
  BambuddyVersion,
  LibraryFile,
  LibraryFolder,
  Printer,
  PrinterStatus,
  QueueBatch,
  QueueItem,
} from '../types'

// Fixture data for `npm run dev:mock`. Shapes follow a real P2S on Bambuddy
// 1.4.0. Only the fields the UI reads are filled in, hence the casts.
//
// Add `?scenario=` idle, plate, failed, offline, farmloop-off, slice-fail,
// plate-uncalibrated, drying, dry-blocked, dry-pullout, makerworld-signed-out,
// size-unreadable or plate-check-off to the URL to see other states.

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
    // Bambuddy's camera check before each print (the "plate not clear" notification).
    plate_detection_enabled:
      new URLSearchParams(window.location.search).get('scenario') !== 'plate-check-off',
  } as unknown as Printer,
]

const tray = (
  id: number,
  type: string,
  color: string,
  remain: number,
  subBrand = '',
  temps: { nozzle?: [number, number]; dry?: [number, number] } = {},
) => ({
  id,
  tray_type: type,
  tray_color: color,
  tray_sub_brands: subBrand,
  remain,
  exists: type !== '',
  // Strings, as Bambuddy's WebSocket sends these (REST sends numbers).
  nozzle_temp_min: temps.nozzle ? String(temps.nozzle[0]) : null,
  nozzle_temp_max: temps.nozzle ? String(temps.nozzle[1]) : null,
  drying_temp: temps.dry ? String(temps.dry[0]) : null,
  drying_time: temps.dry ? String(temps.dry[1]) : null,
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
      temp: 25.1,
      is_ams_ht: false,
      ams_type: 3,
      module_type: 'n3f',
      dry_time: 0,
      dry_countdown_stalled: false,
      dry_status: 0,
      dry_sf_reason: [],
      dry_filament: null,
      dry_target_temp: null,
      dry_duration_hours: null,
      tray: [
        tray(0, 'PLA', 'D02727FF', 92, 'PLA Silk+', { nozzle: [190, 240], dry: [55, 8] }),
        tray(1, 'PETG', '161616FF', -1, '', { nozzle: [220, 270], dry: [0, 0] }),
        tray(2, 'PLA', 'FEC600FF', 18, 'PLA Basic', { nozzle: [190, 230], dry: [55, 8] }),
        tray(3, '', '00000000', -1),
      ],
    },
  ],
  vt_tray: [tray(254, 'TPU', '161616FF', 0, '', { nozzle: [200, 250] })],
  tray_now: 2,
  ams_status_main: 0,
  ams_filament_backup: true,
  // A P2S on firmware 01.03 dries from the app, printing or not.
  supports_drying: true,
  supports_drying_while_printing: true,
  drying_screen_only: false,
} as unknown as PrinterStatus

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

/** Every queue item, active and finished. Mutable: mock commands change it. */
export const mockQueue = (
  [
    // [id, status, position, name, minutes, FarmLoop, extra]
    [23, 'printing', 3, 'Benchy', 40, true, { archive_id: 2, filament_color: '#FEC600' }],
    [30, 'pending', 4, 'Cable clips', 71, true, { batch_id: 7, waiting_reason: 'Busy: P2S' }],
    [31, 'pending', 5, 'Cable clips', 71, true, { batch_id: 7, waiting_reason: 'Busy: P2S' }],
    [32, 'pending', 6, 'Cable clips', 71, true, { batch_id: 7, waiting_reason: 'Busy: P2S' }],
    // These two fail the FarmLoop checks (mock/printSize.ts), so turning it on is refused.
    [
      33,
      'pending',
      7,
      'Phone stand',
      95,
      false,
      { manual_start: true, library_file_id: 40, plate_id: 1 },
    ],
    [
      34,
      'pending',
      8,
      'Hinge test',
      22,
      false,
      { waiting_reason: 'Busy: P2S', library_file_id: 41 },
    ],
    [21, 'completed', 2, 'Cable clips', 71, true, { batch_id: 7, completed_at: minutesAgo(90) }],
    [20, 'completed', 1, 'Cable clips', 71, true, { batch_id: 7, completed_at: minutesAgo(170) }],
    [
      19,
      'failed',
      0,
      'Spool holder',
      180,
      false,
      { completed_at: minutesAgo(60 * 26), error_message: 'Spaghetti detected' },
    ],
    [18, 'cancelled', 0, 'Calibration cube', 15, false, { completed_at: minutesAgo(60 * 50) }],
  ] as const
).map(([id, status, position, name, minutes, farmLoop, extra]) => ({
  id,
  printer_id: 1,
  status,
  position,
  archive_id: null,
  library_file_id: id + 100,
  archive_name: null,
  library_file_name: `${name}.gcode.3mf`,
  print_time_seconds: minutes * 60,
  filament_type: 'PLA',
  filament_color: '#D02727',
  gcode_injection: farmLoop,
  clears_plate: farmLoop,
  require_previous_success: farmLoop,
  manual_start: false,
  waiting_reason: null,
  batch_id: null,
  error_message: null,
  completed_at: null,
  ...extra,
})) as unknown as QueueItem[]

export const mockBatches = [
  { id: 7, name: 'Cable clips ×5', quantity: 5, status: 'active', completed_count: 2 },
] as unknown as QueueBatch[]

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
    Object.assign(mockQueue[0], { status: 'completed', completed_at: minutesAgo(42) })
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
  if (scenario === 'failed') {
    // The last print failed: Bambuddy skipped the jobs that needed it to succeed.
    finished()
    Object.assign(status, { state: 'FAILED', awaiting_plate_clear: true })
    Object.assign(mockQueue[0], { status: 'failed', error_message: 'Spaghetti detected' })
    Object.assign(mockArchives[0], { status: 'failed', failure_reason: 'Spaghetti detected' })
    for (const item of mockQueue.slice(1, 4)) {
      Object.assign(item, {
        status: 'skipped',
        error_message: 'Previous print failed or was aborted',
        completed_at: minutesAgo(5),
      })
    }
  }
  if (scenario === 'offline') {
    finished()
    status.connected = false
  }
}

applyScenario(new URLSearchParams(window.location.search).get('scenario'))

// ---- Library (Phase 3) --------------------------------------------------------

export const plate = (
  index: number,
  name: string,
  minutes: number,
  bedType: string | null = null,
) => ({
  index,
  name,
  has_thumbnail: true,
  thumbnail_url: null,
  objects: [name],
  print_time_seconds: minutes * 60,
  filament_used_grams: minutes / 3,
  bed_type: bedType,
})
export const slot = (
  slot_id: number,
  type: string,
  color: string,
  grams: number,
  tray_info_idx = '',
) => ({
  slot_id,
  type,
  color,
  used_grams: grams,
  tray_info_idx,
})

export interface MockLibraryEntry {
  file: LibraryFile
  plates: ReturnType<typeof plate>[]
  /** Filament slots per plate index. */
  filaments: Record<number, ReturnType<typeof slot>[]>
  /** An unsliced Bambu Studio project's own printer and process presets. */
  embedded?: { printer: string; process: string }
}

export const libraryEntry = (
  id: number,
  filename: string,
  fileType: string,
  minutes: number,
  extra: Partial<LibraryFile>,
  plates: ReturnType<typeof plate>[],
  filaments: Record<number, ReturnType<typeof slot>[]>,
): MockLibraryEntry => ({
  file: {
    id,
    filename,
    file_type: fileType,
    folder_id: null,
    print_name: null,
    print_time_seconds: minutes * 60,
    filament_used_grams: minutes / 3,
    file_size: minutes * 41_000,
    sliced_for_model: fileType === 'gcode.3mf' ? 'P2S' : null,
    print_count: 0,
    created_at: minutesAgo(minutes * 10).replace('Z', ''),
    clears_plate: false,
    thumbnail_path: 'mock',
    ...extra,
  } as unknown as LibraryFile,
  plates,
  filaments,
})

/** Mutable: uploads add to it. */
export const mockLibrary: MockLibraryEntry[] = [
  // Asks for white PLA Basic; the AMS has yellow PLA Basic, so "different colour" (like the real P2S).
  libraryEntry(
    3,
    'Benchy.gcode.3mf',
    'gcode.3mf',
    40,
    { print_count: 5 },
    [plate(1, 'Benchy', 40)],
    {
      1: [slot(1, 'PLA', '#FFFFFF', 11.7, 'GFA00')],
    },
  ),
  libraryEntry(
    22,
    'Cable clips.gcode.3mf',
    'gcode.3mf',
    71,
    { print_count: 2 },
    [plate(1, 'Clips', 71)],
    {
      1: [slot(1, 'PLA', '#D02727', 24, 'GFA06')],
    },
  ),
  libraryEntry(
    40,
    'Phone stand.gcode.3mf',
    'gcode.3mf',
    95,
    {},
    [plate(1, 'Stand', 70), plate(2, 'Feet', 25)],
    {
      1: [slot(1, 'PLA', '#FEC600', 30, 'GFA00'), slot(2, 'PETG', '#161616', 8)],
      2: [slot(2, 'PETG', '#161616', 6)],
    },
  ),
  libraryEntry(
    41,
    'Hinge test.gcode.3mf',
    'gcode.3mf',
    22,
    { sliced_for_model: 'X1C' },
    [plate(1, 'Hinge', 22)],
    {
      1: [slot(1, 'ABS', '#FFFFFF', 7)],
    },
  ),
  libraryEntry(19, 'Release test tile.stl', 'stl', 18, {}, [], {}),
  {
    ...libraryEntry(
      9,
      'Desk organiser.3mf',
      '3mf',
      300,
      { folder_id: 1 },
      [plate(1, 'Organiser', 300, 'Textured PEI Plate')],
      { 1: [slot(1, 'PLA', '#D02727', 100, 'GFA00')] },
    ),
    embedded: { printer: 'Bambu Lab P2S 0.4 nozzle', process: '0.20mm Standard @BBL P2S' },
  },
  libraryEntry(
    10,
    'Spool holder.gcode.3mf',
    'gcode.3mf',
    180,
    { folder_id: 1, print_count: 1 },
    [plate(1, 'Holder', 180)],
    {
      1: [slot(1, 'PETG', '#161616', 60)],
    },
  ),
]

/** Mutable: new folders are added to it. `file_count` is worked out when listed. */
export const mockFolders = [
  {
    id: 1,
    name: 'MakerWorld',
    parent_id: null,
    file_count: 0,
    children: [{ id: 2, name: 'Gifts', parent_id: 1, file_count: 0, children: [] }],
  },
] as unknown as LibraryFolder[]

/** GET /settings/: only the two FarmLoop fields; Bambuddy sends many more. */
export const mockSettings = {
  require_plate_clear: true,
  gcode_snippets: JSON.stringify({
    P2S: { start_gcode: '', end_gcode: '; FarmLoop push-off\nG1 Y250 F3000' },
  }),
}

if (new URLSearchParams(window.location.search).get('scenario') === 'farmloop-off') {
  mockSettings.require_plate_clear = false
  mockSettings.gcode_snippets = '{}'
}

// ---- AMS tab -----------------------------------------------------------------

/** GET /printers/1/ams-labels. */
export const mockAmsLabels: Record<string, string> = {}

/** GET /printers/1/inventory-remain: spools bound to A1 and A3 (not the PETG). */
export const mockInventoryRemain = {
  inventory_remain_g: { '0': 920, '2': 176.4 },
  slot_materials: [
    {
      ams_id: 0,
      tray_id: 0,
      global_tray_id: 0,
      remaining_g: 920,
      spool: { brand: 'Bambu Lab', material: 'PLA', subtype: 'Silk+', color_name: 'Candy Red' },
    },
    {
      ams_id: 0,
      tray_id: 2,
      global_tray_id: 2,
      remaining_g: 176.4,
      spool: {
        brand: 'Bambu Lab',
        material: 'PLA',
        subtype: 'Basic',
        color_name: 'Sunflower Yellow',
      },
    },
  ],
}

/**
 * `?scenario=drying`: the AMS drying, a little humid, changing filament, and
 * named in Bambuddy.
 */
if (new URLSearchParams(window.location.search).get('scenario') === 'drying') {
  const unit = (mockStatus as unknown as { ams: Record<string, unknown>[] }).ams[0]
  Object.assign(unit, {
    humidity: 48,
    temp: 41.5,
    dry_time: 192,
    dry_filament: 'PLA',
    dry_target_temp: 55,
  })
  Object.assign(mockStatus, { ams_status_main: 1, tray_now: 255, ams_filament_backup: false })
  mockAmsLabels['0'] = 'Workshop'
}

/** `?scenario=dry-blocked`: the AMS refuses to dry, filament in its outlet. */
if (new URLSearchParams(window.location.search).get('scenario') === 'dry-blocked') {
  const unit = (mockStatus as unknown as { ams: Record<string, unknown>[] }).ams[0]
  unit.dry_sf_reason = [3]
}

/**
 * `?scenario=dry-pullout`: PETG and TPU for AMS. Bambu's setting for them is
 * 65 °C, but the TPU softens in the AMS inlet above 45 °C.
 */
if (new URLSearchParams(window.location.search).get('scenario') === 'dry-pullout') {
  const unit = (mockStatus as unknown as { ams: { tray: unknown[] }[] }).ams[0]
  unit.tray = [
    tray(0, 'PETG', '161616FF', 80, 'PETG HF', { nozzle: [230, 260], dry: [65, 8] }),
    tray(1, 'PETG', 'FFFFFFFF', 55, 'PETG HF', { nozzle: [230, 260], dry: [65, 8] }),
    tray(2, '', '00000000', -1),
    tray(3, 'TPU-AMS', '0A2989FF', 100, 'TPU for AMS', { nozzle: [220, 240], dry: [65, 12] }),
  ]
  Object.assign(mockStatus, { tray_now: 0 })
}

/**
 * Drying settings per material as Bambuddy's plan has them for an AMS 2 Pro:
 * Bambu's temperature and hours, and the heat it takes before the filament
 * softens in the AMS inlet. TPU for AMS can't be fully dried in it.
 */
export const mockDryingTable: Record<
  string,
  { name: string; temp: number; hours: number; inletLimit: number; full: boolean }
> = {
  PLA: { name: 'Bambu PLA Basic', temp: 45, hours: 12, inletLimit: 45, full: true },
  PETG: { name: 'Generic PETG', temp: 65, hours: 12, inletLimit: 75, full: true },
  'TPU-AMS': { name: 'Bambu TPU for AMS', temp: 65, hours: 12, inletLimit: 45, full: false },
}

// ---- MakerWorld --------------------------------------------------------------------

const mwImage = (name: string) => `https://makerworld.bblmw.com/makerworld/model/mock/${name}.jpg`

/** POST /makerworld/resolve for any model link: MakerWorld's JSON, trimmed to what's read. */
export function mockMakerWorldModel(modelId: number, profileId: number | null) {
  return {
    model_id: modelId,
    profile_id: profileId,
    design: {
      id: modelId,
      title: 'Articulated Dragon',
      coverUrl: mwImage('cover'),
      designCreator: { name: 'MockMaker' },
      license: 'BY-NC',
    },
    instances: [
      {
        id: 5001,
        profileId: 9001,
        title: '0.2 mm, one colour',
        cover: mwImage('plate1'),
        materialCnt: 1,
        needAms: false,
        compatibility: { devProductName: 'P2S' },
      },
      {
        id: 5002,
        profileId: 9002,
        title: 'Four-colour dragon',
        cover: mwImage('plate2'),
        materialCnt: 4,
        needAms: true,
        compatibility: { devProductName: 'X1C' },
        otherCompatibility: [{ devProductName: 'P1S' }],
      },
    ],
    already_imported_library_ids: [] as number[],
  }
}

/** GET /makerworld/status. `?scenario=makerworld-signed-out`: Bambuddy can't download. */
export const mockMakerWorldStatus =
  new URLSearchParams(window.location.search).get('scenario') === 'makerworld-signed-out'
    ? { has_cloud_token: false, can_download: false, sign_in_expired: false }
    : { has_cloud_token: true, can_download: true, sign_in_expired: false }

// ---- Slicer presets (Phase 4): a small slice of Bambu's standard set --------------

const P2S = 'Bambu Lab P2S 0.4 nozzle'
const X1C = 'Bambu Lab X1 Carbon 0.4 nozzle'
const preset = (name: string, compatible: string[] | null = [P2S], filamentType?: string) => ({
  id: name,
  name,
  source: 'standard' as const,
  filament_type: filamentType ?? null,
  filament_colour: null,
  compatible_printers: compatible,
  inherits: null,
})
const emptyTier = { printer: [], process: [], filament: [] }

export const mockPresets = {
  local: emptyTier,
  orca_cloud: emptyTier,
  cloud: emptyTier,
  standard: {
    printer: [preset(P2S, null), preset('Bambu Lab P2S 0.2 nozzle', null), preset(X1C, null)],
    process: [
      preset('0.08mm High Quality @BBL P2S'),
      preset('0.20mm High Quality @BBL P2S'),
      preset('0.20mm Standard @BBL P2S'),
      preset('0.28mm Extra Draft @BBL P2S'),
      preset('0.20mm Standard @BBL X1C', [X1C]),
    ],
    filament: [
      preset('Bambu ABS @BBL P2S', [P2S], 'ABS'),
      preset('Bambu PLA Basic @BBL P2S', [P2S], 'PLA'),
      preset('Bambu PLA Silk+ @BBL P2S', [P2S], 'PLA'),
      preset('Generic PETG @BBL P2S', [P2S], 'PETG'),
      preset('Bambu TPU for AMS @BBL P2S', [P2S], 'TPU-AMS'),
      preset('Bambu PLA Basic @BBL X1C', [X1C], 'PLA'),
    ],
  },
  cloud_status: 'not_authenticated',
  orca_cloud_status: 'not_authenticated',
  stock_aliases: {},
}

export const mockPrinterModels = { 'Bambu Lab P2S': 'P2S', 'Bambu Lab X1 Carbon': 'X1C' }

const mockScenario = new URLSearchParams(window.location.search).get('scenario')
/** `?scenario=slice-fail`: slicing fails, to show the error. */
export const mockSliceFails = mockScenario === 'slice-fail'
/** `?scenario=plate-uncalibrated`: the camera plate check isn't set up. */
export const mockPlateCalibrated = mockScenario !== 'plate-uncalibrated'
