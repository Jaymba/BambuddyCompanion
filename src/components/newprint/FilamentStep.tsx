import { useState } from 'react'
import type { LoadedFilament, SlotMatch } from '../../lib/filamentMatch'
import { typesCompatible } from '../../lib/filamentMatch'
import { Badge } from '../queue/QueueCard'
import { Sheet } from '../ui/Sheet'
import type { useFilamentPlan } from './useFilamentPlan'

function Swatch({ color, size = 'size-6' }: { color: string | undefined; size?: string }) {
  return (
    <span
      aria-hidden
      className={`${size} shrink-0 rounded-full border ${color ? 'border-black/20' : 'border-dashed border-muted'}`}
      style={color ? { backgroundColor: color } : undefined}
    />
  )
}

const STATUS = {
  match: { label: 'Match', tone: 'ok' },
  type_only: { label: 'Different colour', tone: 'warn' },
  mismatch: { label: 'Wrong material', tone: 'danger' },
} as const

/**
 * Step 3: each filament the plate prints with, matched to a loaded tray the
 * way Bambuddy matches them. Tap a slot to choose another tray.
 */
export function FilamentStep({
  plan,
  onPick,
}: {
  plan: ReturnType<typeof useFilamentPlan>
  onPick: (slotId: number, globalTrayId: number) => void
}) {
  const [picking, setPicking] = useState<SlotMatch | null>(null)

  if (plan.loading) return <p className="text-center text-muted">Checking the filament…</p>
  if (plan.error) return <p className="text-center text-danger">{plan.error.message}</p>
  if (plan.matches.length === 0) {
    return (
      <p className="text-muted">
        The file doesn't list its filaments. Bambuddy picks the trays when the job starts.
      </p>
    )
  }

  return (
    <div className="space-y-3">
      {plan.loaded.length === 0 && (
        <p className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm">
          The printer isn't reporting its AMS right now, so Bambuddy will pick the trays when the
          job starts.
        </p>
      )}
      <ul className="space-y-2">
        {plan.matches.map((match) => (
          <li key={match.slot_id}>
            <button
              type="button"
              disabled={plan.loaded.length === 0}
              onClick={() => setPicking(match)}
              className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left active:bg-surface-2"
            >
              <div className="flex items-center gap-2">
                <Swatch color={match.color || undefined} />
                <div>
                  <p className="font-semibold">{match.type}</p>
                  <p className="text-xs text-muted tabular-nums">
                    Slot {match.slot_id} · {Math.round(match.used_grams)} g
                  </p>
                </div>
              </div>
              <span aria-hidden className="text-muted">
                →
              </span>
              <div className="flex min-w-0 flex-1 items-center gap-2">
                {match.loaded ? (
                  <>
                    <Swatch color={match.loaded.color} />
                    <div className="min-w-0">
                      <p className="truncate font-semibold">
                        {match.loaded.label} · {match.loaded.type}
                      </p>
                      <Badge tone={STATUS[match.status].tone}>{STATUS[match.status].label}</Badge>
                    </div>
                  </>
                ) : (
                  <Badge tone="danger">No tray</Badge>
                )}
              </div>
            </button>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted">Tap a filament to choose a different tray.</p>

      <Sheet
        open={picking !== null}
        onClose={() => setPicking(null)}
        title={picking ? `Slot ${picking.slot_id}: ${picking.type}` : ''}
      >
        {picking && (
          <TrayList
            want={picking}
            trays={plan.loaded}
            takenBy={
              new Map(
                plan.matches
                  .filter((m) => m.loaded && m.slot_id !== picking.slot_id)
                  .map((m) => [m.loaded!.globalTrayId, m.slot_id]),
              )
            }
            onPick={(tray) => {
              onPick(picking.slot_id, tray.globalTrayId)
              setPicking(null)
            }}
          />
        )}
      </Sheet>
    </div>
  )
}

function TrayList({
  want,
  trays,
  takenBy,
  onPick,
}: {
  want: SlotMatch
  trays: LoadedFilament[]
  takenBy: Map<number, number>
  onPick: (tray: LoadedFilament) => void
}) {
  return (
    <ul className="-mx-3 divide-y divide-line">
      {trays.map((tray) => {
        const current = want.loaded?.globalTrayId === tray.globalTrayId
        const sameType = typesCompatible(tray.type, want.type)
        return (
          <li key={tray.globalTrayId}>
            <button
              type="button"
              onClick={() => onPick(tray)}
              className={`flex min-h-14 w-full items-center gap-3 rounded-xl px-3 py-2 text-left active:bg-surface-2 ${current ? 'bg-accent/10' : ''}`}
            >
              <Swatch color={tray.color} />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">
                  {tray.label} · {tray.subBrand || tray.type}
                  {current && <span className="text-accent"> (chosen)</span>}
                </span>
                <span className="block text-sm text-muted">
                  {[
                    tray.remain >= 0 ? `${tray.remain}% left` : null,
                    !sameType ? `Not ${want.type}` : null,
                    takenBy.has(tray.globalTrayId)
                      ? `Also slot ${takenBy.get(tray.globalTrayId)}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
