import { useState } from 'react'
import type { Printer } from '../../api/types'
import type { FarmLoopWarning } from '../../lib/farmLoop'
import type { Clearance } from '../../lib/farmLoopClearance'
import { printerName } from '../../lib/format'
import { FarmLoopClearanceNote } from '../FarmLoopClearanceNote'
import { Segmented } from '../Segmented'
import { Toggle } from '../ui/Toggle'
import type { Draft, StartWhen, TriState } from './draft'

const START_OPTIONS: { value: StartWhen; label: string; hint: string }[] = [
  { value: 'free', label: 'When the printer is free', hint: 'After everything already queued' },
  { value: 'top', label: 'Top of the queue', hint: 'Prints before the other waiting jobs' },
  { value: 'hold', label: 'Hold until I start it', hint: 'Waits for Start in the queue' },
]

const TRI = [
  { value: 'auto', label: 'Auto' },
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
] as const

const MAX_COPIES = 50

/** Step 4: printer, copies, FarmLoop, when to start, and the advanced options. */
export function OptionsStep({
  draft,
  printers,
  warnings,
  clearance,
  onRetryClearance,
  onChange,
}: {
  draft: Draft
  printers: Printer[]
  warnings: FarmLoopWarning[]
  /** Whether the parts clear the push-off; shown while FarmLoop is on. */
  clearance: Clearance
  onRetryClearance: () => void
  onChange: (changes: Partial<Draft>) => void
}) {
  const [advanced, setAdvanced] = useState(false)

  return (
    <div className="space-y-5">
      {printers.length > 1 && (
        <label className="block space-y-1">
          <span className="text-sm font-semibold tracking-wide text-muted uppercase">Printer</span>
          <select
            value={draft.printerId}
            onChange={(event) => onChange({ printerId: Number(event.target.value) })}
            className="min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-text"
          >
            {printers.map((p) => (
              <option key={p.id} value={p.id}>
                {printerName(p)}
              </option>
            ))}
          </select>
        </label>
      )}

      <section className="space-y-2">
        <h3 className="text-sm font-semibold tracking-wide text-muted uppercase">Copies</h3>
        <div className="flex items-center gap-3">
          <StepButton
            label="One fewer"
            disabled={draft.quantity <= 1}
            onClick={() => onChange({ quantity: draft.quantity - 1 })}
          >
            −
          </StepButton>
          <span
            className="min-w-12 text-center text-2xl font-semibold tabular-nums"
            aria-live="polite"
          >
            {draft.quantity}
          </span>
          <StepButton
            label="One more"
            disabled={draft.quantity >= MAX_COPIES}
            onClick={() => onChange({ quantity: draft.quantity + 1 })}
          >
            +
          </StepButton>
        </div>
      </section>

      <section className="space-y-2 rounded-2xl border border-line bg-surface px-4 py-2">
        <Toggle
          label="FarmLoop"
          hint={
            draft.farmLoop
              ? 'Pushes each part off and starts the next copy by itself'
              : 'Bambuddy waits for “Plate is clear” after each copy'
          }
          checked={draft.farmLoop}
          onChange={(farmLoop) => onChange({ farmLoop, requirePreviousSuccess: farmLoop })}
        />
        {draft.farmLoop && (
          <div className="pb-2">
            <FarmLoopClearanceNote clearance={clearance} onRetry={onRetryClearance} />
          </div>
        )}
        {warnings.length > 0 && (
          <ul className="space-y-2 pb-2">
            {warnings.map((warning) => (
              <li
                key={warning.key}
                className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm"
              >
                {warning.text}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold tracking-wide text-muted uppercase">Start</h3>
        <div role="radiogroup" aria-label="Start" className="space-y-2">
          {START_OPTIONS.map((option) => {
            const selected = draft.start === option.value
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onChange({ start: option.value })}
                className={`flex min-h-12 w-full flex-col items-start justify-center rounded-xl border px-4 py-2 text-left ${
                  selected ? 'border-accent bg-accent/10' : 'border-line bg-surface'
                }`}
              >
                <span className="font-medium">{option.label}</span>
                <span className="text-sm text-muted">{option.hint}</span>
              </button>
            )
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-surface px-4">
        <button
          type="button"
          onClick={() => setAdvanced(!advanced)}
          aria-expanded={advanced}
          className="flex min-h-12 w-full items-center justify-between font-medium"
        >
          Advanced
          <span aria-hidden className="text-muted">
            {advanced ? '▴' : '▾'}
          </span>
        </button>
        {advanced && (
          <div className="space-y-3 pb-3">
            <TriRow
              label="Bed levelling"
              value={draft.bedLevelling}
              onChange={(bedLevelling) => onChange({ bedLevelling })}
            />
            <TriRow
              label="Flow calibration"
              value={draft.flowCali}
              onChange={(flowCali) => onChange({ flowCali })}
            />
            <Toggle
              label="Timelapse"
              checked={draft.timelapse}
              onChange={(timelapse) => onChange({ timelapse })}
            />
            <Toggle
              label="Only after a successful print"
              hint="If the print before it fails, Bambuddy skips this one"
              checked={draft.requirePreviousSuccess}
              onChange={(requirePreviousSuccess) => onChange({ requirePreviousSuccess })}
            />
          </div>
        )}
      </section>
    </div>
  )
}

function StepButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string
  disabled: boolean
  onClick: () => void
  children: string
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex size-12 items-center justify-center rounded-xl border border-line bg-surface-2 text-2xl font-semibold active:opacity-80 disabled:opacity-40"
    >
      {children}
    </button>
  )
}

function TriRow({
  label,
  value,
  onChange,
}: {
  label: string
  value: TriState
  onChange: (value: TriState) => void
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="font-medium">{label}</span>
      <Segmented label={label} options={TRI} value={value} onChange={onChange} />
    </div>
  )
}
