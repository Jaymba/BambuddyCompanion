// Friendly names for the generated Bambuddy types (src/api/schema.d.ts).
// Regenerate the schema with `npm run gen:api` after updating Bambuddy.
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

/** A print in Bambuddy's archive, from GET /archives/last-per-printer. */
export type Archive = Schemas['ArchiveResponse']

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
