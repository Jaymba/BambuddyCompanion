// Mock mode's answers to commands: they change the local fixtures, roughly as
// Bambuddy would, so every button can be tried. Nothing leaves the browser.
import { ApiError } from '../errors'
import type { HttpMethod, RequestOptions } from '../transport'
import type { LibraryFile, QueueItem, QueueItemCreate } from '../types'
import {
  libraryEntry,
  mockBatches,
  mockDryingTable,
  mockFolders,
  mockLibrary,
  mockMakerWorldModel,
  mockMakerWorldStatus,
  mockPlateCalibrated,
  mockPresets,
  mockPrinterModels,
  mockQueue,
  mockSettings,
  mockSliceFails,
  mockStatus,
  plate,
  slot,
} from './fixtures'

type Status = Record<string, unknown>
const status = mockStatus as unknown as Status
const PREVIOUS_FAILED = 'Previous print failed or was aborted'

const now = () => new Date().toISOString()
const fail = (code: number, message: string, detail?: unknown): never => {
  throw new ApiError(code, message, detail ?? { detail: message })
}

function findItem(id: number): QueueItem {
  return mockQueue.find((item) => item.id === id) ?? fail(404, 'Queue item not found')
}

function finishCurrent(result: 'completed' | 'cancelled' | 'failed'): void {
  const current = mockQueue.find((item) => item.status === 'printing')
  if (current) Object.assign(current, { status: result, completed_at: now() })
}

/** What the scheduler does after "Plate is clear": start the next job that isn't held. */
function startNextJob(): void {
  const next = mockQueue
    .filter((item) => item.status === 'pending' && !item.manual_start)
    .sort((a, b) => a.position - b.position)[0]
  if (!next) return
  Object.assign(next, { status: 'printing', waiting_reason: null })
  Object.assign(status, {
    state: 'RUNNING',
    progress: 0,
    layer_num: 0,
    subtask_name: next.library_file_name?.replace(/\.gcode\.3mf$/, ''),
    remaining_time: Math.round((next.print_time_seconds ?? 0) / 60),
  })
}

