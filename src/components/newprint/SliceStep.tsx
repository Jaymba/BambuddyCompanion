import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { errorText } from '../../api/actions'
import { getSliceJob, startSlice } from '../../api/endpoints'
import { ApiError, SessionExpiredError } from '../../api/errors'
import {
  usePrinterStatus,
  useProjectSlots,
  useSlicerPresets,
  useSlicerPrinterModels,
} from '../../api/queries'
import type {
  FilamentRequirement,
  LibraryFile,
  PresetRef,
  Printer,
  SliceRequest,
  SlicerPresets,
} from '../../api/types'
import { type LoadedFilament, loadedFilaments } from '../../lib/filamentMatch'
import { libraryFileName } from '../../lib/format'
import { PLATE_TYPES, plateTypeLabel } from '../../lib/plateTypes'
import {
  findPreset,
  pickFilamentPreset,
  pickPrinterPreset,
  pickProcessPreset,
  presetForSpool,
} from '../../lib/slicePresets'
import { useStoredState } from '../../lib/storage'
import { showToast } from '../../state/toasts'
import { buttonStyles } from '../ui/buttons'
import { Sheet } from '../ui/Sheet'
import { Toggle } from '../ui/Toggle'
import { PresetPicker } from './PresetPicker'

const POLL_MS = 1_500

type Picking =
  | { slot: 'printer' }
  | { slot: 'process' }
  | { slot: 'filament'; index: number }
  | { slot: 'plate-type' }
  | null

const isPlateType = (value: unknown) => value === null || typeof value === 'string'

interface Overrides {
  printer?: PresetRef
  process?: PresetRef
  filaments: Record<number, PresetRef>
}

/** An STL has no filament slots of its own; it prints with one. */
const SINGLE_SLOT: FilamentRequirement[] = [{ slot_id: 1, type: '', color: '', used_grams: 0 }]

/**
 * Slicing an STL or an unsliced 3MF on Bambuddy before printing it (PLAN
 * §7.3, Phase 4). Defaults follow Bambuddy's own slice dialog; a Bambu Studio
 * project made for this printer can keep its own settings.
 */
