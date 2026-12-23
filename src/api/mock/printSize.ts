import type { PartOutline, PrintSize } from '../../lib/printLimits'
import { OfflineError } from '../errors'

// Print sizes for mock mode, so the size warnings and the FarmLoop checks can
// be seen:
// - "Hinge test" (41) is too tall;
// - "Cable clips" (22) sits under the left plate clip, past the left post;
// - "Spool holder" (10) is wider than the space between the clips and posts;
// - "Phone stand" (40) plate 1 has a prime tower at the back, past Y 210;
//   plate 2 prints four feet added as instances, which share one outline.
// Everything else is a Benchy, which clears every check.
// `?scenario=size-unreadable` fails the first read, so "Check again" can be tried.

const part = (name: string, minX: number, minY: number, maxX: number, maxY: number) =>
  ({ name, minX, minY, maxX, maxY }) satisfies PartOutline

/**
 * A plate of the given outlines: its box is all of them together. Each part
 * outline is one part unless `partCount` says more (copies added as instances).
 */
function plate(
  height: number,
  outlines: PartOutline[],
  partCount = outlines.filter((o) => o.name !== 'wipe_tower').length,
): PrintSize {
  return {
    minX: Math.min(...outlines.map((o) => o.minX)),
    minY: Math.min(...outlines.map((o) => o.minY)),
    maxX: Math.max(...outlines.map((o) => o.maxX)),
    maxY: Math.max(...outlines.map((o) => o.maxY)),
    height,
    outlines,
    partCount,
  }
}

const BENCHY = plate(48, [part('3DBenchy', 102, 120, 141, 136)])

/** By file id, then plate index. */
const SIZES: Record<number, Record<number, PrintSize>> = {
  41: { 1: plate(214.6, [part('Hinge', 110, 110, 146, 146)]) },
  22: { 1: plate(12, [part('Cable clips', 2.5, 40, 60, 90)]) },
  10: { 1: plate(80, [part('Spool holder', 1, 20, 255, 200)]) },
  40: {
    1: plate(120, [part('Stand', 90, 80, 160, 150), part('wipe_tower', 170, 214, 205, 249)]),
    2: plate(10, [part('Foot', 100, 100, 120, 120)], 4),
  },
}

let failuresLeft =
  new URLSearchParams(window.location.search).get('scenario') === 'size-unreadable' ? 2 : 0

export async function mockPrintSize(
  fileId: number | null,
  plateIndex: number | null,
): Promise<PrintSize | null> {
  await new Promise((resolve) => setTimeout(resolve, 400))
  // The query tries twice, so the first two reads fail and "Check again" works.
  if (failuresLeft > 0) {
    failuresLeft--
    throw new OfflineError()
  }
  const plates = fileId === null ? undefined : SIZES[fileId]
  return plates?.[plateIndex ?? 1] ?? BENCHY
}
