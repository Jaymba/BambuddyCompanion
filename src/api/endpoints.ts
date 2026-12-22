import { parseDryingPresets } from '../lib/drying'
import { api } from './client'
import type {
  AmsLabels,
  AmsSettings,
  Archive,
  BambuddyVersion,
  DryingPlan,
  InventoryRemain,
  FarmLoopSettings,
  FilamentRequirementsResponse,
  LibraryFile,
  LibraryFileDetail,
  LibraryFolder,
  MakerWorldImportRequest,
  MakerWorldImportResult,
  MakerWorldModel,
  MakerWorldRecentImport,
  MakerWorldStatus,
  PlateCheckResult,
  PlatesResponse,
  Printer,
  PrinterStatus,
  QueueBatch,
  QueueHistoryPage,
  QueueItem,
  QueueItemCreate,
  QueueItemUpdate,
  SliceJob,
  SliceJobAccepted,
  SlicerPresets,
  SliceRequest,
  SpeedLevel,
  UploadedFile,
} from './types'

// ---- Reading ---------------------------------------------------------------

export const getVersion = () => api.get<BambuddyVersion>('/updates/version')

export const getPrinters = () => api.get<Printer[]>('/printers/')

export const getPrinterStatus = (printerId: number) =>
  api.get<PrinterStatus>(`/printers/${printerId}/status`)

/** Pending and printing items on every printer, in queue order (one order across printers). */
export const getActiveQueue = () => api.get<QueueItem[]>('/queue/', { status: 'pending,printing' })

/** Finished, failed, skipped and cancelled jobs, newest first. */
export const getQueueHistory = (
  params: { offset?: number; limit?: number; status?: string; printer_id?: number } = {},
) => api.get<QueueHistoryPage>('/queue/history', params)

export const getQueueBatches = () => api.get<QueueBatch[]>('/queue/batches')

/** The latest archived print of every printer (the current one while printing). */
export const getLastArchives = () => api.get<Archive[]>('/archives/last-per-printer')

/**
 * One full-quality camera frame (JPEG, about 2.5 s to capture on a P2S).
 * Fetched rather than set as an <img src>, so a Cloudflare sign-in page is
 * caught like any other API call and each refresh is swapped in only once it
 * has fully loaded. `t` keeps any cache from answering.
 */
export const getCameraSnapshot = (printerId: number, signal?: AbortSignal) =>
  api.get<Blob>(`/printers/${printerId}/camera/snapshot`, { t: Date.now() }, signal)

// ---- Printer actions (PLAN §5.1) --------------------------------------------

export const pausePrint = (printerId: number) => api.post(`/printers/${printerId}/print/pause`)

export const resumePrint = (printerId: number) => api.post(`/printers/${printerId}/print/resume`)

/** Stops whatever is printing. For a queue job, stopQueueItem closes its queue record too. */
export const stopPrint = (printerId: number) => api.post(`/printers/${printerId}/print/stop`)

/** Releases the scheduler's plate-clear gate. 400 when the printer isn't waiting. */
export const clearPlate = (printerId: number) => api.post(`/printers/${printerId}/clear-plate`)

export const setChamberLight = (printerId: number, on: boolean) =>
  api.post(`/printers/${printerId}/chamber-light`, undefined, { on })

/** Speed preset for the print under way. The printer takes it within a few seconds. */
export const setPrintSpeed = (printerId: number, level: SpeedLevel) =>
  api.post(`/printers/${printerId}/print-speed`, undefined, { mode: level })

// ---- AMS drying ---------------------------------------------------------------

/** What Bambuddy suggests drying this AMS at, for the spools in it now. */
export const getDryingPlan = (printerId: number, amsId: number) =>
  api.get<DryingPlan>(`/printers/${printerId}/ams/${amsId}/drying-plan`)

/**
 * Starts a drying cycle. 409 with the AMS's reason when it won't (filament in
 * the outlet, no power); 400 when the printer can only dry from its screen.
 */
export const startDrying = (
  printerId: number,
  options: { amsId: number; temp: number; hours: number; filament: string; rotateTray: boolean },
) =>
  api.post(`/printers/${printerId}/drying/start`, undefined, {
    ams_id: options.amsId,
    temp: options.temp,
    duration: options.hours,
    filament: options.filament,
    rotate_tray: options.rotateTray,
  })

export const stopDrying = (printerId: number, amsId: number) =>
  api.post(`/printers/${printerId}/drying/stop`, undefined, { ams_id: amsId })

