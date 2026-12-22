import { SPEED_NAMES, usePrinterActions } from '../../api/actions'
import type { PrinterStatus, SpeedLevel } from '../../api/types'
import { Card } from '../Card'
import { Segmented } from '../Segmented'

const LEVELS: SpeedLevel[] = [1, 2, 3, 4]
const OPTIONS = LEVELS.map((level) => ({ value: level, label: SPEED_NAMES[level] }))

/** What each preset does, as Bambu describes them. */
const HINTS: Record<SpeedLevel, string> = {
  1: 'Half speed (50%). Quieter, and kinder to tricky prints.',
  2: 'Full speed (100%), as the file was sliced.',
  3: 'About 124% speed.',
  4: 'About 166% speed. Loud, and quality can suffer.',
}

/**
 * Speed preset for the print under way (PLAN §7.1). The printer takes it in
 * a few seconds and recalculates the time left.
 */
export function SpeedControl({ printerId, status }: { printerId: number; status: PrinterStatus }) {
  const { speed } = usePrinterActions(printerId)
  const level = LEVELS.includes(status.speed_level as SpeedLevel)
    ? (status.speed_level as SpeedLevel)
    : null

  return (
    <Card title="Print speed">
      <div className="space-y-2">
        <Segmented
          label="Print speed"
          options={OPTIONS}
          value={level}
          onChange={(next) => {
            if (next !== level) speed.mutate(next)
          }}
          fill
        />
        <p className="text-sm text-muted">
          {level ? HINTS[level] : 'The printer hasn’t reported its speed yet.'}
        </p>
      </div>
    </Card>
  )
}
