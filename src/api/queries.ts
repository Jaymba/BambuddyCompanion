import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { QUEUE_REFRESH_FAST_MS, QUEUE_REFRESH_MS } from '../config'
import { deviceId, getPushClient } from '../lib/push'
import { PREVIOUS_FAILED_MESSAGE } from '../lib/queue'
import { useConnection } from '../state/connection'
import { ApiError } from './errors'
import {
  getNotificationConfig,
  getNotificationDevice,
  type NotificationDevice,
} from './notifications'
import { getPrintSize } from './printSize'
import { getTrainingPhotos, getTrainingStatus, type TrainingLabel } from './training'
import {
  getActiveQueue,
  getAmsLabels,
  getAmsSettings,
  getDryingPlan,
  getFarmLoopSettings,
  getFilamentRequirements,
  getInventoryRemain,
  getLibraryFile,
  getLibraryFiles,
  getLibraryFolders,
  getLibraryPlates,
  getProjectFilamentSlots,
  getSlicerPresets,
  getSlicerPrinterModels,
  getLastArchives,
  getMakerWorldRecentImports,
  getMakerWorldStatus,
  getPrinters,
  getPrinterStatus,
  getQueueBatches,
  getQueueHistory,
  getVersion,
} from './endpoints'

const HISTORY_PAGE_SIZE = 30

export const queryKeys = {
  version: ['version'] as const,
  printers: ['printers'] as const,
  printerStatusAll: ['printerStatus'] as const,
  printerStatus: (printerId: number) => ['printerStatus', printerId] as const,
  /** Everything queue-related, for invalidating after a change. */
  queueAll: ['queue'] as const,
  activeQueue: ['queue', 'active'] as const,
  queueHistory: ['queue', 'history'] as const,
  queueBatches: ['queue', 'batches'] as const,
  skippedAfterFailure: (printerId: number) => ['queue', 'skipped', printerId] as const,
  lastArchives: ['archives', 'last-per-printer'] as const,
  libraryAll: ['library'] as const,
  libraryFiles: ['library', 'files'] as const,
  libraryFolders: ['library', 'folders'] as const,
  libraryFile: (fileId: number) => ['library', 'file', fileId] as const,
  plates: (fileId: number) => ['library', 'plates', fileId] as const,
  filamentRequirements: (fileId: number, plateId: number | null) =>
    ['library', 'filament', fileId, plateId] as const,
  farmLoopSettings: ['settings', 'farmloop'] as const,
  printSize: (fileId: number, plateIndex: number | null) =>
    ['library', 'print-size', fileId, plateIndex] as const,
  slicerPresets: ['slicer', 'presets'] as const,
  slicerPrinterModels: ['slicer', 'printer-models'] as const,
  projectSlots: (fileId: number, plateId: number | null) =>
    ['library', 'project-slots', fileId, plateId] as const,
  amsSettings: ['settings', 'ams'] as const,
  amsLabels: (printerId: number) => ['ams', 'labels', printerId] as const,
  inventoryAll: ['ams', 'inventory'] as const,
  inventoryRemain: (printerId: number) => ['ams', 'inventory', printerId] as const,
  dryingPlan: (printerId: number, amsId: number) =>
    ['ams', 'drying-plan', printerId, amsId] as const,
  makerWorldStatus: ['makerworld', 'status'] as const,
  makerWorldRecent: ['makerworld', 'recent'] as const,
  /** The capture service's training photos (PLAN §7.6). */
  trainingAll: ['training'] as const,
  trainingStatus: ['training', 'status'] as const,
  trainingPhotos: (folder: TrainingLabel) => ['training', 'photos', folder] as const,
  /** Notifications (PLAN §7.7): the service's settings, and this phone's sign-up. */
  notificationsAll: ['notifications'] as const,
  notificationConfig: ['notifications', 'config'] as const,
  phoneNotifications: (serverKey: string) => ['notifications', 'phone', serverKey] as const,
}

export function useVersion() {
  return useQuery({ queryKey: queryKeys.version, queryFn: getVersion, staleTime: 5 * 60_000 })
}

export function usePrinters() {
  return useQuery({ queryKey: queryKeys.printers, queryFn: getPrinters, staleTime: 60_000 })
}

/** Snapshot over REST, kept current by WebSocket merges. Polls only while the socket is down. */
export function usePrinterStatus(printerId: number) {
  const socketLive = useConnection((s) => s.socket === 'live')
  return useQuery({
    queryKey: queryKeys.printerStatus(printerId),
    queryFn: () => getPrinterStatus(printerId),
    staleTime: 10_000,
    refetchInterval: socketLive ? false : 15_000,
  })
}