/**
 * Asks Bambuddy to end the printer's shared camera stream. It skips this while
 * any viewer is still attached and says so with `skipped: true`.
 */
export const postCameraStop = (printerId: number) =>
  api.post<{ stopped?: number; skipped?: boolean }>(`/printers/${printerId}/camera/stop`)

// ---- Queue actions (PLAN §5.3) ----------------------------------------------

/** Same change to one or several items (several go through Bambuddy's bulk update). */
export function updateQueueItems(itemIds: number[], changes: QueueItemUpdate) {
  if (itemIds.length === 1) return api.patch<QueueItem>(`/queue/${itemIds[0]}`, changes)
  return api.patch('/queue/bulk', { item_ids: itemIds, ...changes })
}

/** New positions for pending items. Positions are one order across all printers. */
export const reorderQueue = (items: { id: number; position: number }[]) =>
  api.post('/queue/reorder', { items })

/**
 * Releases a held ("manual start") item to the scheduler. 409 with a
 * `code` of `insufficient_filament` or `unmatched_filament` when the loaded
 * filament won't do; send `skipFilamentCheck` to start anyway.
 */
export const startQueueItem = (itemId: number, skipFilamentCheck = false) =>
  api.post<QueueItem>(`/queue/${itemId}/start`, undefined, {
    skip_filament_check: skipFilamentCheck || undefined,
  })

/** Cuts short a job's preheat or heat soak. 409 when it isn't heating. */
export const skipQueuePreheat = (itemId: number) => api.post(`/queue/${itemId}/start-now`)

export const cancelQueueItem = (itemId: number) => api.post(`/queue/${itemId}/cancel`)

/** Stops a printing queue job and marks it cancelled. */
export const stopQueueItem = (itemId: number) => api.post(`/queue/${itemId}/stop`)

export const deleteQueueItem = (itemId: number) => api.delete(`/queue/${itemId}`)

/**
 * After a failed print, Bambuddy skips the printer's jobs that need a
 * successful previous print. This puts them back and clears that gate.
 */
export const resumePrinterQueue = (printerId: number) =>
  api.post<{ acknowledged?: number; restored?: number }>(`/queue/printer/${printerId}/resume`)

// ---- Library and new prints (PLAN §5.4, §5.5) --------------------------------

/** Every library file in every folder (`include_root=false` without a folder means all). */
export const getLibraryFiles = () =>
  api.get<LibraryFile[]>('/library/files', { include_root: false })

export const getLibraryFolders = () => api.get<LibraryFolder[]>('/library/folders')

export const getLibraryPlates = (fileId: number) =>
  api.get<PlatesResponse>(`/library/files/${fileId}/plates`)

/** The filament slots one plate uses (all plates when `plateId` is null). */
export const getFilamentRequirements = (fileId: number, plateId: number | null) =>
  api.get<FilamentRequirementsResponse>(`/library/files/${fileId}/filament-requirements`, {
    plate_id: plateId,
  })

/**
 * The two settings FarmLoop depends on. GET /settings/ returns all of
 * Bambuddy's settings; only these two are kept.
 */
export async function getFarmLoopSettings(): Promise<FarmLoopSettings> {
  const all = await api.get<{ require_plate_clear?: boolean; gcode_snippets?: string | null }>(
    '/settings/',
  )
  const endGcodeByModel: Record<string, string> = {}
  try {
    const snippets = JSON.parse(all.gcode_snippets || '{}') as Record<
      string,
      { end_gcode?: string }
    >
    for (const [model, snippet] of Object.entries(snippets)) {
      endGcodeByModel[model] = snippet?.end_gcode ?? ''
    }
  } catch {
    // Unreadable snippets: treated as none, so the app warns.
  }
  return { requirePlateClear: all.require_plate_clear === true, endGcodeByModel }
}

/**
 * The AMS settings the app uses, from the same GET /settings/: Bambuddy's
 * humidity and temperature thresholds (its UI's defaults when unset) and its
 * drying material table.
 */
export async function getAmsSettings(): Promise<AmsSettings> {
  const all = await api.get<Record<string, unknown>>('/settings/')
  const read = (key: string, fallback: number) => Number(all[key]) || fallback
  return {
    thresholds: {
      humidityGood: read('ams_humidity_good', 40),
      humidityFair: read('ams_humidity_fair', 60),
      tempGood: read('ams_temp_good', 28),
      tempFair: read('ams_temp_fair', 35),
    },
    dryingPresets: parseDryingPresets(all.drying_presets),
  }
}

