import { useConnection } from '../state/connection'

type Tone = 'ok' | 'warn' | 'danger' | 'muted'

const TONES: Record<Tone, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  danger: 'bg-danger',
  muted: 'bg-muted',
}

/** Header indicator: live / connecting / reconnecting / paused / offline. */
export function ConnectionPill() {
  const api = useConnection((s) => s.api)
  const socket = useConnection((s) => s.socket)

  let tone: Tone = 'muted'
  let label = 'Paused'
  if (api === 'offline') {
    tone = 'danger'
    label = 'Offline'
  } else if (socket === 'live') {
    tone = 'ok'
    label = 'Live'
  } else if (socket === 'connecting') {
    tone = 'warn'
    label = 'Connecting'
  } else if (socket === 'reconnecting') {
    tone = 'warn'
    label = 'Reconnecting'
  }

  return (
    <span
      role="status"
      className="inline-flex items-center gap-2 rounded-full border border-line bg-surface-2 px-3 py-1 text-sm"
    >
      <span
        className={`size-2 rounded-full ${TONES[tone]} ${tone === 'ok' ? 'animate-pulse' : ''}`}
      />
      {label}
    </span>
  )
}
