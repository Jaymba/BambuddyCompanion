// Friendly names for the generated Bambuddy types (src/api/schema.d.ts).
// Regenerate the schema with `npm run gen:api` after updating Bambuddy.
import type { DryingPreset } from '../lib/drying'
import type { components } from './schema'

type Schemas = components['schemas']

/**
 * A configured printer, from GET /printers/. Bambuddy declares no response
 * model for that route; it returns this shape. With Bambuddy's login off it
 * also includes the printer's LAN `access_code`: never display, log or store it.
 */
export type Printer = Schemas['PrinterResponse']

/** Live printer state, from GET /printers/{id}/status and WebSocket updates. */
export type PrinterStatus = Schemas['PrinterStatus']
export type HmsError = Schemas['HMSErrorResponse']
export type AmsUnit = Schemas['AMSUnit']
export type AmsTray = Schemas['AMSTray']

/** A queue entry, from GET /queue/. */
export type QueueItem = Schemas['PrintQueueItemResponse']
export type QueueItemUpdate = Schemas['PrintQueueItemUpdate']
export type QueueHistoryPage = Schemas['PrintQueueHistoryResponse']
/** A multi-copy job (quantity > 1), from GET /queue/batches. */
export type QueueBatch = Schemas['PrintBatchResponse']

/** A print in Bambuddy's archive, from GET /archives/last-per-printer. */
export type Archive = Schemas['ArchiveResponse']

/** POST /queue/ body. */
export type QueueItemCreate = Schemas['PrintQueueItemCreate']

/** A library file, from GET /library/files. Printable when `file_type` is `gcode.3mf` or `gcode`. */
export type LibraryFile = Schemas['FileListResponse']
export type LibraryFolder = Schemas['FolderTreeItem']
/** GET /library/files/{id}. */
export type LibraryFileDetail = Schemas['FileResponse']
export type UploadedFile = Schemas['FileUploadResponse']

// The next three are declared without a response model in Bambuddy; shapes
// from backend/app/api/routes/library.py and checked against 1.4.0.

/** One plate of a sliced 3MF, from GET /library/files/{id}/plates. */
export interface PlateInfo {
  index: number
  name: string | null
  has_thumbnail: boolean
  thumbnail_url: string | null
  objects: string[]
  print_time_seconds: number | null
  filament_used_grams: number | null
  /** e.g. "Textured PEI Plate"; also the key for plate-check references. */
  bed_type?: string | null
}

export interface PlatesResponse {
  is_multi_plate: boolean
  plates: PlateInfo[]
  /** Printer and process presets an unsliced Bambu Studio project was set up with. */
  embedded_printer?: string | null
  embedded_process?: string | null
  /** The printer's build volume in mm, when the file records it. */
  build_volume?: { x: number; y: number; z: number } | null
}

/** A filament slot a plate prints with, from GET /library/files/{id}/filament-requirements. */
export interface FilamentRequirement {
  /** 1-based slot in the 3MF; ams_mapping position is slot_id - 1. */
  slot_id: number
  type: string
  /** "#RRGGBB", or "" when the file doesn't say. */
  color: string
  used_grams: number
  /** Bambu filament id such as "GFA00" (PLA Basic). */
  tray_info_idx?: string
  /** Which nozzle, on dual-nozzle printers. */
  nozzle_id?: number
}

export interface FilamentRequirementsResponse {
  filaments: FilamentRequirement[]
}

/**
 * The two Bambuddy settings FarmLoop depends on (PLAN §6). GET /settings/
 * returns every setting; the app reads only these.
 */
export interface FarmLoopSettings {
  /** App-wide "require plate clear". Off means Bambuddy never waits for the plate. */
  requirePlateClear: boolean
  /** End G-code per printer model, from the `gcode_snippets` JSON string. */
  endGcodeByModel: Record<string, string>
}

/** GET /updates/version. Declared without a response model, so typed here. */
export interface BambuddyVersion {
  version: string
  repo: string
}

