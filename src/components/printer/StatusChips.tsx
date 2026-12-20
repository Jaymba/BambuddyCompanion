import type { PrinterStatus, QueueItem } from '../../api/types'
import { wifiStrength } from '../../lib/format'

type Tone = 'ok' | 'warn' | 'muted'

const TONES: Record<Tone, string> = {
  ok: 'border-ok/40 text-ok',
  warn: 'border-warn/40 text-warn',
  muted: 'border-line text-muted',
}

function Chip({ tone, children, title }: { tone: Tone; children: string; title?: string }) {
  return (
    <li
      title={title}
      className={`inline-flex min-h-8 items-center rounded-full border bg-surface px-3 text-sm ${TONES[tone]}`}
    >
      {children}
    </li>
  )
}

/** FarmLoop means both flags on the queue item (PLAN §6). */
function farmLoopChip(job: QueueItem | undefined) {
  if (!job) return null
  if (job.gcode_injection && job.clears_plate) return <Chip tone="ok">FarmLoop on</Chip>
  // Half-set flags: say which half, since the loop won't run as expected.
  if (job.gcode_injection) return <Chip tone="warn">FarmLoop: G-code only</Chip>
  if (job.clears_plate) return <Chip tone="warn">FarmLoop: no G-code</Chip>
  return <Chip tone="muted">FarmLoop off</Chip>
}

/** Door, chamber light, FarmLoop for the current job, and Wi-Fi. Read-only. */
export function StatusChips({
  status,
  currentJob,
}: {
  status: PrinterStatus
  currentJob: QueueItem | undefined
}) {
  const wifi = typeof status.wifi_signal === 'number' ? status.wifi_signal : null
  const strength = wifi !== null ? wifiStrength(wifi) : null

  return (
    <ul className="flex flex-wrap gap-2" aria-label="Printer status">
      <Chip tone={status.door_open ? 'warn' : 'muted'}>
        {status.door_open ? 'Door open' : 'Door closed'}
      </Chip>
      <Chip tone={status.chamber_light ? 'ok' : 'muted'}>
        {status.chamber_light ? 'Light on' : 'Light off'}
      </Chip>
      {farmLoopChip(currentJob)}
      {status.wired_network ? (
        <Chip tone="muted">Wired</Chip>
      ) : (
        strength && (
          <Chip tone={strength === 'weak' ? 'warn' : 'muted'} title={`${wifi} dBm`}>
            {`Wi-Fi ${strength} · ${wifi} dBm`}
          </Chip>
        )
      )}
    </ul>
  )
}
