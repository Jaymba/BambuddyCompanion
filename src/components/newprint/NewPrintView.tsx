import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { useCreatePrint } from '../../api/actions'
import { getLibraryFiles } from '../../api/endpoints'
import { queryKeys, useFarmLoopSettings, usePlates, usePrintSize } from '../../api/queries'
import type { LibraryFile, Printer } from '../../api/types'
import { farmLoopWarnings, isSliced } from '../../lib/farmLoop'
import { clearanceOf } from '../../lib/farmLoopClearance'
import { libraryFileName } from '../../lib/format'
import { DEFAULT_BED_WIDTH, limitWarnings } from '../../lib/printLimits'
import { readStored, writeStored } from '../../lib/storage'
import { buttonStyles } from '../ui/buttons'
import { type Draft, newDraft, queueBody } from './draft'
import { FilamentStep } from './FilamentStep'
import { OptionsStep } from './OptionsStep'
import { PlateStep } from './PlateStep'
import { ReviewStep } from './ReviewStep'
import { SliceStep } from './SliceStep'
import { useFilamentPlan } from './useFilamentPlan'

type Step = 'plate' | 'slice' | 'filament' | 'options' | 'review'

const TITLES: Record<Step, string> = {
  plate: 'Pick a plate',
  slice: 'Slice',
  filament: 'Filament',
  options: 'Options',
  review: 'Review',
}

const isBoolean = (value: unknown) => typeof value === 'boolean'

/** FarmLoop is on by default, and remembered per printer (PLAN §6). */
const storedFarmLoop = (printerId: number) => readStored(`farmloop.${printerId}`, true, isBoolean)

/**
 * Printing a library file (PLAN §7.3), opened by Print… in the Library tab:
 * plate → filament → options → review, with a slice step for STL and unsliced
 * 3MF (Phase 4). Once sliced, the new file carries on through the usual steps.
 */
