import { api } from './client'
import type { BambuddyVersion, Printer, PrinterStatus } from './types'

export const getVersion = () => api.get<BambuddyVersion>('/updates/version')

export const getPrinters = () => api.get<Printer[]>('/printers/')

export const getPrinterStatus = (printerId: number) =>
  api.get<PrinterStatus>(`/printers/${printerId}/status`)
