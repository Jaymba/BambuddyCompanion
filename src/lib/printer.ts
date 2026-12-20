import type { PrinterStatus } from '../api/types'

const ACTIVE_STATES = new Set(['RUNNING', 'PAUSE', 'PREPARE', 'SLICING'])

/** Whether the printer has a job on the go (printing, paused or getting ready). */
export function isPrinting(status: PrinterStatus): boolean {
  return status.connected && ACTIVE_STATES.has(status.state ?? '')
}