/** Answers a mock command, or returns undefined if it isn't one we know. */
export function handleMockCommand(
  method: HttpMethod,
  path: string,
  options: RequestOptions = {},
): unknown {
  const body = (options.body ?? {}) as Record<string, unknown>
  const query = options.query ?? {}
  let match: RegExpMatchArray | null

  if ((match = path.match(/^\/printers\/\d+\/print\/(pause|resume|stop)$/))) {
    const action = match[1]
    if (action === 'pause') {
      if (status.state !== 'RUNNING') fail(400, 'Nothing to pause')
      status.state = 'PAUSE'
    } else if (action === 'resume') {
      if (status.state !== 'PAUSE') fail(400, 'Nothing to resume')
      status.state = 'RUNNING'
    } else {
      status.state = 'FAILED'
      status.awaiting_plate_clear = true
      finishCurrent('cancelled')
    }
    return { success: true }
  }
  if (/^\/printers\/\d+\/clear-plate$/.test(path)) {
    if (!status.awaiting_plate_clear) {
      fail(400, 'Printer is not awaiting plate-clear acknowledgment')
    }
    status.awaiting_plate_clear = false
    startNextJob()
    return { success: true }
  }
  if (/^\/printers\/\d+\/chamber-light$/.test(path)) {
    status.chamber_light = query.on === true
    return { success: true }
  }
  if (/^\/printers\/\d+\/camera\/stop$/.test(path)) return { stopped: 0 }
  if (/^\/printers\/\d+\/print-speed$/.test(path)) {
    const mode = Number(query.mode)
    if (![1, 2, 3, 4].includes(mode)) fail(422, 'mode must be 1–4')
    status.speed_level = mode
    return { success: true, message: `Print speed set to ${mode}` }
  }
  if ((match = path.match(/^\/printers\/\d+\/drying\/(start|stop)$/))) {
    return mockDrying(match[1] as 'start' | 'stop', query)
  }
  if (method === 'POST' && path === '/makerworld/resolve')
    return mockResolve(String(body.url ?? ''))
  if (method === 'POST' && path === '/makerworld/import') return mockImport(body)

  if (method === 'PATCH' && path === '/queue/bulk') {
    const { item_ids: ids, ...changes } = body as { item_ids: number[] }
    for (const id of ids) Object.assign(findItem(id), changes)
    return { updated: ids.length }
  }
  if (method === 'PATCH' && (match = path.match(/^\/queue\/(\d+)$/))) {
    return Object.assign(findItem(Number(match[1])), body)
  }
  if (method === 'DELETE' && (match = path.match(/^\/queue\/(\d+)$/))) {
    const item = findItem(Number(match[1]))
    if (item.status === 'printing') fail(400, 'Cannot delete item that is currently printing')
    mockQueue.splice(mockQueue.indexOf(item), 1)
    return { deleted: true }
  }
  if (path === '/queue/reorder') {
    for (const { id, position } of body.items as { id: number; position: number }[]) {
      const item = findItem(id)
      if (item.status === 'pending') item.position = position
    }
    return { message: 'Reordered' }
  }
  if ((match = path.match(/^\/queue\/(\d+)\/(start|start-now|cancel|stop)$/))) {
    const item = findItem(Number(match[1]))
    const action = match[2]
    if (action === 'start') {
      if (item.status !== 'pending') fail(400, 'Can only start pending items')
      // "Phone stand" pretends the loaded spool is too short, to show that prompt.
      if (item.id === 33 && query.skip_filament_check !== true) {
        fail(409, 'Not enough filament', { detail: { code: 'insufficient_filament', deficit: [] } })
      }
      Object.assign(item, { manual_start: false })
      return item
    }
    if (action === 'start-now') fail(409, 'This job is not preheating')
    if (action === 'cancel') {
      if (item.status !== 'pending') fail(400, `Cannot cancel item with status '${item.status}'`)
      Object.assign(item, { status: 'cancelled', completed_at: now() })
      return { message: 'Queue item cancelled' }
    }
    if (item.status !== 'printing') fail(400, 'Can only stop items that are printing')
    Object.assign(item, {
      status: 'cancelled',
      completed_at: now(),
      error_message: 'Stopped by user',
    })
    Object.assign(status, { state: 'FAILED', awaiting_plate_clear: true })
    return { message: 'Print stopped' }
  }
  if (method === 'POST' && path === '/queue/') return mockCreateQueueItem(body as QueueItemCreate)
  const libraryFile = path.match(/^\/library\/files\/(\d+)$/)
  if (libraryFile && (method === 'PUT' || method === 'DELETE')) {
    const index = mockLibrary.findIndex((e) => e.file.id === Number(libraryFile[1]))
    if (index < 0) fail(404, 'File not found')
    if (method === 'DELETE') {
      mockLibrary.splice(index, 1)
      return { status: 'success', message: 'File moved to trash', trashed: true }
    }
    const name = String(body.filename ?? '')
    if (/[<>:"/\\|?*]/.test(name)) fail(400, 'File names can\'t contain < > : " / \\ | ? *')
    Object.assign(mockLibrary[index].file, { filename: name })
    return mockLibrary[index].file
  }
  if (method === 'POST' && path === '/library/files/move') {
    for (const id of body.file_ids as number[]) {
      const entry = mockLibrary.find((e) => e.file.id === id)
      if (entry) Object.assign(entry.file, { folder_id: body.folder_id ?? null })
    }
    return { moved: (body.file_ids as number[]).length }
  }
  if (method === 'POST' && path === '/library/folders') return mockCreateFolder(body)
  const slice = path.match(/^\/library\/files\/(\d+)\/slice$/)
  if (method === 'POST' && slice) return mockStartSlice(Number(slice[1]))
  if (/^\/queue\/printer\/\d+\/resume$/.test(path)) {
    const skipped = mockQueue.filter(
      (item) => item.status === 'skipped' && item.error_message === PREVIOUS_FAILED,
    )
    for (const item of skipped) {
      Object.assign(item, { status: 'pending', error_message: null, completed_at: null })
    }
    return { acknowledged: 1, restored: skipped.length }
  }
  return undefined
}

/** GET /queue/history: finished jobs, newest first, filtered and paged like Bambuddy. */
export function mockHistory(query: RequestOptions['query'] = {}) {
  const offset = Number(query.offset ?? 0)
  const limit = Number(query.limit ?? 50)
  const items = mockQueue
    .filter((item) => !['pending', 'printing'].includes(item.status))
    .filter((item) => !query.status || item.status === query.status)
    .filter((item) => !query.printer_id || item.printer_id === Number(query.printer_id))
    .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))
  return { items: items.slice(offset, offset + limit), total: items.length, locations: [] }
}