export function SliceStep({
  file,
  plateId,
  isMultiPlate,
  embedded,
  printer,
  onSliced,
}: {
  file: LibraryFile
  plateId: number | null
  isMultiPlate: boolean
  /** An unsliced Bambu Studio project's own settings, including its plate's build plate. */
  embedded: { printer: string | null; process: string | null; plateType: string | null }
  printer: Printer
  onSliced: (libraryFileId: number) => void
}) {
  const presets = useSlicerPresets(true)
  const models = useSlicerPrinterModels(true)
  const slotsQuery = useProjectSlots(file.id, isMultiPlate ? plateId : null)
  const status = usePrinterStatus(printer.id)
  const [overrides, setOverrides] = useState<Overrides>({ filaments: {} })
  const [embeddedChoice, setEmbeddedChoice] = useState<boolean | null>(null)
  const [picking, setPicking] = useState<Picking>(null)
  const [jobId, setJobId] = useState<number | null>(null)
  // The build plate, remembered per printer. null = the process preset's own (Bambuddy's "Auto").
  const [plateType, setPlateType] = useStoredState<string | null>(
    `plate-type.${printer.id}`,
    null,
    isPlateType,
  )

  const shortCodes = useMemo(() => models.data ?? {}, [models.data])
  const spools = useMemo(() => loadedFilaments(status.data), [status.data])
  const slots = useMemo(() => {
    const listed = slotsQuery.data?.filaments ?? []
    return listed.length > 0 ? listed : SINGLE_SLOT
  }, [slotsQuery.data])

  const plan = useMemo(() => {
    const by = presets.data
    if (!by) return null
    const nozzle = status.data?.nozzles?.[0]?.nozzle_diameter || '0.4'
    const printerRef =
      overrides.printer ??
      pickPrinterPreset(by, embedded.printer, printer.model, nozzle, shortCodes)
    const printerName = findPreset(by, printerRef, 'printer')?.name ?? null
    const processRef =
      overrides.process ?? pickProcessPreset(by, printerName, shortCodes, embedded.process)
    // A slot without a material (an STL) takes the spool in use, else the first loaded.
    const inUse = spools.find((s) => s.globalTrayId === status.data?.tray_now) ?? spools[0]
    const filamentRefs = slots.map(
      (slot, i) =>
        overrides.filaments[i] ??
        (!slot.type && inUse
          ? presetForSpool(by, inUse, printerName, shortCodes)
          : pickFilamentPreset(by, slot, printerName, shortCodes)),
    )
    const canUseEmbedded =
      !!embedded.printer &&
      !!embedded.process &&
      !!printerName &&
      printerName.replace(/^#\s*/, '').trim().toLowerCase() ===
        embedded.printer.replace(/^#\s*/, '').trim().toLowerCase()
    return { by, printerRef, printerName, processRef, filamentRefs, canUseEmbedded }
  }, [presets.data, overrides, embedded, printer.model, shortCodes, status.data, spools, slots])

  // The file's own settings by default when it was made for this printer.
  const useEmbedded = (embeddedChoice ?? true) && !!plan?.canUseEmbedded

  const slice = useMutation({
    mutationFn: (body: SliceRequest) => startSlice(file.id, body),
    onSuccess: (accepted) => setJobId(accepted.job_id),
    onError: (err) => {
      if (!(err instanceof SessionExpiredError)) showToast(errorText(err), 'danger')
    },
  })

  const submit = () => {
    if (!plan?.printerRef || !plan.processRef || plan.filamentRefs.some((r) => !r)) return
    const filamentRefs = plan.filamentRefs as PresetRef[]
    // Mirrors Bambuddy's slice dialog: the preset refs are always sent (the
    // server requires them) even when the file's own settings are used, and
    // optional switches are only sent when on.
    const body = {
      printer_preset: plan.printerRef,
      process_preset: plan.processRef,
      filament_preset: filamentRefs[0],
      filament_presets: filamentRefs,
      filament_colours: slots.map((slot) => slot.color ?? ''),
      ...(isMultiPlate && plateId !== null ? { plate: plateId } : {}),
      ...(useEmbedded ? { use_embedded_settings: true } : {}),
      // The plate is patched onto the process preset, which the file's own
      // settings don't use, so it only goes with the presets.
      ...(!useEmbedded && plateType ? { bed_type: plateType } : {}),
    } as SliceRequest
    slice.mutate(body)
  }

  if (jobId !== null) {
    return (
      <SliceProgress
        jobId={jobId}
        fileName={libraryFileName(file)}
        onDone={onSliced}
        onRetry={() => setJobId(null)}
      />
    )
  }

  if (presets.isPending || slotsQuery.isPending || models.isPending) {
    return <p className="text-center text-muted">Loading the slicer presets…</p>
  }
  if (presets.isError || !plan) {
    return (
      <p className="text-center text-danger">
        {presets.error?.message ?? "Couldn't load the slicer presets."}
      </p>
    )
  }

  const presetName = (ref: PresetRef | null, slot: 'printer' | 'process' | 'filament') =>
    findPreset(plan.by, ref, slot)?.name ?? 'Choose…'

  return (
    <div className="space-y-4">
      <p className="text-muted">
        This file isn't sliced yet. Bambuddy slices it for your printer, then you carry on as usual.
        It takes a minute or two.
      </p>

      {plan.canUseEmbedded && (
        <div className="rounded-2xl border border-line bg-surface px-4 py-2">
          <Toggle
            label="Use the file's own settings"
            hint={`As set up in Bambu Studio: ${embedded.process}`}
            checked={useEmbedded}
            onChange={setEmbeddedChoice}
          />
        </div>
      )}

      <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
        <PresetRow
          label="Printer"
          value={presetName(plan.printerRef, 'printer')}
          onClick={() => setPicking({ slot: 'printer' })}
        />
        {!useEmbedded && (
          <>
            <PresetRow
              label="Process"
              value={presetName(plan.processRef, 'process')}
              onClick={() => setPicking({ slot: 'process' })}
            />
            {slots.map((slot, i) => (
              <PresetRow
                key={slot.slot_id}
                label={slots.length > 1 ? `Filament ${slot.slot_id}` : 'Filament'}
                swatch={slot.color || undefined}
                hint={slot.type || undefined}
                value={presetName(plan.filamentRefs[i], 'filament')}
                onClick={() => setPicking({ slot: 'filament', index: i })}
              />
            ))}
          </>
        )}
        {useEmbedded ? (
          <li className="flex min-h-14 items-center gap-3 px-4 py-2">
            <span className="w-20 shrink-0 text-sm text-muted">Plate</span>
            <span className="min-w-0 flex-1 text-muted">
              {embedded.plateType
                ? `${plateTypeLabel(embedded.plateType)}, from the file`
                : "From the file's own settings"}
              <span className="block text-xs">Turn the file's settings off to choose another.</span>
            </span>
          </li>
        ) : (
          <PresetRow
            label="Plate"
            value={plateType ? plateTypeLabel(plateType) : "Auto (the process preset's plate)"}
            onClick={() => setPicking({ slot: 'plate-type' })}
          />
        )}
      </ul>

      <button
        type="button"
        disabled={slice.isPending}
        onClick={submit}
        className={`${buttonStyles.primary} w-full`}
      >
        {slice.isPending ? 'Starting…' : 'Slice'}
      </button>

      <Sheet
        open={picking?.slot === 'plate-type'}
        onClose={() => setPicking(null)}
        title="Build plate"
      >
        <ul className="-mx-3" role="radiogroup" aria-label="Build plate">
          {[
            { value: null, label: 'Auto', hint: "The process preset's own plate" },
            ...PLATE_TYPES,
          ].map((option) => {
            const chosen = option.value === plateType
            return (
              <li key={option.value ?? 'auto'}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={chosen}
                  onClick={() => {
                    setPlateType(option.value)
                    setPicking(null)
                  }}
                  className={`flex min-h-12 w-full flex-col justify-center rounded-xl px-3 py-2 text-left active:bg-surface-2 ${chosen ? 'bg-accent/10' : ''}`}
                >
                  <span className="font-medium">
                    {option.label}
                    {chosen && <span className="text-accent"> (chosen)</span>}
                  </span>
                  {'hint' in option && <span className="text-sm text-muted">{option.hint}</span>}
                </button>
              </li>
            )
          })}
        </ul>
        <p className="text-sm text-muted">
          Sets the bed temperature and first layer for that plate. The app remembers your choice for
          this printer.
        </p>
      </Sheet>

      {picking && picking.slot !== 'plate-type' && (
        <PresetPicker
          open
          title={
            picking.slot === 'printer'
              ? 'Printer profile'
              : picking.slot === 'process'
                ? 'Process'
                : `Filament ${slots[picking.index].slot_id}`
          }
          slot={picking.slot}
          presets={plan.by}
          printerName={plan.printerName}
          shortCodes={shortCodes}
          value={
            picking.slot === 'printer'
              ? plan.printerRef
              : picking.slot === 'process'
                ? plan.processRef
                : plan.filamentRefs[picking.index]
          }
          spools={picking.slot === 'filament' ? spools : undefined}
          spoolPreset={(spool: LoadedFilament) =>
            presetForSpool(plan.by as SlicerPresets, spool, plan.printerName, shortCodes)
          }
          onPick={(ref) =>
            setOverrides((current) =>
              picking.slot === 'printer'
                ? // A new printer re-picks the process and filaments for it.
                  { printer: ref, filaments: {} }
                : picking.slot === 'process'
                  ? { ...current, process: ref }
                  : { ...current, filaments: { ...current.filaments, [picking.index]: ref } },
            )
          }
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  )
}

function PresetRow({
  label,
  value,
  hint,
  swatch,
  onClick,
}: {
  label: string
  value: string
  hint?: string
  swatch?: string
  onClick: () => void
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left active:bg-surface-2"
      >
        <span className="w-20 shrink-0 text-sm text-muted">
          {label}
          {hint && <span className="block text-xs">{hint}</span>}
        </span>
        {swatch && (
          <span
            aria-hidden
            className="size-4 shrink-0 rounded-full border border-black/20"
            style={{ backgroundColor: swatch }}
          />
        )}
        <span className="min-w-0 flex-1 font-medium">{value}</span>
        <span aria-hidden className="text-muted">
          ›
        </span>
      </button>
    </li>
  )
}

/** Polls the slice job until it's done, then hands over the new library file. */
function SliceProgress({
  jobId,
  fileName,
  onDone,
  onRetry,
}: {
  jobId: number
  fileName: string
  onDone: (libraryFileId: number) => void
  onRetry: () => void
}) {
  const job = useQuery({
    queryKey: ['slice-job', jobId],
    queryFn: () => getSliceJob(jobId),
    refetchInterval: (query) => {
      const state = query.state.data?.status
      return state === 'completed' || state === 'failed' || query.state.error ? false : POLL_MS
    },
    // Keep polling while the user looks at another tab.
    refetchIntervalInBackground: true,
  })

  const result = job.data?.status === 'completed' ? job.data.result : undefined
  const handed = useRef(false)
  useEffect(() => {
    if (!result || handed.current) return
    handed.current = true
    showToast(`Sliced ${fileName}`)
    onDone(result.library_file_id)
  }, [result, fileName, onDone])

  const lost = job.error instanceof ApiError && job.error.status === 404
  const failed = job.data?.status === 'failed' || lost || job.isError
  const percent = Math.max(0, Math.min(100, job.data?.progress?.total_percent ?? 0))
  const stage = job.data?.progress?.stage

  if (failed) {
    return (
      <div className="space-y-3">
        <div className="rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3">
          <p className="font-medium">Slicing failed</p>
          <p className="text-sm text-muted">
            {lost
              ? 'Bambuddy lost track of the job, probably because it restarted.'
              : (job.data?.error_detail ?? job.error?.message ?? 'Bambuddy gave no reason.')}
          </p>
        </div>
        <button type="button" onClick={onRetry} className={`${buttonStyles.secondary} w-full`}>
          Back to the settings
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-3 rounded-2xl border border-line bg-surface p-4">
      <p className="font-medium">Slicing {fileName}…</p>
      <div className="h-2.5 overflow-hidden rounded-full bg-surface-2">
        <div
          className={`h-full rounded-full bg-accent transition-[width] duration-700 ${percent === 0 ? 'w-1/12 animate-pulse' : ''}`}
          style={percent > 0 ? { width: `${percent}%` } : undefined}
        />
      </div>
      <p className="text-sm text-muted">
        {stage ? `${stage} · ${Math.round(percent)}%` : 'Waiting for the slicer…'}
      </p>
      <p className="text-sm text-muted">You can look at the other tabs meanwhile.</p>
    </div>
  )
}
