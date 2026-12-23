import { type QueryKey, useMutation, useQueryClient } from '@tanstack/react-query'
import { ClearanceError, clearanceProblems } from '../lib/farmLoopClearance'
import { deviceId, getPushClient } from '../lib/push'
import { applyPositions } from '../lib/queue'
import { showToast } from '../state/toasts'
import {
  cancelQueueItem,
  clearPlate,
  createLibraryFolder,
  createQueueItem,
  deleteLibraryFile,
  deleteQueueItem,
  moveLibraryFiles,
  pausePrint,
  renameLibraryFile,
  reorderQueue,
  resumePrint,
  resumePrinterQueue,
  setChamberLight,
  setPrintSpeed,
  skipQueuePreheat,
  startDrying,
  startQueueItem,
  stopDrying,
  stopPrint,
  stopQueueItem,
  updateQueueItems,
} from './endpoints'
import { ApiError, OfflineError, SessionExpiredError } from './errors'
import {
  deleteNotificationDevice,
  NotificationsBlockedError,
  type NotificationPrefs,
  saveNotificationDevice,
  sendTestNotification,
} from './notifications'
import { getQueueItemPrintSize } from './printSize'
import { type PhoneNotifications, queryKeys } from './queries'
import {
  captureTrainingPhoto,
  labelTrainingPhoto,
  type TrainingLabel,
  type TrainingPhoto,
} from './training'
import type {
  PrinterStatus,
  QueueItem,
  QueueItemCreate,
  QueueItemUpdate,
  SpeedLevel,
} from './types'

/** What to tell the user when a command fails. */
export function errorText(err: unknown): string {
  if (err instanceof OfflineError)
    return "Can't reach Bambuddy. Check your connection and try again."
  if (err instanceof ApiError) return err.message
  return 'Something went wrong. Try again.'
}

/** Bambuddy's 409 when the loaded filament won't do for a job being started. */
export function filamentProblem(err: unknown): 'insufficient' | 'unmatched' | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null
  const code = (err.detail as { detail?: { code?: string } } | undefined)?.detail?.code
  if (code === 'insufficient_filament') return 'insufficient'
  if (code === 'unmatched_filament') return 'unmatched'
  return null
}

interface ActionOptions<V> {
  /** Toast on success; null for none. */
  done: (vars: V) => string | null
  /** What to refetch afterwards, whether it worked or not. */
  refresh: (vars: V) => QueryKey[]
  /** Return true when the caller has dealt with the error itself. */
  handleError?: (err: unknown, vars: V) => boolean
}

function useAction<V, R = unknown>(run: (vars: V) => Promise<R>, options: ActionOptions<V>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSuccess: (_result, vars) => {
      const message = options.done(vars)
      if (message) showToast(message)
    },
    onError: (err, vars) => {
      if (err instanceof SessionExpiredError) return // The app switches to the sign-in screen.
      if (options.handleError?.(err, vars)) return
      showToast(errorText(err), 'danger')
    },
    onSettled: (_result, _err, vars) => {
      for (const queryKey of options.refresh(vars)) {
        void queryClient.invalidateQueries({ queryKey })
      }
    },
  })
}

/** Commands for one printer (PLAN §7.1). */
export function usePrinterActions(printerId: number) {
  const queryClient = useQueryClient()
  const statusKey = queryKeys.printerStatus(printerId)
  const afterPrintChange = () => [statusKey, queryKeys.queueAll, queryKeys.lastArchives]

  const pause = useAction(() => pausePrint(printerId), {
    done: () => 'Pausing the print',
    refresh: () => [statusKey],
  })
  const resume = useAction(() => resumePrint(printerId), {
    done: () => 'Resuming the print',
    refresh: () => [statusKey],
  })
  /** Through the queue when the print is a queue job, so its record ends as cancelled. */
  const stop = useAction(
    (queueItemId: number | null) =>
      queueItemId !== null ? stopQueueItem(queueItemId) : stopPrint(printerId),
    { done: () => 'Stopping the print', refresh: afterPrintChange },
  )
  const plateClear = useAction(() => clearPlate(printerId), {
    done: () => 'Plate marked clear. The next job starts shortly.',
    refresh: afterPrintChange,
  })

  // The light flips at once; the printer's own report follows over the WebSocket.
  const light = useMutation({
    mutationFn: (on: boolean) => setChamberLight(printerId, on),
    onMutate: async (on) => {
      await queryClient.cancelQueries({ queryKey: statusKey })
      const previous = queryClient.getQueryData<PrinterStatus>(statusKey)
      if (previous) queryClient.setQueryData(statusKey, { ...previous, chamber_light: on })
      return { previous }
    },
    onError: (err, _on, context) => {
      if (context?.previous) queryClient.setQueryData(statusKey, context.previous)
      if (!(err instanceof SessionExpiredError)) showToast(errorText(err), 'danger')
    },
  })

  // Same for the speed: shown at once, put back if Bambuddy refuses.
  const speed = useMutation({
    mutationFn: (level: SpeedLevel) => setPrintSpeed(printerId, level),
    onMutate: async (level) => {
      await queryClient.cancelQueries({ queryKey: statusKey })
      const previous = queryClient.getQueryData<PrinterStatus>(statusKey)
      if (previous) queryClient.setQueryData(statusKey, { ...previous, speed_level: level })
      return { previous }
    },
    onSuccess: (_result, level) => showToast(`Speed set to ${SPEED_NAMES[level]}`),
    onError: (err, _level, context) => {
      if (context?.previous) queryClient.setQueryData(statusKey, context.previous)
      if (!(err instanceof SessionExpiredError)) showToast(errorText(err), 'danger')
    },
  })

  return { pause, resume, stop, plateClear, light, speed }
}