// ---- Library and new prints (Phase 3) -------------------------------------------

/** GET answers for the library, plates, filaments and settings, or undefined. */
export function mockLibraryGet(path: string, query: RequestOptions['query'] = {}): unknown {
  if (path === '/library/files') return mockLibrary.map((entry) => entry.file)
  if (path === '/library/folders') return countFiles(mockFolders)
  const detail = path.match(/^\/library\/files\/(\d+)$/)
  if (detail) {
    const entry = mockLibrary.find((e) => e.file.id === Number(detail[1]))
    if (!entry) fail(404, 'File not found')
    return {
      ...entry!.file,
      notes: null,
      last_printed_at:
        entry!.file.print_count > 0 ? new Date(Date.now() - 86_400_000).toISOString() : null,
    }
  }
  if (path === '/settings/') return mockSettings
  const plan = path.match(/^\/printers\/\d+\/ams\/(\d+)\/drying-plan$/)
  if (plan) return mockDryingPlan(Number(plan[1]))
  if (path === '/makerworld/status') return mockMakerWorldStatus
  if (path === '/makerworld/recent-imports') return mockRecentImports()
  if (path === '/slicer/presets') return mockPresets
  if (path === '/slicer/printer-models') return mockPrinterModels
  if (/^\/printers\/\d+\/camera\/check-plate$/.test(path)) return mockPlateCheck()
  const job = path.match(/^\/slice-jobs\/(\d+)$/)
  if (job) return mockSliceJob(Number(job[1]))
  let match: RegExpMatchArray | null
  if ((match = path.match(/^\/library\/files\/(\d+)\/(plates|filament-requirements)$/))) {
    const entry = mockLibrary.find((e) => e.file.id === Number(match![1]))
    if (!entry) fail(404, 'File not found')
    if (match[2] === 'plates') {
      return {
        plates: entry!.plates,
        is_multi_plate: entry!.plates.length > 1,
        embedded_printer: entry!.embedded?.printer ?? null,
        embedded_process: entry!.embedded?.process ?? null,
      }
    }
    const plateId = query.plate_id == null ? null : Number(query.plate_id)
    const filaments =
      plateId === null
        ? [
            ...new Map(
              Object.values(entry!.filaments)
                .flat()
                .map((f) => [f.slot_id, f]),
            ).values(),
          ]
        : (entry!.filaments[plateId] ?? [])
    return { filaments }
  }
  return undefined
}