export const getAmsLabels = (printerId: number) =>
  api.get<AmsLabels>(`/printers/${printerId}/ams-labels`)

export const getInventoryRemain = (printerId: number) =>
  api.get<InventoryRemain>(`/printers/${printerId}/inventory-remain`)

/** Uploads a file into a library folder (the top level for null). Bambuddy works out whether it's sliced. */
export const uploadLibraryFile = (
  file: File,
  onProgress: (fraction: number) => void,
  folderId: number | null = null,
) => api.upload<UploadedFile>('/library/files', file, { folder_id: folderId }, onProgress)

/** One file with everything Bambuddy knows about it, notes and last print included. */
export const getLibraryFile = (fileId: number) =>
  api.get<LibraryFileDetail>(`/library/files/${fileId}`)

/** Renames a file (the file name; the print name inside a 3MF stays). */
export const renameLibraryFile = (fileId: number, filename: string) =>
  api.put<LibraryFileDetail>(`/library/files/${fileId}`, { filename })

/** Moves files into a folder, or to the top level with null. */
export const moveLibraryFiles = (fileIds: number[], folderId: number | null) =>
  api.post('/library/files/move', { file_ids: fileIds, folder_id: folderId })

/** Moves a file to Bambuddy's trash, where it can be restored. External-folder files are only forgotten. */
export const deleteLibraryFile = (fileId: number) =>
  api.delete<{ trashed?: boolean }>(`/library/files/${fileId}`)

export const createLibraryFolder = (name: string, parentId: number | null) =>
  api.post<LibraryFolder>('/library/folders', { name, parent_id: parentId })

/** Queues a print. With quantity > 1, Bambuddy makes a batch of that many copies. */
export const createQueueItem = (body: QueueItemCreate) => api.post<QueueItem>('/queue/', body)

// ---- Slicing and plate check (PLAN §5.2, §5.4, Phase 4) -------------------------

/** All slicer presets in four tiers. Slow the first time (~4 s on a P2S install), so cached. */
export const getSlicerPresets = () => api.get<SlicerPresets>('/slicer/presets')

/** "Bambu Lab X1 Carbon" → "X1C", for matching preset names to printers. */
export const getSlicerPrinterModels = () =>
  api.get<Record<string, string>>('/slicer/printer-models')

/** Every slot of the project, not just the ones a plate uses: slicing needs a preset for each. */
export const getProjectFilamentSlots = (fileId: number, plateId: number | null) =>
  api.get<FilamentRequirementsResponse>(`/library/files/${fileId}/filament-requirements`, {
    plate_id: plateId,
    full_slots: true,
  })

export const startSlice = (fileId: number, body: SliceRequest) =>
  api.post<SliceJobAccepted>(`/library/files/${fileId}/slice`, body)

export const getSliceJob = (jobId: number) => api.get<SliceJob>(`/slice-jobs/${jobId}`)

// ---- MakerWorld (Bambuddy's importer) -------------------------------------------

/** Whether Bambuddy can download: it needs to be signed in to Bambu Cloud. */
export const getMakerWorldStatus = () => api.get<MakerWorldStatus>('/makerworld/status')

/** Looks up a MakerWorld model link: the model and its print profiles. Downloads nothing. */
export const resolveMakerWorld = (url: string) =>
  api.post<MakerWorldModel>('/makerworld/resolve', { url })

/**
 * Downloads one print profile's 3MF into the library (Bambuddy's MakerWorld
 * folder when `folder_id` is null). A profile imported before isn't
 * downloaded again: the existing file comes back with `was_existing`.
 */
export const importMakerWorld = (body: MakerWorldImportRequest) =>
  api.post<MakerWorldImportResult>('/makerworld/import', body)

/** The latest imports, to mark profiles that are already in the library. */
export const getMakerWorldRecentImports = () =>
  api.get<MakerWorldRecentImport[]>('/makerworld/recent-imports', { limit: 50 })

/** Compares a fresh camera frame with Bambuddy's empty-plate references. Advisory only. */
export const checkPlate = (printerId: number, plateType: string | null) =>
  api.get<PlateCheckResult>(`/printers/${printerId}/camera/check-plate`, {
    plate_type: plateType,
    include_debug_image: true,
  })