export function NewPrintView({
  file,
  printers,
  defaultPrinterId,
  onQueued,
  onClose,
}: {
  /** The file chosen in the Library. */
  file: LibraryFile
  printers: Printer[]
  defaultPrinterId: number
  onQueued: (queueItemId: number) => void
  /** Back from the first step, or Cancel: return to the Library. */
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Draft>(() => ({
    ...newDraft(defaultPrinterId, storedFarmLoop(defaultPrinterId)),
    file,
  }))
  const [step, setStep] = useState<Step>('plate')
  const create = useCreatePrint()
  const settings = useFarmLoopSettings()
  const plates = usePlates(draft.file?.id ?? null)
  const queryClient = useQueryClient()
  const needsSlicing = draft.file !== null && !isSliced(draft.file)

  const isMultiPlate = plates.data?.is_multi_plate ?? false
  // A single-plate file prints its only plate; a multi-plate one waits for a pick.
  const plateId = isMultiPlate ? draft.plate : (plates.data?.plates[0]?.index ?? null)
  const plate = plates.data?.plates.find((p) => p.index === plateId)
  const plan = useFilamentPlan(draft.file?.id ?? null, plateId, draft.printerId, draft.manual)
  const printer = printers.find((p) => p.id === draft.printerId)
  // Read from the options on (the FarmLoop check shows under its switch), and
  // only for a sliced file.
  const printSize = usePrintSize(
    (step === 'options' || step === 'review') && draft.file && isSliced(draft.file)
      ? draft.file.id
      : null,
    plateId,
  )
  const sizeWarned =
    !!printSize.data &&
    limitWarnings(printSize.data, plates.data?.build_volume?.x ?? DEFAULT_BED_WIDTH).length > 0
  // The FarmLoop safety gate: the switch is what you'd like, but the job only
  // gets FarmLoop once its parts are known to clear the push-off.
  const clearance = clearanceOf(printSize)
  const checkingClearance = draft.farmLoop && clearance.state === 'checking'
  const farmLoopBlocked = draft.farmLoop && clearance.state === 'blocked'
  const jobFarmLoop = draft.farmLoop && clearance.state === 'clear'
  const warnings = farmLoopWarnings(draft.farmLoop, settings.data, printer)
  const reviewWarnings = farmLoopWarnings(
    draft.farmLoop && !farmLoopBlocked,
    settings.data,
    printer,
  )
  const retryClearance = () => void printSize.refetch()

  const steps: Step[] = [
    ...(isMultiPlate ? (['plate'] as const) : []),
    ...(needsSlicing ? (['slice'] as const) : (['filament', 'options', 'review'] as const)),
  ]

  const change = (changes: Partial<Draft>) => {
    setDraft((current) => {
      const next = { ...current, ...changes }
      if (changes.printerId !== undefined && changes.printerId !== current.printerId) {
        // Another printer: its own FarmLoop habit, and its own trays.
        const farmLoop = storedFarmLoop(changes.printerId)
        Object.assign(next, { farmLoop, requirePreviousSuccess: farmLoop, manual: {} })
      }
      if (changes.farmLoop !== undefined)
        writeStored(`farmloop.${next.printerId}`, changes.farmLoop)
      return next
    })
  }

  // The sliced file replaces the source, and the steps carry on from its plates.
  const onSliced = useCallback(
    async (libraryFileId: number) => {
      const files = await queryClient.fetchQuery({
        queryKey: queryKeys.libraryFiles,
        queryFn: getLibraryFiles,
        staleTime: 0,
      })
      const sliced = files.find((f) => f.id === libraryFileId)
      if (!sliced) return
      setDraft((current) => ({ ...current, file: sliced, plate: null, manual: {} }))
      setStep('plate')
    },
    [queryClient],
  )

  // After a file is picked, 'plate' waits for the plates to load, then turns
  // into the next step for a single-plate file.
  const platesLoading = draft.file !== null && plates.isPending
  const current: Step =
    step === 'plate' && !platesLoading && !isMultiPlate
      ? needsSlicing
        ? 'slice'
        : 'filament'
      : step

  const go = (direction: 1 | -1) => {
    const position = steps.indexOf(current)
    if (direction === -1 && position <= 0) return onClose()
    setStep(steps[Math.min(steps.length - 1, Math.max(0, position + direction))])
  }

  const submit = async () => {
    // Never send FarmLoop before its check has finished (the button waits too).
    if (checkingClearance) return
    const created = await create.mutateAsync(
      queueBody(
        { ...draft, plate: plateId, farmLoop: jobFarmLoop },
        { mapping: plan.mapping, substitutesMaterial: plan.substitutesMaterial },
      ),
    )
    onQueued(created.id)
  }

  const canContinue =
    current === 'plate' ? plateId !== null : current === 'filament' ? !plan.loading : true
  // While the plates load, 'plate' isn't in the list yet; it's still step 1.
  const position = current === 'plate' && platesLoading ? 0 : steps.indexOf(current)

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => go(-1)}
          aria-label="Back"
          className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-full text-accent active:bg-surface-2"
        >
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" aria-hidden>
            <path
              d="M15 5l-7 7 7 7"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-semibold">{TITLES[current]}</h2>
          <p className="truncate text-sm text-muted">
            Step {position + 1} of {steps.length}
            {draft.file ? ` · ${libraryFileName(draft.file)}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="-mr-2 min-h-11 shrink-0 rounded-full px-3 font-medium text-accent active:bg-surface-2"
        >
          Cancel
        </button>
      </div>

      {current === 'plate' &&
        (platesLoading ? (
          <p className="text-center text-muted">Reading the file…</p>
        ) : plates.isError ? (
          <p className="text-center text-danger">{plates.error.message}</p>
        ) : (
          draft.file && (
            <PlateStep
              fileId={draft.file.id}
              plates={plates.data?.plates ?? []}
              value={draft.plate}
              onChange={(plateIndex) => change({ plate: plateIndex, manual: {} })}
            />
          )
        ))}
      {current === 'slice' && draft.file && printer && (
        <SliceStep
          file={draft.file}
          plateId={plateId}
          isMultiPlate={isMultiPlate}
          embedded={{
            printer: plates.data?.embedded_printer ?? null,
            process: plates.data?.embedded_process ?? null,
            plateType: plate?.bed_type ?? null,
          }}
          printer={printer}
          onSliced={(id) => void onSliced(id)}
        />
      )}
      {current === 'filament' && (
        <FilamentStep
          plan={plan}
          onPick={(slotId, trayId) => change({ manual: { ...draft.manual, [slotId]: trayId } })}
        />
      )}
      {current === 'options' && (
        <OptionsStep
          draft={draft}
          printers={printers}
          warnings={warnings}
          clearance={clearance}
          onRetryClearance={retryClearance}
          onChange={change}
        />
      )}
      {current === 'review' && (
        <ReviewStep
          draft={draft}
          plate={plate}
          isMultiPlate={isMultiPlate}
          printer={printer}
          plan={plan}
          warnings={reviewWarnings}
          clearance={clearance}
          onRetryClearance={retryClearance}
          bedWidth={plates.data?.build_volume?.x ?? null}
        />
      )}

      {current !== 'slice' && (
        <div
          className="sticky z-10 -mx-1 bg-gradient-to-t from-canvas via-canvas to-canvas/0 px-1 pt-4 pb-2"
          style={{ bottom: 'calc(4.5rem + env(safe-area-inset-bottom))' }}
        >
          {current === 'review' ? (
            <button
              type="button"
              disabled={create.isPending || checkingClearance}
              onClick={() => void submit().catch(() => {})}
              className={`${buttonStyles.primary} w-full`}
            >
              {create.isPending
                ? 'Queueing…'
                : checkingClearance
                  ? 'Checking FarmLoop clearance…'
                  : `${
                      sizeWarned
                        ? 'Queue anyway'
                        : draft.quantity > 1
                          ? `Queue ${draft.quantity} copies`
                          : 'Add to queue'
                    }${farmLoopBlocked ? ' without FarmLoop' : ''}`}
            </button>
          ) : (
            <button
              type="button"
              disabled={!canContinue || platesLoading}
              onClick={() => go(1)}
              className={`${buttonStyles.primary} w-full`}
            >
              Next
            </button>
          )}
        </div>
      )}
    </div>
  )
}