/** POST /queue/: adds `quantity` copies, as a batch when more than one. */
export function mockCreateQueueItem(body: QueueItemCreate): QueueItem {
  const entry = mockLibrary.find((e) => e.file.id === body.library_file_id)
  if (!entry) fail(404, 'Library file not found')
  const file = entry!.file
  const quantity = Math.max(1, body.quantity)
  const pending = mockQueue.filter((item) => item.status === 'pending')
  let position: number
  if (body.insert_at_top) {
    for (const item of pending) item.position += quantity
    position = Math.min(...pending.map((item) => item.position - quantity), 1_000)
  } else {
    position = Math.max(0, ...mockQueue.map((item) => item.position)) + 1
  }
  let batchId: number | null = null
  if (quantity > 1) {
    batchId = Math.max(0, ...mockBatches.map((b) => b.id)) + 1
    mockBatches.push({
      id: batchId,
      name: `${file.filename.replace(/\.gcode\.3mf$/, '')} ×${quantity}`,
      quantity,
      status: 'active',
      completed_count: 0,
    } as unknown as (typeof mockBatches)[number])
  }
  const firstId = Math.max(0, ...mockQueue.map((item) => item.id)) + 1
  const created: QueueItem[] = []
  for (let i = 0; i < quantity; i++) {
    const item = {
      ...body,
      id: firstId + i,
      status: 'pending',
      position: position + i,
      archive_id: null,
      archive_name: null,
      library_file_name: file.filename,
      print_time_seconds: file.print_time_seconds,
      filament_type: entry!.filaments[body.plate_id ?? 1]?.[0]?.type ?? null,
      filament_color: entry!.filaments[body.plate_id ?? 1]?.[0]?.color ?? null,
      waiting_reason: status.state === 'RUNNING' ? 'Busy: P2S' : null,
      batch_id: batchId,
      error_message: null,
      completed_at: null,
    } as unknown as QueueItem
    mockQueue.push(item)
    created.push(item)
  }
  return created[0]
}

/** An upload, with progress, that lands in the mock library. */
export async function mockUpload(
  file: File,
  onProgress: (fraction: number) => void,
  folderId: number | null = null,
) {
  const lower = file.name.toLowerCase()
  const fileType = lower.endsWith('.gcode.3mf')
    ? 'gcode.3mf'
    : lower.endsWith('.3mf')
      ? '3mf'
      : lower.endsWith('.stl')
        ? 'stl'
        : null
  if (!fileType) fail(400, 'Unsupported file type. Upload a .3mf, .gcode.3mf or .stl file.')
  for (let step = 1; step <= 10; step++) {
    await new Promise((resolve) => setTimeout(resolve, 120))
    onProgress(step / 10)
  }
  const id = Math.max(0, ...mockLibrary.map((e) => e.file.id)) + 1
  const name = file.name.replace(/(\.gcode)?\.3mf$|\.stl$/i, '')
  mockLibrary.push({
    file: {
      id,
      filename: file.name,
      file_type: fileType,
      folder_id: folderId,
      print_name: null,
      print_time_seconds: fileType === 'gcode.3mf' ? 1800 : null,
      filament_used_grams: null,
      sliced_for_model: fileType === 'gcode.3mf' ? 'P2S' : null,
      print_count: 0,
      created_at: new Date().toISOString().replace('Z', ''),
      clears_plate: false,
      thumbnail_path: null,
    } as unknown as LibraryFile,
    plates:
      fileType === 'gcode.3mf'
        ? [
            {
              index: 1,
              name,
              has_thumbnail: false,
              thumbnail_url: null,
              objects: [name],
              print_time_seconds: 1800,
              filament_used_grams: 10,
              bed_type: null,
            },
          ]
        : [],
    filaments:
      fileType === 'gcode.3mf'
        ? { 1: [{ slot_id: 1, type: 'PLA', color: '#D02727', used_grams: 10, tray_info_idx: '' }] }
        : {},
  })
  return {
    id,
    filename: file.name,
    file_type: fileType,
    file_size: file.size,
    thumbnail_path: null,
  }
}

// ---- Slicing and plate check (Phase 4) -------------------------------------------

const sliceJobs = new Map<number, { sourceId: number; polls: number; resultId?: number }>()

function mockStartSlice(fileId: number) {
  const entry = mockLibrary.find((e) => e.file.id === fileId)
  if (!entry) fail(404, 'File not found')
  if (!/\.(stl|3mf)$/i.test(entry!.file.filename)) fail(400, 'Source file must be STL or 3MF')
  const id = sliceJobs.size + 1
  sliceJobs.set(id, { sourceId: fileId, polls: 0 })
  return { job_id: id, status: 'pending', status_url: `/api/v1/slice-jobs/${id}` }
}

