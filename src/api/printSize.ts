import { API_BASE } from '../config'
import type { PrintSize } from '../lib/printLimits'
import { listEntries, type RangeFetcher, readEntryText } from '../lib/zipRange'
import { reportApi } from '../state/connection'
import { ApiError, SessionExpiredError } from './errors'

/** Compressed bytes of G-code to read for its header; the header is the first ~2 KB. */
const GCODE_HEADER_BYTES = 8 * 1024

/**
 * Range requests against a library file's download, through Cloudflare Access
 * like every other call: a sign-in redirect or page means the session expired.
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

/**
 * How big a sliced plate's print is, read from inside the 3MF: the objects'
 * footprint from `Metadata/plate_<n>.json` (`bbox_all`, bed coordinates) and
 * the height from the G-code header (`; max_z_height:`), which Bambu Studio and
 * OrcaSlicer both write. About 75 KB of the file is downloaded. Null when the
 * file doesn't carry that information.
 */
export async function getPrintSize(
  fileId: number,
  plateIndex: number | null,
): Promise<PrintSize | null> {
  if (import.meta.env.VITE_MOCK === '1') {
    const { mockPrintSize } = await import('./mock/printSize')
    return mockPrintSize(fileId)
  }

  const fetchRange = rangeFetcher(`${API_BASE}/library/files/${fileId}/download`)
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

  const box = (JSON.parse(await readEntryText(fetchRange, json)) as { bbox_all?: number[] })
    .bbox_all
  if (!Array.isArray(box) || box.length !== 4 || box.some((v) => typeof v !== 'number')) return null

  let height: number | null = null
  const gcode = entries.find((e) => e.name === `Metadata/plate_${index}.gcode`)
  if (gcode) {
    const header = await readEntryText(fetchRange, gcode, {
      maxCompressed: GCODE_HEADER_BYTES,
      enough: (text) => text.includes('HEADER_BLOCK_END'),
    })
    const found = /;\s*max_z_height:\s*([\d.]+)/.exec(header)
    if (found) height = Number.parseFloat(found[1])
  }

  return { minX: box[0], minY: box[1], maxX: box[2], maxY: box[3], height }
}
