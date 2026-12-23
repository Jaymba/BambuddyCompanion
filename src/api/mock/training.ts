// The capture service in mock mode (PLAN §7.6): a few after photos waiting to
// be sorted, with their before photos already in occupied. Sorting changes
// these fixtures only.
// `?scenario=capture-down`: the service isn't running.
// `?scenario=capture-disconnected`: it runs but can't reach Bambuddy.
// `?scenario=capture-sort-fails`: every sort is refused (as with a full disk).
import { ApiError, OfflineError } from '../errors'
import { CAPTURE_NOT_RUNNING } from '../captureService'
import {
  TRAINING_LABELS,
  type TrainingLabel,
  type TrainingPhoto,
  type TrainingStatus,
} from '../training'

const scenario = new URLSearchParams(window.location.search).get('scenario')
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

function photo(
  id: string,
  kind: TrainingPhoto['kind'],
  label: TrainingLabel,
  minutes: number,
  extra: Partial<TrainingPhoto> = {},
): TrainingPhoto {
  return {
    id,
    kind,
    label,
    tags: [],
    taken_at: minutesAgo(minutes),
    sorted_at: label === 'unsorted' || kind === 'before' ? null : minutesAgo(minutes - 1),
    printer_id: 1,
    printer_name: 'P2S',
    job: 'Cable clips',
    queue_item_id: 30,
    plate_type: 'Textured PEI Plate',
    filament_type: 'PLA',
    filament_color: '#D02727',
    pair: null,
    trigger_delay_ms: 1800,
    light_turned_on: false,
    ...extra,
  }
}

/** A finished FarmLoop print: its before photo (occupied) and after photo. */
function print(
  n: number,
  minutes: number,
  afterLabel: TrainingLabel,
  extra: Partial<TrainingPhoto> = {},
): TrainingPhoto[] {
  const before = `${n}-before`
  const after = `${n}-after`
  return [
    // Tags are added while sorting, so only the after photo has them.
    photo(before, 'before', 'occupied', minutes + 4, { ...extra, tags: [], pair: after }),
    photo(after, 'after', afterLabel, minutes, { ...extra, pair: before }),
  ]
}

const photos: TrainingPhoto[] = [
  // Sorted earlier.
  ...print(1, 60 * 30, 'empty'),
  ...print(2, 60 * 26, 'empty', { tags: ['strings'] }),
  ...print(3, 60 * 25, 'occupied', {
    job: 'Washers',
    filament_color: '#161616',
    tags: ['black-on-black', 'small-part'],
  }),
  ...print(4, 60 * 24, 'discarded'),
  // Waiting to be sorted, oldest first.
  ...print(5, 300, 'unsorted', { job: 'Benchy', filament_color: '#FEC600' }),
  ...print(6, 220, 'unsorted', { job: 'Washers', filament_color: '#161616' }),
  ...print(7, 140, 'unsorted'),
  ...print(8, 60, 'unsorted', { job: 'Phone stand', filament_type: 'PETG' }),
]

function status(): TrainingStatus {
  const counts = Object.fromEntries(TRAINING_LABELS.map((label) => [label, 0])) as Record<
    TrainingLabel,
    number
  >
  const tags: TrainingStatus['tags'] = { empty: {}, occupied: {} }
  for (const p of photos) {
    counts[p.label]++
    if (p.label === 'empty' || p.label === 'occupied') {
      for (const tag of p.tags) tags[p.label][tag] = (tags[p.label][tag] ?? 0) + 1
    }
  }
  const last = photos.reduce((a, b) => (a.taken_at > b.taken_at ? a : b))
  return {
    counts,
    tags,
    bambuddy: scenario === 'capture-disconnected' ? 'disconnected' : 'connected',
    printers: [{ id: 1, name: 'P2S' }],
    last_capture: { id: last.id, kind: last.kind, at: last.taken_at },
    last_error:
      scenario === 'capture-disconnected'
        ? { message: 'Reading the printers: fetch failed', at: minutesAgo(3) }
        : null,
    bed_marker: 1,
  }
}

let manualCount = 0

export async function mockTrainingRequest<T>(
  method: 'GET' | 'POST',
  path: string,
  body: unknown,
): Promise<T> {
  await delay(path === '/capture' ? 1500 : 200)
  if (scenario === 'capture-down') throw new OfflineError(CAPTURE_NOT_RUNNING)

  if (method === 'GET' && path === '/status') return structuredClone(status()) as T
  const list = /^\/photos\?folder=(\w+)$/.exec(path)
  if (method === 'GET' && list) {
    const folder = photos
      .filter((p) => p.label === list[1])
      .sort((a, b) => a.taken_at.localeCompare(b.taken_at))
    return structuredClone({ photos: folder }) as T
  }

  const label = /^\/photos\/([^/]+)\/label$/.exec(path)
  if (method === 'POST' && label) {
    const target = photos.find((p) => p.id === decodeURIComponent(label[1]))
    if (!target) throw new ApiError(404, 'No such photo.')
    if (scenario === 'capture-sort-fails') {
      throw new ApiError(500, 'Filing the photo: ENOSPC: no space left on device')
    }
    const { label: next, tags } = body as { label: TrainingLabel; tags: string[] }
    Object.assign(target, {
      label: next,
      tags: [...new Set(tags)],
      sorted_at: next === 'unsorted' ? null : new Date().toISOString(),
    })
    console.info(`[mock] Training photo ${target.id} → ${next}/ ${JSON.stringify(tags)}`)
    return structuredClone(target) as T
  }

  if (method === 'POST' && path === '/capture') {
    const taken = photo(`manual-${++manualCount}`, 'manual', 'unsorted', 0, {
      job: null,
      queue_item_id: null,
      light_turned_on: true,
    })
    photos.push(taken)
    return structuredClone(taken) as T
  }

  throw new ApiError(404, `[mock] No training fixture for ${method} ${path}`)
}