/** pending → running (with progress) → completed, one step per poll. */
function mockSliceJob(id: number) {
  const job = sliceJobs.get(id)
  if (!job) fail(404, 'Slice job not found or expired')
  job!.polls++
  const base = { job_id: id, progress: null }
  if (job!.polls === 1) return { ...base, status: 'pending' }
  if (job!.polls <= 3) {
    const first = job!.polls === 2
    return {
      ...base,
      status: 'running',
      progress: { stage: first ? 'Slicing' : 'Generating G-code', total_percent: first ? 35 : 80 },
    }
  }
  if (mockSliceFails) {
    return {
      ...base,
      status: 'failed',
      error_status: 422,
      error_detail: 'The model is too large for the build plate.',
    }
  }
  const source = mockLibrary.find((e) => e.file.id === job!.sourceId)!
  const name = source.file.filename.replace(/(\.gcode)?\.3mf$|\.stl$/i, '')
  if (job!.resultId === undefined) {
    const resultId = Math.max(0, ...mockLibrary.map((e) => e.file.id)) + 1
    const slots = source.filaments[1] ?? [
      { slot_id: 1, type: 'PLA', color: '#FEC600', used_grams: 12, tray_info_idx: 'GFA00' },
    ]
    mockLibrary.push({
      file: {
        ...source.file,
        id: resultId,
        filename: `${name}.gcode.3mf`,
        file_type: 'gcode.3mf',
        sliced_for_model: 'P2S',
        print_count: 0,
        print_time_seconds: 2700,
        created_at: new Date().toISOString().replace('Z', ''),
      },
      plates: [
        {
          index: 1,
          name,
          has_thumbnail: true,
          thumbnail_url: null,
          objects: [name],
          print_time_seconds: 2700,
          filament_used_grams: 12,
          bed_type: null,
        },
      ],
      filaments: { 1: slots },
    })
    job!.resultId = resultId
  }
  return { ...base, status: 'completed', result: { library_file_id: job!.resultId, name } }
}

function mockPlateCheck() {
  if (!mockPlateCalibrated) {
    return {
      is_empty: true,
      confidence: 0,
      difference_percent: 0,
      message: '[built-in] No calibration - please calibrate with empty plate first',
      needs_calibration: true,
      failure_reason: null,
      light_warning: false,
    }
  }
  return {
    is_empty: true,
    confidence: 0.93,
    difference_percent: 1.4,
    message: 'Plate appears empty',
    needs_calibration: false,
    failure_reason: null,
    light_warning: false,
  }
}

// ---- Library tab ------------------------------------------------------------------

type Folder = (typeof mockFolders)[number]

/** The folder tree with each folder's file count, as Bambuddy lists it. */
function countFiles(folders: Folder[]): Folder[] {
  return folders.map((folder) => ({
    ...folder,
    file_count: mockLibrary.filter((e) => e.file.folder_id === folder.id).length,
    children: countFiles(folder.children),
  }))
}

function allFolders(folders: Folder[]): Folder[] {
  return folders.flatMap((folder) => [folder, ...allFolders(folder.children)])
}

function mockCreateFolder(body: Record<string, unknown>) {
  const name = String(body.name ?? '').trim()
  if (!name) fail(400, 'Folder name is required')
  const parentId = (body.parent_id as number | null) ?? null
  const id = Math.max(0, ...allFolders(mockFolders).map((f) => f.id)) + 1
  const folder = { id, name, parent_id: parentId, file_count: 0, children: [] } as unknown as Folder
  const parent = parentId === null ? null : allFolders(mockFolders).find((f) => f.id === parentId)
  if (parentId !== null && !parent) fail(404, 'Parent folder not found')
  ;(parent ? parent.children : mockFolders).push(folder)
  return folder
}

// ---- AMS drying ---------------------------------------------------------------------

type MockUnit = {
  id: number
  module_type: string
  dry_sf_reason: number[]
  tray: { id: number; tray_type: string }[]
} & Record<string, unknown>

function findUnit(amsId: unknown): MockUnit {
  const units = (status.ams ?? []) as MockUnit[]
  return units.find((unit) => unit.id === Number(amsId)) ?? fail(404, 'AMS unit not found')
}

