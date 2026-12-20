import { formatAgo } from '../../lib/format'
import { useNow } from '../../lib/useNow'
import { useConnection } from '../../state/connection'

/** "Updated 5 s ago", or "Stale · 3 min ago" while Bambuddy can't be reached. */
export function Freshness({ updatedAt }: { updatedAt: number }) {
  const offline = useConnection((s) => s.api === 'offline')
  const now = useNow()
  if (updatedAt <= 0) return null
  return (
    <span className={`text-xs tabular-nums ${offline ? 'text-warn' : 'text-muted'}`}>
      {offline ? 'Stale · ' : 'Updated '}
      {formatAgo(updatedAt, now)}
    </span>
  )
}
