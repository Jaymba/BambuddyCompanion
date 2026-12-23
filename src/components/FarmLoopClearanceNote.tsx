import type { Clearance } from '../lib/farmLoopClearance'

/**
 * Whether a FarmLoop job's parts clear the push-off (PLAN §6), and if not,
 * which checks failed and by how much: the job is then queued with FarmLoop off.
 */
export function FarmLoopClearanceNote({
  clearance,
  onRetry,
}: {
  clearance: Clearance
  /** Reads the file again, after it couldn't be read. */
  onRetry: () => void
}) {
  if (clearance.state === 'checking') {
    return <p className="text-sm text-muted">Checking the parts clear the push-off…</p>
  }
  if (clearance.state === 'clear') {
    return <p className="text-sm text-muted">The parts clear the push-off.</p>
  }
  return (
    <div
      role="alert"
      className="space-y-2 rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm"
    >
      <p className="font-medium">This job will be queued with FarmLoop off</p>
      <ul className="list-disc space-y-1 pl-5">
        {clearance.problems.map((problem) => (
          <li key={problem.key}>{problem.text}</li>
        ))}
      </ul>
      <p className="text-muted">It still prints, then waits for “Plate is clear”.</p>
      {clearance.readFailed && (
        <button
          type="button"
          onClick={onRetry}
          className="-ml-1 min-h-11 rounded-full px-1 font-medium text-accent active:opacity-70"
        >
          Check again
        </button>
      )}
    </div>
  )
}