/** Bambuddy's checks, then the AMS reports the cycle at once (a real one takes a few seconds). */
function mockDrying(action: 'start' | 'stop', query: RequestOptions['query'] = {}) {
  const unit = findUnit(query.ams_id)
  if (action === 'stop') {
    Object.assign(unit, {
      dry_time: 0,
      dry_status: 0,
      dry_target_temp: null,
      dry_filament: null,
      dry_duration_hours: null,
    })
    return { status: 'drying_stopped', ams_id: unit.id }
  }
  const temp = Number(query.temp)
  const hours = Number(query.duration)
  if (temp < 45 || temp > 85) fail(400, 'Temperature must be 45-85°C')
  if (hours < 1 || hours > 24) fail(400, 'Duration must be 1-24 hours')
  if (unit.dry_sf_reason.includes(3)) fail(409, 'Filament is at the AMS outlet, retract it first')
  Object.assign(unit, {
    dry_time: hours * 60,
    dry_status: 2,
    dry_countdown_stalled: false,
    dry_target_temp: temp,
    dry_filament: String(query.filament || 'PLA'),
    dry_duration_hours: hours,
  })
  return { status: 'drying_started', ams_id: unit.id, temp, duration: hours }
}

/**
 * GET drying-plan, worked out from the loaded trays roughly as Bambuddy does:
 * the coolest spool sets the temperature, the longest the time, and a spool
 * that softens below that temperature has to come out of the inlet.
 */
function mockDryingPlan(amsId: number) {
  const unit = findUnit(amsId)
  const trays = unit.tray.map((tray) => {
    const row = mockDryingTable[tray.tray_type] ?? null
    return {
      slot: tray.id,
      material: tray.tray_type || null,
      filament_id: null,
      name: row?.name ?? null,
      filament: row ? tray.tray_type.split('-')[0] : null,
      source: row ? 'studio' : null,
      temp: row?.temp ?? null,
      hours: row?.hours ?? null,
      fully_dryable: row ? row.full : null,
      heat_distortion_temp: row?.inletLimit ?? null,
      opted_out: false,
      limiting: false,
      longest: false,
      assigned_not_loaded: false,
      bypass: false,
    }
  })
  const dryable = trays.filter((tray) => tray.temp !== null)
  if (dryable.length === 0) {
    return { printer_id: 1, ams_id: amsId, dryer: unit.module_type, printing: false, trays }
  }
  const temp = Math.min(...dryable.map((tray) => tray.temp as number))
  const hours = Math.max(...dryable.map((tray) => tray.hours as number))
  const inletSafe = Math.min(temp, ...dryable.map((tray) => tray.heat_distortion_temp as number))
  for (const tray of dryable) {
    tray.limiting = tray.temp === temp
    tray.longest = tray.hours === hours
  }
  const coolest = dryable.find((tray) => tray.limiting)!
  return {
    printer_id: 1,
    ams_id: amsId,
    dryer: unit.module_type,
    printing: status.state === 'RUNNING',
    dryer_slots: null,
    temp,
    hours,
    filament: coolest.filament,
    inlet_safe_temp: inletSafe,
    pull_out_slots: dryable
      .filter((tray) => (tray.heat_distortion_temp as number) < temp)
      .map((tray) => tray.slot),
    limiting_slots: dryable.filter((tray) => tray.limiting).map((tray) => tray.slot),
    longest_slots: dryable.filter((tray) => tray.longest).map((tray) => tray.slot),
    trays,
  }
}

// ---- MakerWorld ----------------------------------------------------------------------

/** Imports so far, by Bambuddy's source key `…/models/{id}#profileId-{pid}`. */
const mockImports: { sourceUrl: string; fileId: number; at: string }[] = []

