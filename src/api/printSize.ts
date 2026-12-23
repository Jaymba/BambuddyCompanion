import { API_BASE } from '../config'
import type { PartOutline, PrintSize } from '../lib/printLimits'
import { listEntries, type RangeFetcher, readEntryText } from '../lib/zipRange'
import { reportApi } from '../state/connection'
import { ApiError, SessionExpiredError } from './errors'
import type { QueueItem } from './types'

/** Compressed bytes of G-code to read for its header; the header is the first ~2 KB. */
const GCODE_HEADER_BYTES = 8 * 1024

/**
 * Range requests against a file download, through Cloudflare Access like
 * every other call: a sign-in redirect or page means the session expired.
 * If the server ignores Range and sends everything, the rest is served from that.
 */
function rangeFetcher(url: string): RangeFetcher {
  let whole: Uint8Array | null = null
  const fromWhole = (start: number, end?: number) => {
    const total = whole!.length
    const from = start < 0 ? Math.max(0, total + start) : start
    const to = end === undefined ? total : Math.min(total, end + 1)
    return { bytes: whole!.subarray(from, to), start: from, total }
  }

  return async (start, end) => {
    if (whole) return fromWhole(start, end)
    const res = await fetch(url, {
      headers: { Range: start < 0 ? `bytes=${start}` : `bytes=${start}-${end ?? ''}` },
      credentials: 'same-origin',
      redirect: 'manual',
      cache: 'no-store',
    })
    if (
      res.type === 'opaqueredirect' ||
      (res.headers.get('content-type') ?? '').includes('text/html')
    ) {
      reportApi('session-expired')
      throw new SessionExpiredError()
    }
    if (!res.ok) throw new ApiError(res.status, `Bambuddy returned HTTP ${res.status}.`)
    reportApi('ok')
    const bytes = new Uint8Array(await res.arrayBuffer())
    if (res.status === 200) {
      whole = bytes
      return fromWhole(start, end)
    }
    const range = /bytes (\d+)-\d+\/(\d+)/.exec(res.headers.get('content-range') ?? '')
    return {
      bytes,
      start: range ? Number(range[1]) : 0,
      total: range ? Number(range[2]) : bytes.length,
    }
  }
}

/** `[minX, minY, maxX, maxY]` as Bambu Studio writes it, or null. */
function asBox(value: unknown) {
  if (
    !Array.isArray(value) ||
    value.length !== 4 ||
    !value.every((v) => typeof v === 'number' && Number.isFinite(v))
  )
    return null
  const [minX, minY, maxX, maxY] = value as number[]
  return { minX, minY, maxX, maxY }
}

/**
 * How many parts a plate prints, every copy counted: `slice_info.config` lists
 * each printable instance as an `<object>` inside its `<plate>`. The plate
 * asked for, else the file's only plate; null when neither is there.
 */
function countParts(xml: string, plateIndex: string): number | null {
  const plates = xml
    .split('<plate>')
    .slice(1)
    .map((block) => block.split('</plate>')[0])
  const plate =
    plates.find((block) =>
      new RegExp(`<metadata\\s+key="index"\\s+value="${plateIndex}"`).test(block),
    ) ?? (plates.length === 1 ? plates[0] : undefined)
  if (plate === undefined) return null
  return (plate.match(/<object\s[^>]*>/g) ?? []).filter((tag) => !/\bskipped="true"/.test(tag))
    .length
}

/**
 * How big a sliced plate's print is, read from inside the 3MF with range
 * requests (about 75 KB of the file):
 * - the footprint from `Metadata/plate_<n>.json`: `bbox_all` for the whole
 *   plate and `bbox_objects` for each part and the prime tower. Bambu Studio
 *   (and OrcaSlicer, its fork) write each object's *first layer* there, or its
 *   brim when it has one, so anything that leans out above the first layer
 *   isn't in it;
 * - the height from the G-code header (`; max_z_height:`);
 * - how many parts the plate prints from `Metadata/slice_info.config`.
 * Null when the file doesn't carry the footprint.
 */
async function readPrintSize(url: string, plateIndex: number | null): Promise<PrintSize | null> {
  const fetchRange = rangeFetcher(url)
  const entries = await listEntries(fetchRange)
  if (!entries) return null

  // The plate asked for, else the file's only plate (a single plate sliced
  // out of a bigger project keeps its number, e.g. plate_8).
  const plateFiles = entries.filter((e) => /^Metadata\/plate_\d+\.json$/.test(e.name))
  const json =
    plateFiles.find((e) => e.name === `Metadata/plate_${plateIndex ?? 1}.json`) ??
    (plateFiles.length === 1 ? plateFiles[0] : undefined)
  if (!json) return null
  const index = json.name.match(/plate_(\d+)\.json$/)![1]
  const gcode = entries.find((e) => e.name === `Metadata/plate_${index}.gcode`)
  const sliceInfo = entries.find((e) => e.name === 'Metadata/slice_info.config')

  const [plateText, header, sliceInfoText] = await Promise.all([
    readEntryText(fetchRange, json),
    gcode
      ? readEntryText(fetchRange, gcode, {
          maxCompressed: GCODE_HEADER_BYTES,
          enough: (text) => text.includes('HEADER_BLOCK_END'),
        })
      : null,
    sliceInfo ? readEntryText(fetchRange, sliceInfo) : null,
  ])

  const plate = JSON.parse(plateText) as { bbox_all?: unknown; bbox_objects?: unknown }
  const box = asBox(plate.bbox_all)
  if (!box) return null

  const outlines: PartOutline[] = Array.isArray(plate.bbox_objects)
    ? plate.bbox_objects.flatMap((object: { name?: unknown; bbox?: unknown } | null) => {
        const outline = asBox(object?.bbox)
        if (!outline) return []
        return [{ name: typeof object?.name === 'string' ? object.name : '', ...outline }]
      })
    : []

  const found = header ? /;\s*max_z_height:\s*([\d.]+)/.exec(header) : null
  const height = found ? Number.parseFloat(found[1]) : null
  const partCount = sliceInfoText !== null ? countParts(sliceInfoText, index) : null

  return { ...box, height, outlines, partCount }
}

/** A library file's sliced plate (see readPrintSize). */
export async function getPrintSize(
  fileId: number,
  plateIndex: number | null,
): Promise<PrintSize | null> {
  if (import.meta.env.VITE_MOCK === '1') {
    const { mockPrintSize } = await import('./mock/printSize')
    return mockPrintSize(fileId, plateIndex)
  }
  return readPrintSize(`${API_BASE}/library/files/${fileId}/download`, plateIndex)
}

/**
 * A queue job's sliced plate: from its library file, else from the archived
 * file a reprint prints. Null when the job has neither.
 */
export async function getQueueItemPrintSize(
  item: Pick<QueueItem, 'library_file_id' | 'archive_id' | 'plate_id'>,
): Promise<PrintSize | null> {
  const plateIndex = item.plate_id ?? null
  if (item.library_file_id !== null) return getPrintSize(item.library_file_id, plateIndex)
  if (item.archive_id === null) return null
  if (import.meta.env.VITE_MOCK === '1') {
    const { mockPrintSize } = await import('./mock/printSize')
    return mockPrintSize(null, plateIndex)
  }
  return readPrintSize(`${API_BASE}/archives/${item.archive_id}/download`, plateIndex)
}
