import { FARMLOOP_CLEARANCE } from '../config'
import { mm, type PartOutline, type PrintSize } from './printLimits'

// The FarmLoop safety gate (PLAN §6). The push-off G-code can't check this
// itself: it never knows where the parts are. So before a job goes into the
// queue with FarmLoop on, the app reads the parts' outlines and height from
// the sliced file and checks them against FARMLOOP_CLEARANCE. Any failed check
// means the job is queued with FarmLoop off: it prints normally, then waits
// for "Plate is clear" instead of trying to push off what it can't clear.

export interface ClearanceProblem {
  key: 'unreadable' | 'back' | 'height' | 'left' | 'right' | 'copies'
  /** Which check failed, and by how much. */
  text: string
}

/** Bambu Studio's name for the prime tower in the plate JSON. */
const PRIME_TOWER = 'wipe_tower'

function partName(outline: PartOutline): string {
  if (outline.name === PRIME_TOWER) return 'the prime tower'
  return outline.name ? `“${outline.name}”` : 'the print'
}

/**
 * The outline furthest past a limit, by how much, and how many others are
 * past it too. `past` is how far an outline goes beyond the limit (> 0 is
 * past it). Null when none is.
 */
function furthest(outlines: PartOutline[], past: (outline: PartOutline) => number) {
  const over = outlines.filter((o) => past(o) > 0).sort((a, b) => past(b) - past(a))
  if (over.length === 0) return null
  return { outline: over[0], by: past(over[0]), others: over.length - 1 }
}

function andOthers(count: number): string {
  if (count === 0) return ''
  return count === 1 ? ' (and 1 more)' : ` (and ${count} more)`
}

/**
 * Every FarmLoop check a sliced plate fails; empty when the push-off can clear
 * it. Fails closed: what the file doesn't say counts as a failed check.
 */
export function clearanceProblems(size: PrintSize | null): ClearanceProblem[] {
  if (!size) {
    return [
      {
        key: 'unreadable',
        text: "The file doesn't say where its parts sit, so the push-off can't be checked.",
      },
    ]
  }

  const { maxBackY, maxHeightMm, minX, maxX } = FARMLOOP_CLEARANCE
  // Without per-part outlines, the plate's own box stands in for its one part.
  const outlines: PartOutline[] = size.outlines.length > 0 ? size.outlines : [{ ...size, name: '' }]
  const problems: ClearanceProblem[] = []

  const back = furthest(outlines, (o) => o.maxY - maxBackY)
  if (back) {
    problems.push({
      key: 'back',
      text: `Back edge: ${partName(back.outline)} reaches Y ${mm(back.outline.maxY)}, ${mm(back.by)} past Y ${mm(maxBackY)}, where the toolhead lands to push${andOthers(back.others)}.`,
    })
  }

  if (size.height === null) {
    problems.push({
      key: 'height',
      text: `Height: the file doesn't record it, so it can't be checked against ${mm(maxHeightMm)}.`,
    })
  } else if (size.height > maxHeightMm) {
    problems.push({
      key: 'height',
      text: `Height: ${mm(size.height)}, ${mm(size.height - maxHeightMm)} over the ${mm(maxHeightMm)} limit.`,
    })
  }

  const left = furthest(outlines, (o) => minX - o.minX)
  if (left) {
    problems.push({
      key: 'left',
      text: `Left side: ${partName(left.outline)} reaches X ${mm(left.outline.minX)}, ${mm(left.by)} outside the FarmLoop post at X ${mm(minX)}${andOthers(left.others)}.`,
    })
  }
  const right = furthest(outlines, (o) => o.maxX - maxX)
  if (right) {
    problems.push({
      key: 'right',
      text: `Right side: ${partName(right.outline)} reaches X ${mm(right.outline.maxX)}, ${mm(right.by)} outside the FarmLoop post at X ${mm(maxX)}${andOthers(right.others)}.`,
    })
  }

  // Bambu Studio writes one outline per object, from its first copy only, so
  // copies added as instances (same object, same rotation) have none.
  const outlined =
    size.outlines.length > 0 ? size.outlines.filter((o) => o.name !== PRIME_TOWER).length : 1
  if (size.partCount === null) {
    problems.push({
      key: 'copies',
      text: "Copies: the file doesn't list the plate's parts, so copies without an outline of their own can't be ruled out.",
    })
  } else if (size.partCount > outlined) {
    problems.push({
      key: 'copies',
      text: `Copies: the plate prints ${size.partCount} parts but the file outlines only ${outlined}. Copies added as instances share their original's outline, so where the others sit can't be checked.`,
    })
  }

  return problems
}

/** Where the check stands for a job, from the print-size query. */
export type Clearance =
  | { state: 'checking' }
  | { state: 'clear' }
  | {
      state: 'blocked'
      problems: ClearanceProblem[]
      /** The file couldn't be read (offline, say): worth trying again. */
      readFailed: boolean
    }

export function clearanceOf(query: {
  isPending: boolean
  isError: boolean
  data: PrintSize | null | undefined
}): Clearance {
  if (query.isPending) return { state: 'checking' }
  if (query.isError) {
    return {
      state: 'blocked',
      readFailed: true,
      problems: [
        {
          key: 'unreadable',
          text: "Couldn't read the file to see where its parts sit, so the push-off can't be checked.",
        },
      ],
    }
  }
  const problems = clearanceProblems(query.data ?? null)
  return problems.length > 0
    ? { state: 'blocked', problems, readFailed: false }
    : { state: 'clear' }
}

/** Turning FarmLoop on for a queued job was refused: its parts fail the checks. */
export class ClearanceError extends Error {
  readonly problems: ClearanceProblem[]

  constructor(problems: ClearanceProblem[]) {
    super(problems.map((problem) => problem.text).join(' '))
    this.name = 'ClearanceError'
    this.problems = problems
  }
}