/** Bambuddy's link check (services/model_providers/makerworld/url.py), then the fixture model. */
function mockResolve(url: string) {
  let parsed: URL
  try {
    parsed = new URL(url.includes('://') ? url : `https://${url}`)
  } catch {
    return fail(400, 'Could not parse URL')
  }
  const host = parsed.hostname.toLowerCase()
  if (host !== 'makerworld.com' && !host.endsWith('.makerworld.com')) {
    fail(400, `Not a MakerWorld URL (host=${host}); expected makerworld.com`)
  }
  const modelId = Number(parsed.pathname.match(/\/models\/(\d+)/)?.[1] ?? NaN)
  if (!Number.isFinite(modelId)) fail(400, 'URL does not contain a /models/{id} segment')
  if (modelId === 404) fail(404, 'Model not found')
  const profileId = Number(parsed.hash.match(/profileId[-=](\d+)/)?.[1] ?? NaN)
  const model = mockMakerWorldModel(modelId, Number.isFinite(profileId) ? profileId : null)
  model.already_imported_library_ids = mockImports
    .filter((row) => row.sourceUrl.includes(`/models/${modelId}#`))
    .map((row) => row.fileId)
  return model
}

/** POST /makerworld/import: one profile's 3MF into the library, or the copy already there. */
function mockImport(body: Record<string, unknown>) {
  if (!mockMakerWorldStatus.can_download) fail(401, 'Bambu Cloud sign-in required')
  const modelId = Number(body.model_id)
  const model = mockMakerWorldModel(modelId, null)
  const profile = model.instances.find((p) => p.profileId === body.profile_id) ?? model.instances[0]
  const sourceUrl = `https://makerworld.com/models/${modelId}#profileId-${profile.profileId}`
  const existing = mockImports.find((row) => row.sourceUrl === sourceUrl)
  const existingEntry = existing && mockLibrary.find((e) => e.file.id === existing.fileId)
  if (existingEntry) {
    return {
      library_file_id: existingEntry.file.id,
      filename: existingEntry.file.filename,
      folder_id: existingEntry.file.folder_id,
      profile_id: profile.profileId,
      was_existing: true,
    }
  }
  // Bambuddy's default: its own top-level MakerWorld folder, made on first use.
  let folderId = (body.folder_id as number | null) ?? null
  if (folderId === null) {
    const folder =
      mockFolders.find((f) => f.name === 'MakerWorld' && f.parent_id === null) ??
      (mockCreateFolder({ name: 'MakerWorld', parent_id: null }) as Folder)
    folderId = folder.id
  }
  const id = Math.max(0, ...mockLibrary.map((e) => e.file.id)) + 1
  const multi = profile.materialCnt > 1
  const filename = multi ? 'Articulated Dragon (four colours).3mf' : 'Articulated Dragon.3mf'
  mockLibrary.push({
    ...libraryEntry(
      id,
      filename,
      '3mf',
      180,
      { folder_id: folderId, created_at: now().replace('Z', '') },
      [plate(1, 'Dragon', 180, 'Textured PEI Plate')],
      {
        1: multi
          ? [
              slot(1, 'PLA', '#D02727', 20, 'GFA00'),
              slot(2, 'PLA', '#FEC600', 15, 'GFA00'),
              slot(3, 'PLA', '#161616', 10, 'GFA00'),
              slot(4, 'PLA', '#FFFFFF', 5, 'GFA00'),
            ]
          : [slot(1, 'PLA', '#FEC600', 40, 'GFA00')],
      },
    ),
    embedded: {
      printer: `Bambu Lab ${profile.compatibility.devProductName} 0.4 nozzle`,
      process: '0.20mm Standard @BBL P2S',
    },
  })
  mockImports.push({ sourceUrl, fileId: id, at: now() })
  return {
    library_file_id: id,
    filename,
    folder_id: folderId,
    profile_id: profile.profileId,
    was_existing: false,
  }
}

function mockRecentImports() {
  return mockImports
    .map((row) => ({ row, entry: mockLibrary.find((e) => e.file.id === row.fileId) }))
    .filter(({ entry }) => entry)
    .reverse()
    .map(({ row, entry }) => ({
      library_file_id: row.fileId,
      filename: entry!.file.filename,
      folder_id: entry!.file.folder_id,
      thumbnail_path: null,
      source_url: row.sourceUrl,
      created_at: row.at,
    }))
}