export const SPEED_NAMES: Record<SpeedLevel, string> = {
  1: 'Silent',
  2: 'Standard',
  3: 'Sport',
  4: 'Ludicrous',
}

/** Starting and stopping an AMS drying cycle. */
export function useDryingActions(printerId: number) {
  const refresh = () => [queryKeys.printerStatus(printerId)]
  const start = useAction(
    (options: Parameters<typeof startDrying>[1]) => startDrying(printerId, options),
    { done: () => null, refresh },
  )
  const stop = useAction((amsId: number) => stopDrying(printerId, amsId), {
    done: () => 'Stopping the drying',
    refresh,
  })
  return { start, stop }
}

/** Queues a new print (PLAN §5.5). Resolves with the created item (the first copy of a batch). */
export function useCreatePrint() {
  return useAction((body: QueueItemCreate) => createQueueItem(body), {
    done: (body) => (body.quantity > 1 ? `Queued ${body.quantity} copies` : 'Queued'),
    refresh: () => [queryKeys.queueAll, queryKeys.libraryFiles],
  })
}

/** Commands on queue items (PLAN §7.2). Several ids act on every copy of a multi-copy job. */
export function useQueueActions() {
  const queryClient = useQueryClient()
  const queue = () => [queryKeys.queueAll]
  const plural = (ids: number[], one: string, many: string) =>
    ids.length === 1 ? one : many.replace('{n}', String(ids.length))

  const update = useAction(
    (vars: { ids: number[]; changes: QueueItemUpdate; message: string }) =>
      updateQueueItems(vars.ids, vars.changes),
    { done: (vars) => vars.message, refresh: queue },
  )

  /**
   * FarmLoop on for a queued job (every copy), behind the same safety gate as
   * a new print (PLAN §6): if its parts don't clear the push-off, nothing
   * changes and the toast says which check failed.
   */
  const farmLoopOn = useAction(
    async (vars: { items: QueueItem[]; name: string }) => {
      const problems = clearanceProblems(await getQueueItemPrintSize(vars.items[0]))
      if (problems.length > 0) throw new ClearanceError(problems)
      // FarmLoop is both flags, and keeps the previous-success safeguard on.
      await updateQueueItems(
        vars.items.map((item) => item.id),
        { gcode_injection: true, clears_plate: true, require_previous_success: true },
      )
    },
    {
      done: () => 'FarmLoop on',
      refresh: queue,
      handleError: (err, vars) => {
        if (!(err instanceof ClearanceError)) return false
        showToast(`FarmLoop stays off for ${vars.name}. ${err.message}`, 'danger')
        return true
      },
    },
  )

  /** Releases held jobs. Stops at the first filament complaint and hands it to the caller. */
  const start = useAction(
    async (vars: {
      ids: number[]
      skipFilamentCheck?: boolean
      onFilamentProblem?: () => void
    }) => {
      for (const id of vars.ids) await startQueueItem(id, vars.skipFilamentCheck)
    },
    {
      done: (vars) =>
        plural(vars.ids, 'Released. It starts when the printer is ready.', '{n} copies released.'),
      refresh: queue,
      handleError: (err, vars) => {
        if (!filamentProblem(err) || !vars.onFilamentProblem) return false
        vars.onFilamentProblem()
        return true
      },
    },
  )

  const skipPreheat = useAction((id: number) => skipQueuePreheat(id), {
    done: () => 'Skipping the preheat',
    refresh: queue,
  })

  const cancel = useAction(
    async (ids: number[]) => {
      for (const id of ids) await cancelQueueItem(id)
    },
    { done: (ids) => plural(ids, 'Job cancelled', '{n} copies cancelled'), refresh: queue },
  )

  const remove = useAction(
    async (ids: number[]) => {
      for (const id of ids) await deleteQueueItem(id)
    },
    { done: (ids) => plural(ids, 'Job removed', '{n} copies removed'), refresh: queue },
  )

  const resumeAfterFailure = useAction((printerId: number) => resumePrinterQueue(printerId), {
    done: () => 'Skipped jobs are back in the queue',
    refresh: queue,
  })

  // Optimistic, so a dropped card stays where it was dropped.
  const reorder = useMutation({
    mutationFn: (positions: { id: number; position: number }[]) => reorderQueue(positions),
    onMutate: async (positions) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.activeQueue })
      const previous = queryClient.getQueryData<QueueItem[]>(queryKeys.activeQueue)
      if (previous) {
        queryClient.setQueryData(queryKeys.activeQueue, applyPositions(previous, positions))
      }
      return { previous }
    },
    onError: (err, _positions, context) => {
      if (context?.previous) queryClient.setQueryData(queryKeys.activeQueue, context.previous)
      if (!(err instanceof SessionExpiredError)) showToast(errorText(err), 'danger')
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: queryKeys.queueAll }),
  })

  return { update, farmLoopOn, start, skipPreheat, cancel, remove, resumeAfterFailure, reorder }
}

