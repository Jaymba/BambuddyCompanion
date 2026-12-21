import { useMutation } from '@tanstack/react-query'
import { errorText } from '../../api/actions'
import { checkPlate } from '../../api/endpoints'
import { SessionExpiredError } from '../../api/errors'
import type { PlateCheckResult } from '../../api/types'
import { buttonStyles } from '../ui/buttons'

/**
 * "Is the plate empty?" from Bambuddy's camera check (PLAN §5.2). It compares
 * a fresh frame with reference photos of the empty plate taken in Bambuddy,
 * so it only means something once that calibration is done. Advisory: the
 * user still decides.
 */
export function PlateCheck({
  printerId,
  plateType,
}: {
  printerId: number
  plateType?: string | null
}) {
  const check = useMutation({
    mutationFn: () => checkPlate(printerId, plateType ?? null),
  })

  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={check.isPending}
        onClick={() => check.mutate()}
        className={`${buttonStyles.secondary} w-full`}
      >
        {check.isPending ? 'Checking the plate…' : 'Check the plate with the camera'}
      </button>
      {check.isError && !(check.error instanceof SessionExpiredError) && (
        <p className="text-sm text-danger">{errorText(check.error)}</p>
      )}
      {check.data && <PlateCheckAnswer result={check.data} />}
    </div>
  )
}

function PlateCheckAnswer({ result }: { result: PlateCheckResult }) {
  if (result.needs_calibration) {
    return (
      <p className="rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm text-text">
        The camera check isn't set up yet. In Bambuddy, open the printer's “Manage plate detection
        calibration” and run “Calibrate Empty Plate” with the plate empty. Then it can tell you
        here.
      </p>
    )
  }
  if (result.failure_reason) {
    return (
      <p className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-text">
        Couldn't check: {result.message}
      </p>
    )
  }

  const confidence = Math.round(result.confidence * 100)
  return (
    <div
      className={`space-y-2 rounded-xl border px-3 py-2 text-sm text-text ${
        result.is_empty ? 'border-ok/40 bg-ok/10' : 'border-warn/40 bg-warn/10'
      }`}
    >
      <p className="font-medium">
        {result.is_empty
          ? `Looks empty (${confidence}% sure)`
          : `Something seems to be on the plate (${Math.round(result.difference_percent)}% different from empty)`}
      </p>
      {result.light_warning && (
        <p className="text-muted">The chamber light is off, so this is less reliable.</p>
      )}
      {result.debug_image_url && (
        <img
          src={result.debug_image_url}
          alt="What the camera checked"
          className="w-full rounded-lg"
        />
      )}
      <p className="text-xs text-muted">A guide only. Look at the camera before you confirm.</p>
    </div>
  )
}
