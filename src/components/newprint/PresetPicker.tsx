import { useMemo, useState } from 'react'
import type { PresetRef, SlicerPresets } from '../../api/types'
import type { LoadedFilament } from '../../lib/filamentMatch'
import { allPresets, compatibility, type PresetSlot, sameRef } from '../../lib/slicePresets'
import { Sheet } from '../ui/Sheet'

const SOURCE_LABEL = {
  local: 'Imported',
  orca_cloud: 'Orca cloud',
  cloud: 'Bambu cloud',
  standard: '',
}
const MAX_ROWS = 150

/**
 * Choose a preset for one slot. Presets made for another printer are left
 * out; search narrows the rest. For filament, the spools loaded in the
 * printer come first.
 */
export function PresetPicker({
  open,
  title,
  slot,
  presets,
  printerName,
  shortCodes,
  value,
  spools,
  spoolPreset,
  onPick,
  onClose,
}: {
  open: boolean
  title: string
  slot: PresetSlot
  presets: SlicerPresets
  printerName: string | null
  shortCodes: Record<string, string>
  value: PresetRef | null
  /** Filament only: the loaded spools, each with the preset it maps to. */
  spools?: LoadedFilament[]
  spoolPreset?: (spool: LoadedFilament) => PresetRef | null
  onPick: (ref: PresetRef) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')

  const list = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return allPresets(presets, slot)
      .filter((p) => slot === 'printer' || compatibility(p, printerName, shortCodes) !== 'mismatch')
      .filter((p) => !needle || p.name.toLowerCase().includes(needle))
  }, [presets, slot, printerName, shortCodes, query])

  const pick = (ref: PresetRef | null) => {
    if (!ref) return
    onPick(ref)
    onClose()
  }

  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search presets"
        aria-label="Search presets"
        className="min-h-12 w-full rounded-xl border border-line bg-surface-2 px-4 text-text placeholder:text-muted"
      />
      {spools && spoolPreset && spools.length > 0 && !query && (
        <div>
          <p className="mb-1 text-xs font-semibold tracking-wide text-muted uppercase">
            Loaded in the printer
          </p>
          <ul className="-mx-3">
            {spools.map((spool) => (
              <li key={spool.globalTrayId}>
                <button
                  type="button"
                  onClick={() => pick(spoolPreset(spool))}
                  className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-left active:bg-surface-2"
                >
                  <span
                    aria-hidden
                    className="size-5 shrink-0 rounded-full border border-black/20"
                    style={{ backgroundColor: spool.color }}
                  />
                  <span className="font-medium">
                    {spool.label} · {spool.subBrand || spool.type}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <ul className="-mx-3 max-h-[50dvh] overflow-y-auto">
        {list.slice(0, MAX_ROWS).map((p) => {
          const chosen = sameRef(value, { source: p.source, id: p.id })
          return (
            <li key={`${p.source}:${p.id}`}>
              <button
                type="button"
                onClick={() => pick({ source: p.source, id: p.id })}
                className={`flex min-h-12 w-full flex-col justify-center rounded-xl px-3 py-2 text-left active:bg-surface-2 ${chosen ? 'bg-accent/10' : ''}`}
              >
                <span className="font-medium">
                  {p.name}
                  {chosen && <span className="text-accent"> (chosen)</span>}
                </span>
                {SOURCE_LABEL[p.source] && (
                  <span className="text-xs text-muted">{SOURCE_LABEL[p.source]}</span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
      {list.length > MAX_ROWS && (
        <p className="text-sm text-muted">
          Showing {MAX_ROWS} of {list.length}. Search to narrow it down.
        </p>
      )}
      {list.length === 0 && <p className="text-muted">No presets match.</p>}
    </Sheet>
  )
}