/** Library changes (PLAN §5.4). Deleting moves a file to Bambuddy's trash. */
export function useLibraryActions() {
  const library = () => [queryKeys.libraryAll]

  const rename = useAction(
    (vars: { fileId: number; filename: string }) => renameLibraryFile(vars.fileId, vars.filename),
    { done: () => 'Renamed', refresh: library },
  )
  const move = useAction(
    (vars: { fileIds: number[]; folderId: number | null; folderName: string }) =>
      moveLibraryFiles(vars.fileIds, vars.folderId),
    { done: (vars) => `Moved to ${vars.folderName}`, refresh: library },
  )
  const remove = useAction((fileId: number) => deleteLibraryFile(fileId), {
    done: () => "Moved to Bambuddy's trash",
    refresh: () => [queryKeys.libraryAll, queryKeys.queueAll],
  })
  const createFolder = useAction(
    (vars: { name: string; parentId: number | null }) =>
      createLibraryFolder(vars.name, vars.parentId),
    { done: (vars) => `Folder ${vars.name} created`, refresh: library },
  )

  return { rename, move, remove, createFolder }
}

/** Sorting the capture service's photos, and taking one by hand (PLAN §7.6). */
export function useTrainingActions() {
  // No toasts: they'd be hidden behind the sheet, so the sorting screen
  // shows each result and problem itself.
  const options = {
    done: () => null,
    handleError: () => true,
    refresh: () => [queryKeys.trainingAll],
  }
  const label = useAction(
    (vars: { photo: TrainingPhoto; label: TrainingLabel; tags: string[] }) =>
      labelTrainingPhoto(vars.photo.id, vars.label, vars.tags),
    options,
  )
  const capture = useAction((printerId: number) => captureTrainingPhoto(printerId), options)
  return { label, capture }
}

/**
 * Notifications on this phone (PLAN §7.7). No toasts: they'd be hidden behind
 * the sheet, so it shows each result and problem itself.
 */
export function useNotificationActions(serverKey: string) {
  const queryClient = useQueryClient()
  const phoneKey = queryKeys.phoneNotifications(serverKey)
  const options = {
    done: () => null,
    handleError: () => true,
    refresh: () => [queryKeys.notificationsAll],
  }

  /** `asking` is the permission prompt, started by the tap itself: iOS refuses one started later. */
  const turnOn = useAction(async (asking: Promise<NotificationPermission>) => {
    if ((await asking) !== 'granted') throw new NotificationsBlockedError()
    const subscription = await getPushClient().subscribe(serverKey)
    const id = await deviceId(subscription.endpoint)
    const device = await saveNotificationDevice(id, {
      subscription: { endpoint: subscription.endpoint, keys: subscription.keys },
    })
    // The switches show at once, with the count of phones that includes this one.
    await queryClient.refetchQueries({ queryKey: queryKeys.notificationConfig })
    queryClient.setQueryData<PhoneNotifications>(phoneKey, { id, device })
    return device
  }, options)

  const turnOff = useAction(async (id: string) => {
    await getPushClient().unsubscribe()
    queryClient.setQueryData<PhoneNotifications>(phoneKey, { id: null, device: null })
    try {
      await deleteNotificationDevice(id)
    } catch (err) {
      // Otherwise the service finds out at its next notification, and forgets the phone then.
      if (err instanceof SessionExpiredError) throw err
    }
    await queryClient.refetchQueries({ queryKey: queryKeys.notificationConfig })
  }, options)

  // A switch flips at once and flips back if the service refuses. Each change
  // sends every choice, so the last one to arrive wins.
  const prefsKey = ['notification-prefs', serverKey]
  const setPrefs = useMutation({
    mutationKey: prefsKey,
    mutationFn: (vars: { id: string; prefs: NotificationPrefs }) =>
      saveNotificationDevice(vars.id, { prefs: vars.prefs }),
    onMutate: async ({ prefs }) => {
      await queryClient.cancelQueries({ queryKey: phoneKey })
      const previous = queryClient.getQueryData<PhoneNotifications>(phoneKey)
      if (previous?.device) {
        queryClient.setQueryData<PhoneNotifications>(phoneKey, {
          ...previous,
          device: { ...previous.device, prefs },
        })
      }
      return { previous }
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(phoneKey, context.previous)
    },
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: prefsKey }) <= 1) {
        void queryClient.invalidateQueries({ queryKey: phoneKey })
      }
    },
  })

  const test = useAction((id: string) => sendTestNotification(id), options)
  return { turnOn, turnOff, setPrefs, test }
}
