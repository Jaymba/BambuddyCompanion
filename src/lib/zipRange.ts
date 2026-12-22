// Reading a few small entries out of a zip (a 3MF) over HTTP range requests,
// without downloading the whole file: the central directory from the end, then
// just the bytes of each entry wanted. A server that ignores Range and sends
// the whole file still works, at the cost of the full download.

export interface RangeResult {
  bytes: Uint8Array
  /** Where `bytes` starts in the file. */
  start: number
  /** The whole file's size. */
  total: number
}

/** Fetches bytes [start, end] (inclusive), or the last `-start` bytes when start is negative. */
export type RangeFetcher = (start: number, end?: number) => Promise<RangeResult>

export interface ZipEntry {
  name: string
  method: number
  compressedSize: number
  localOffset: number
}

const EOCD = 0x06054b50
const CENTRAL = 0x02014b50
const LOCAL = 0x04034b50
const TAIL_BYTES = 64 * 1024
/** A local header's own name and extra field can differ from the central copy; this is plenty. */
const LOCAL_SLACK = 1024

const u16 = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8)
const u32 = (b: Uint8Array, i: number) =>
  (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0

/** Lists the zip's entries. Null when it isn't a zip this can read (zip64, damaged). */
export async function listEntries(fetchRange: RangeFetcher): Promise<ZipEntry[] | null> {
  const tail = await fetchRange(-TAIL_BYTES)
  let eocd = -1
  for (let i = tail.bytes.length - 22; i >= 0; i--) {
    if (u32(tail.bytes, i) === EOCD) {
      eocd = i
      break
    }
  }
  if (eocd < 0) return null
  const count = u16(tail.bytes, eocd + 10)
  const size = u32(tail.bytes, eocd + 12)
  const offset = u32(tail.bytes, eocd + 16)
  if (offset === 0xffffffff || size === 0xffffffff) return null // zip64: not needed for 3MF

  const central =
    offset >= tail.start
      ? tail.bytes.subarray(offset - tail.start, offset - tail.start + size)
      : (await fetchRange(offset, offset + size - 1)).bytes.subarray(0, size)

  const entries: ZipEntry[] = []
  const decoder = new TextDecoder()
  let p = 0
  for (let n = 0; n < count && p + 46 <= central.length; n++) {
    if (u32(central, p) !== CENTRAL) return null
    const nameLength = u16(central, p + 28)
    entries.push({
      method: u16(central, p + 10),
      compressedSize: u32(central, p + 20),
      localOffset: u32(central, p + 42),
      name: decoder.decode(central.subarray(p + 46, p + 46 + nameLength)),
    })
    p += 46 + nameLength + u16(central, p + 30) + u16(central, p + 32)
  }
  return entries
}

/**
 * An entry's text. With `maxCompressed`, only that much of a large entry is
 * fetched and inflated, and reading stops once `enough(text)` says so: the
 * header at the top of a G-code file, say.
 */
export async function readEntryText(
  fetchRange: RangeFetcher,
  entry: ZipEntry,
  options: { maxCompressed?: number; enough?: (text: string) => boolean } = {},
): Promise<string> {
  const wanted = Math.min(entry.compressedSize, options.maxCompressed ?? entry.compressedSize)
  const partial = wanted < entry.compressedSize
  const chunk = await fetchRange(
    entry.localOffset,
    entry.localOffset + 30 + LOCAL_SLACK + wanted - 1,
  )
  const local = chunk.bytes
  if (u32(local, 0) !== LOCAL) throw new Error('Not a zip entry')
  const dataStart = 30 + u16(local, 26) + u16(local, 28)
  const data = local.subarray(dataStart, dataStart + wanted)

  if (entry.method === 0) return new TextDecoder().decode(data)
  if (entry.method !== 8) throw new Error(`Unsupported zip compression ${entry.method}`)
  return inflate(data, partial, options.enough)
}

/** Raw deflate. A cut-off stream gives what it can, which is all a partial read needs. */
async function inflate(
  data: Uint8Array,
  partial: boolean,
  enough?: (text: string) => boolean,
): Promise<string> {
  const stream = new DecompressionStream('deflate-raw')
  const writer = stream.writable.getWriter()
  const reader = stream.readable.getReader()
  writer.write(data as Uint8Array<ArrayBuffer>).catch(() => {})
  writer.close().catch(() => {})
  const decoder = new TextDecoder()
  let text = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      text += decoder.decode(value, { stream: true })
      if (enough?.(text)) {
        void reader.cancel().catch(() => {})
        break
      }
    }
  } catch (err) {
    // The end of a deliberately cut-off stream: keep what came out.
    if (!partial) throw err
  }
  return text
}