/** Any message from /api/v1/ws. Unknown types are ignored. */
export interface SocketMessage {
  type: string
  printer_id?: number
  data?: unknown
  [key: string]: unknown
}

// ---- Slicing and plate check (Phase 4) -----------------------------------------

export type SliceRequest = Schemas['SliceRequest']
export type PresetRef = Schemas['PresetRef']
export type SlicerPreset = Schemas['UnifiedPreset']
export type SlicerPresets = Schemas['UnifiedPresetsResponse']

/** POST /library/files/{id}/slice answers 202 with this. */
export interface SliceJobAccepted {
  job_id: number
  status: SliceJobState
  status_url: string
}

export type SliceJobState = 'pending' | 'running' | 'completed' | 'failed'

/** GET /slice-jobs/{id}. Jobs live in Bambuddy's memory: a 404 means it restarted or the job expired. */
export interface SliceJob {
  job_id: number
  status: SliceJobState
  /** Live progress from the slicer, when it reports any. */
  progress: { stage?: string | null; total_percent?: number | null } | null
  result?: { library_file_id: number; name: string; print_time_seconds?: number | null }
  error_status?: number | null
  error_detail?: string | null
}

/** GET /printers/{id}/camera/check-plate. `is_empty` means nothing while `needs_calibration` is true. */
export interface PlateCheckResult {
  is_empty: boolean
  /** 0–1. */
  confidence: number
  difference_percent: number
  message: string
  needs_calibration: boolean
  failure_reason: string | null
  light_warning: boolean
  debug_image_url?: string
}

// ---- AMS tab ------------------------------------------------------------------

/** GET /printers/{id}/ams-labels: names you gave AMS units in Bambuddy, keyed by unit id. */
export type AmsLabels = Record<string, string>

/** A spool bound to an AMS slot, from Bambuddy's inventory or Spoolman. */
export interface SlotMaterial {
  ams_id: number
  tray_id: number
  global_tray_id: number
  remaining_g: number | null
  spool: {
    brand?: string | null
    material?: string | null
    subtype?: string | null
    color_name?: string | null
    rgba?: string | null
  } | null
}

/**
 * GET /printers/{id}/inventory-remain. Declared without a response model;
 * shape from backend/app/api/routes/printers.py, checked against 1.4.0.
 */
export interface InventoryRemain {
  /** Grams left, by global tray id, for loaded slots bound to a spool. */
  inventory_remain_g: Record<string, number>
  /** Every binding, loaded or not. */
  slot_materials: SlotMaterial[]
}

/** Bambuddy's AMS humidity and temperature thresholds (Settings), with its defaults. */
export interface AmsThresholds {
  humidityGood: number
  humidityFair: number
  tempGood: number
  tempFair: number
}

/** The AMS settings the app reads from GET /settings/. */
export interface AmsSettings {
  thresholds: AmsThresholds
  /** Bambuddy's drying material table: its built-in rows, with any you changed. */
  dryingPresets: Record<string, DryingPreset>
}

/**
 * GET /printers/{id}/ams/{ams_id}/drying-plan: what Bambuddy would dry this
 * AMS at for the spools in it (the same plan its auto-drying uses).
 */
export type DryingPlan = Schemas['DryingPlanResponse']
export type DryingPlanTray = Schemas['DryingPlanTray']

/** Print speed presets: 1 Silent, 2 Standard, 3 Sport, 4 Ludicrous. */
export type SpeedLevel = 1 | 2 | 3 | 4

// ---- MakerWorld import ------------------------------------------------------------

/** GET /makerworld/status: whether Bambuddy is signed in to Bambu Cloud, which downloads need. */
export type MakerWorldStatus = Schemas['MakerWorldStatus']
/** POST /makerworld/resolve. `design` and `instances` are MakerWorld's own JSON, passed through. */
export type MakerWorldModel = Schemas['MakerWorldResolvedModel']
export type MakerWorldImportRequest = Schemas['MakerWorldImportRequest']
export type MakerWorldImportResult = Schemas['MakerWorldImportResponse']
export type MakerWorldRecentImport = Schemas['MakerWorldRecentImport']