/**
 * Pending and printing items on all printers. Bambuddy sends no queue-changed
 * event, so this polls (faster while the Queue tab is open), and
 * useLiveUpdates refetches on print and queue events.
 */
export function useActiveQueue({ fast = false } = {}) {
  return useQuery({
    queryKey: queryKeys.activeQueue,
    queryFn: getActiveQueue,
    staleTime: 5_000,
    refetchInterval: fast ? QUEUE_REFRESH_FAST_MS : QUEUE_REFRESH_MS,
  })
}

/** The Done list, a page at a time. */
export function useQueueHistory() {
  return useInfiniteQuery({
    queryKey: queryKeys.queueHistory,
    queryFn: ({ pageParam }) => getQueueHistory({ offset: pageParam, limit: HISTORY_PAGE_SIZE }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) => {
      const loaded = pages.reduce((sum, page) => sum + page.items.length, 0)
      return loaded < lastPage.total ? loaded : undefined
    },
    staleTime: 30_000,
  })
}

/** Multi-copy jobs, for "2 of 5 done" on their cards. */
export function useQueueBatches({ enabled = true } = {}) {
  return useQuery({
    queryKey: queryKeys.queueBatches,
    queryFn: getQueueBatches,
    staleTime: 10_000,
    enabled,
  })
}

/** Jobs Bambuddy skipped on this printer because the previous print failed. */
export function useSkippedAfterFailure(printerId: number) {
  return useQuery({
    queryKey: queryKeys.skippedAfterFailure(printerId),
    queryFn: async () => {
      const page = await getQueueHistory({ status: 'skipped', printer_id: printerId, limit: 100 })
      return page.items.filter((item) => item.error_message === PREVIOUS_FAILED_MESSAGE)
    },
    staleTime: 15_000,
    refetchInterval: QUEUE_REFRESH_MS,
  })
}

/** Latest archived print per printer, for the idle "last print" card. */
export function useLastArchives() {
  return useQuery({
    queryKey: queryKeys.lastArchives,
    queryFn: getLastArchives,
    staleTime: 60_000,
  })
}

/** Every library file, for the file picker. */
export function useLibraryFiles() {
  return useQuery({ queryKey: queryKeys.libraryFiles, queryFn: getLibraryFiles, staleTime: 30_000 })
}

export function useLibraryFolders() {
  return useQuery({
    queryKey: queryKeys.libraryFolders,
    queryFn: getLibraryFolders,
    staleTime: 60_000,
  })
}

export function usePlates(fileId: number | null) {
  return useQuery({
    queryKey: queryKeys.plates(fileId ?? -1),
    queryFn: () => getLibraryPlates(fileId as number),
    enabled: fileId !== null,
    staleTime: 5 * 60_000,
  })
}

export function useFilamentRequirements(fileId: number | null, plateId: number | null) {
  return useQuery({
    queryKey: queryKeys.filamentRequirements(fileId ?? -1, plateId),
    queryFn: () => getFilamentRequirements(fileId as number, plateId),
    enabled: fileId !== null,
    staleTime: 5 * 60_000,
  })
}

/** Bambuddy's plate-clear setting and FarmLoop G-code, for the warnings on the FarmLoop switch. */
export function useFarmLoopSettings() {
  return useQuery({
    queryKey: queryKeys.farmLoopSettings,
    queryFn: getFarmLoopSettings,
    staleTime: 60_000,
  })
}

/** All slicer presets. Slow to list (seconds), and they rarely change, so kept for a while. */
export function useSlicerPresets(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.slicerPresets,
    queryFn: getSlicerPresets,
    enabled,
    staleTime: 10 * 60_000,
    gcTime: 30 * 60_000,
  })
}

export function useSlicerPrinterModels(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.slicerPrinterModels,
    queryFn: getSlicerPrinterModels,
    enabled,
    staleTime: 60 * 60_000,
  })
}

/** Every filament slot of an unsliced project (or plate), for picking a preset per slot. */
export function useProjectSlots(fileId: number | null, plateId: number | null) {
  return useQuery({
    queryKey: queryKeys.projectSlots(fileId ?? -1, plateId),
    queryFn: () => getProjectFilamentSlots(fileId as number, plateId),
    enabled: fileId !== null,
    staleTime: 5 * 60_000,
  })
}

