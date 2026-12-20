import { formatAgo } from '../lib/format'
import { useNow } from '../lib/useNow'
import { useConnection } from '../state/connection'

/** "Can't reach Bambuddy" instead of quietly showing old data as if it were live. */
export function OfflineBanner() {
  const api = useConnection((s) => s.api)
  const lastOkAt = useConnection((s) => s.lastOkAt)
  const now = useNow(5000)
  if (api !== 'offline') return null

  return (
    <div
      role="alert"
      className="rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-text"
    >
      <p className="font-semibold">Can't reach Bambuddy</p>
      <p className="text-muted">
        {lastOkAt
          ? `Showing what we last heard ${formatAgo(lastOkAt, now)}. Retrying…`
          : 'Check your connection. Retrying…'}
      </p>
    </div>
  )
}