/** One file's full record (notes, last printed, size), for its detail sheet. */
export function useLibraryFile(fileId: number | null) {
  return useQuery({
    queryKey: queryKeys.libraryFile(fileId ?? -1),
    queryFn: () => getLibraryFile(fileId as number),
    enabled: fileId !== null,
    staleTime: 30_000,
  })
}

/** A sliced plate's size, read from the 3MF. A file's contents never change, so read once. */
export function usePrintSize(fileId: number | null, plateIndex: number | null) {
  return useQuery({
    queryKey: queryKeys.printSize(fileId ?? -1, plateIndex),
    queryFn: () => getPrintSize(fileId as number, plateIndex),
    enabled: fileId !== null,
    staleTime: Infinity,
    retry: 1,
  })
}

/** Bambuddy's humidity and temperature thresholds and drying material table. */
export function useAmsSettings() {
  return useQuery({
    queryKey: queryKeys.amsSettings,
    queryFn: getAmsSettings,
    staleTime: 5 * 60_000,
  })
}

/**
 * Bambuddy's suggested drying settings for one AMS, fetched fresh each time
 * the drying sheet opens: they follow the spools loaded and whether it's printing.
 */
export function useDryingPlan(printerId: number, amsId: number | null) {
  return useQuery({
    queryKey: queryKeys.dryingPlan(printerId, amsId ?? -1),
    queryFn: () => getDryingPlan(printerId, amsId as number),
    enabled: amsId !== null,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  })
}

/** Whether Bambuddy can download from MakerWorld (signed in to Bambu Cloud). */
export function useMakerWorldStatus(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.makerWorldStatus,
    queryFn: getMakerWorldStatus,
    enabled,
    staleTime: 60_000,
  })
}

/** Recent MakerWorld imports, to mark print profiles already in the library. */
export function useMakerWorldRecentImports(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.makerWorldRecent,
    queryFn: getMakerWorldRecentImports,
    enabled,
    staleTime: 30_000,
  })
}

/** Names given to AMS units in Bambuddy. Rarely change. */
export function useAmsLabels(printerId: number) {
  return useQuery({
    queryKey: queryKeys.amsLabels(printerId),
    queryFn: () => getAmsLabels(printerId),
    staleTime: 5 * 60_000,
  })
}

/**
 * Spools bound to the AMS slots, with grams left. useLiveUpdates refetches on
 * Bambuddy's inventory and spool events; the interval covers anything else.
 */
export function useInventoryRemain(printerId: number) {
  return useQuery({
    queryKey: queryKeys.inventoryRemain(printerId),
    queryFn: () => getInventoryRemain(printerId),
    staleTime: 30_000,
    refetchInterval: 60_000,
  })
}

/** What the capture service has collected, and whether it's taking photos. */
export function useTrainingStatus() {
  return useQuery({
    queryKey: queryKeys.trainingStatus,
    queryFn: getTrainingStatus,
    refetchInterval: 15_000,
    retry: false,
  })
}

/** Photos in one folder, oldest first. */
export function useTrainingPhotos(folder: TrainingLabel) {
  return useQuery({
    queryKey: queryKeys.trainingPhotos(folder),
    queryFn: () => getTrainingPhotos(folder),
    retry: false,
  })
}

/** The notification service's settings, recent notifications and measured cooldowns. */
export function useNotificationConfig() {
  return useQuery({
    queryKey: queryKeys.notificationConfig,
    queryFn: getNotificationConfig,
    refetchInterval: 30_000,
    retry: false,
  })
}

/**
 * This phone's notifications: signed up (`device`), or not. A subscription
 * made with other keys, or one the service has forgotten, counts as not: the
 * phone turns them on again.
 */
export interface PhoneNotifications {
  id: string | null
  device: NotificationDevice | null
}

async function getPhoneNotifications(serverKey: string): Promise<PhoneNotifications> {
  const push = getPushClient()
  if (push.support() !== 'ok' || push.permission() !== 'granted') return { id: null, device: null }
  const subscription = await push.current()
  if (!subscription) return { id: null, device: null }
  const id = await deviceId(subscription.endpoint)
  if (subscription.serverKey && subscription.serverKey !== serverKey) return { id, device: null }
  try {
    return { id, device: await getNotificationDevice(id) }
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return { id, device: null }
    throw err
  }
}

export function usePhoneNotifications(serverKey: string) {
  return useQuery({
    queryKey: queryKeys.phoneNotifications(serverKey),
    queryFn: () => getPhoneNotifications(serverKey),
    retry: false,
  })
}
