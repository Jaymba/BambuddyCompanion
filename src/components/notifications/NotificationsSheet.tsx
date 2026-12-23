import { type ReactNode, useState } from 'react'
import { errorText, useNotificationActions } from '../../api/actions'
import { ApiError, OfflineError, SessionExpiredError } from '../../api/errors'
import {
  type CooldownRecord,
  type NotificationConfig,
  type NotificationDevice,
  type NotificationEvent,
  NotificationsBlockedError,
} from '../../api/notifications'
import { useNotificationConfig, usePhoneNotifications, usePrinters } from '../../api/queries'
import { formatSeconds, formatWhen, printerName } from '../../lib/format'
import { getPushClient } from '../../lib/push'
import { buttonStyles } from '../ui/buttons'
import { Sheet } from '../ui/Sheet'
import { Toggle } from '../ui/Toggle'

/** What went wrong, for the sheet to show; none when the app is off to the sign-in screen. */
function problemText(err: unknown): string | null {
  if (err instanceof SessionExpiredError) return null
  if (err instanceof OfflineError || err instanceof ApiError) return err.message
  if (err instanceof NotificationsBlockedError) return null // The sheet explains instead.
  if (err instanceof Error && err.message) return `The phone refused: ${err.message}`
  return errorText(err)
}

const card = 'rounded-xl border px-3 py-2 text-sm'

/** "30 s" under a minute, else "2 min". */
const shortDuration = (seconds: number) =>
  seconds < 60 ? `${Math.round(seconds)} s` : formatSeconds(seconds)
const heading = 'text-sm font-semibold tracking-wide text-muted uppercase'

/**
 * Notifications (PLAN §7.7), opened from About: turn them on for this phone
 * and choose which events it gets. Every phone has its own choices.
 */
export function NotificationsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Notifications">
      <NotificationsContent />
    </Sheet>
  )
}

function NotificationsContent() {
  const support = getPushClient().support()
  if (support !== 'ok') return <Unavailable reason={support} />
  return <Service />
}

function Unavailable({ reason }: { reason: 'needs-install' | 'unsupported' | 'dev' }) {
  return (
    <div className="space-y-3 pb-4">
      {reason === 'needs-install' ? (
        <>
          <p>An iPhone shows notifications only from the home-screen app, not from Safari.</p>
          <p className="text-sm text-muted">
            In Safari, tap Share, then <strong>Add to Home Screen</strong>. Open Bambuddy Go from
            the home screen and come back here.
          </p>
        </>
      ) : reason === 'unsupported' ? (
        <p>
          This browser can’t get web notifications. On an iPhone, they need iOS 16.4 or later and
          the home-screen app.
        </p>
      ) : (
        <p className="text-muted">
          Notifications work in the built app only (<code>npm run build</code>), not on the dev
          server, which has no service worker.
        </p>
      )}
    </div>
  )
}

/** Waits for the capture service, which sends the notifications. */
function Service() {
  const config = useNotificationConfig()
  if (config.isPending) return <p className="pb-4 text-muted">Connecting to the capture service…</p>
  if (config.isError) {
    return (
      <div className="space-y-3 pb-4">
        <p className={`${card} border-danger/40 bg-danger/10`}>{config.error.message}</p>
        <button
          type="button"
          onClick={() => void config.refetch()}
          className={`${buttonStyles.secondary} w-full`}
        >
          Try again
        </button>
      </div>
    )
  }
  return <ThisPhone config={config.data} />
}

function ThisPhone({ config }: { config: NotificationConfig }) {
  const phone = usePhoneNotifications(config.public_key)
  const actions = useNotificationActions(config.public_key)
  const [problem, setProblem] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const push = getPushClient()

  if (phone.isPending) return <p className="pb-4 text-muted">Checking this phone…</p>
  if (phone.isError) {
    return (
      <div className="space-y-3 pb-4">
        <p className={`${card} border-danger/40 bg-danger/10`}>
          {problemText(phone.error) ?? 'Couldn’t check this phone.'}
        </p>
        <button
          type="button"
          onClick={() => void phone.refetch()}
          className={`${buttonStyles.secondary} w-full`}
        >
          Try again
        </button>
      </div>
    )
  }

  const { id, device } = phone.data
  const blocked = push.permission() === 'denied'
  const busy = actions.turnOn.isPending || actions.turnOff.isPending

  const turnOn = () => {
    setProblem(null)
    setNotice(null)
    // The prompt has to start from the tap itself.
    const asking =
      push.permission() === 'granted'
        ? Promise.resolve<NotificationPermission>('granted')
        : push.requestPermission()
    actions.turnOn.mutate(asking, {
      onSuccess: () => setNotice('Notifications are on for this phone.'),
      onError: (err) => setProblem(problemText(err)),
    })
  }

  return (
    <div className="space-y-6 pb-4">
      {!device ? (
        <section className="space-y-3">
          <p>Get notified on this phone when a print needs you. Each phone picks its own.</p>
          {blocked ? (
            <p className={`${card} border-warn/40 bg-warn/10`}>
              Notifications are turned off for Bambuddy Go. Turn them on in{' '}
              <strong>Settings → Notifications → Bambuddy Go</strong>, then come back here.
            </p>
          ) : (
            <>
              {id && (
                <p className="text-sm text-muted">
                  This phone was signed up before, but the capture service no longer knows it (its
                  keys may have changed). Turn notifications on again.
                </p>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={turnOn}
                className={`${buttonStyles.primary} w-full`}
              >
                {busy ? 'Turning on…' : 'Turn on notifications'}
              </button>
              <p className="text-sm text-muted">
                The phone asks whether to allow them. Every kind starts on; switch off what you
                don’t want afterwards.
              </p>
            </>
          )}
          {notice && <p className={`${card} border-ok/40 bg-ok/10`}>{notice}</p>}
          {problem && <p className={`${card} border-danger/40 bg-danger/10`}>{problem}</p>}
        </section>
      ) : (
        id && (
          <SignedUp
            id={id}
            device={device}
            config={config}
            actions={actions}
            notice={notice}
            setNotice={setNotice}
            problem={problem}
            setProblem={setProblem}
          />
        )
      )}
      {config.bambuddy !== 'connected' && (
        <p className={`${card} border-warn/40 bg-warn/10`}>
          The capture service can’t reach Bambuddy right now, so it can’t see what the printer is
          doing or send anything.
        </p>
      )}
      <Recent config={config} />
    </div>
  )
}

const EVENT_LABELS: Record<NotificationEvent, string> = {
  finished: 'Print finished',
  plate: 'Plate not clear',
  door: 'Door problem',
  paused: 'Job paused or failed',
  cooldown: 'Cooldown drifting',
}

function SignedUp({
  id,
  device,
  config,
  actions,
  notice,
  setNotice,
  problem,
  setProblem,
}: {
  id: string
  device: NotificationDevice
  config: NotificationConfig
  actions: ReturnType<typeof useNotificationActions>
  notice: string | null
  setNotice: (text: string | null) => void
  problem: string | null
  setProblem: (text: string | null) => void
}) {
  const printers = usePrinters()
  const plateCheckOff = (printers.data ?? []).filter((p) => p.plate_detection_enabled === false)
  const { cooldown } = config
  const releaseFrom =
    cooldown.release_from === 'bambuddy'
      ? ' (Bambuddy’s “bed cooled” temperature)'
      : cooldown.release_from === 'setting'
        ? ' (COOLDOWN_RELEASE_C)'
        : ''
  const others = config.phones - 1

  const hints: Record<NotificationEvent, ReactNode> = {
    finished: 'With what’s next: clear the plate, or the next job starting by itself.',
    plate: (
      <>
        Bambuddy’s camera check found something on the plate as a print started, and paused it.
        {plateCheckOff.length > 0 && (
          <span className="mt-1 block text-warn">
            The plate check is off for {plateCheckOff.map(printerName).join(', ')} in Bambuddy, so
            this won’t come. Turn on plate detection in the printer’s settings there.
          </span>
        )}
      </>
    ),
    door: `Left open over ${shortDuration(config.door_open_s)} while printing, or the printer stopped for the door or reports a door fault.`,
    paused:
      'Paused for anything else, failed or stopped, or a queued job couldn’t start. Also gets plate and door stops while those are off.',
    cooldown: (
      <>
        The bed’s time to cool to {cooldown.release_c} °C{releaseFrom} is more than{' '}
        {cooldown.margin_min} min off the end G-code’s wait before the push-off.
        <LastCooldown record={cooldown.history[0]} marker={cooldown.bed_marker} />
      </>
    ),
  }

  const toggle = (event: NotificationEvent, on: boolean) => {
    setProblem(null)
    setNotice(null)
    actions.setPrefs.mutate(
      { id, prefs: { ...device.prefs, [event]: on } },
      { onError: (err) => setProblem(problemText(err)) },
    )
  }

  const test = () => {
    setProblem(null)
    setNotice(null)
    actions.test.mutate(id, {
      onSuccess: () => setNotice('Sent. It should arrive within a few seconds.'),
      onError: (err) => setProblem(problemText(err)),
    })
  }

  const turnOff = () => {
    setProblem(null)
    setNotice(null)
    actions.turnOff.mutate(id, {
      onSuccess: () => setNotice('Notifications are off for this phone.'),
      onError: (err) => setProblem(problemText(err)),
    })
  }

  const lastError = device.last_error
  const lastErrorAt = lastError ? Date.parse(lastError.at) : null
  const lastSentAt = device.last_sent_at ? Date.parse(device.last_sent_at) : null
  const showLastError = lastErrorAt !== null && (lastSentAt === null || lastErrorAt > lastSentAt)

  return (
    <>
      <section className="space-y-1">
        <h3 className={heading}>On this phone</h3>
        <div className="divide-y divide-line">
          {(Object.keys(EVENT_LABELS) as NotificationEvent[]).map((event) => (
            <Toggle
              key={event}
              label={EVENT_LABELS[event]}
              hint={hints[event]}
              checked={device.prefs[event]}
              onChange={(on) => toggle(event, on)}
            />
          ))}
        </div>
      </section>

      <section className="space-y-3">
        {showLastError && lastError && lastErrorAt !== null && (
          <p className={`${card} border-warn/40 bg-warn/10`}>
            The last notification to this phone didn’t go through ({formatWhen(lastErrorAt)}):{' '}
            {lastError.message}
          </p>
        )}
        {notice && <p className={`${card} border-ok/40 bg-ok/10`}>{notice}</p>}
        {problem && <p className={`${card} border-danger/40 bg-danger/10`}>{problem}</p>}
        <button
          type="button"
          disabled={actions.test.isPending}
          onClick={test}
          className={`${buttonStyles.secondary} w-full`}
        >
          {actions.test.isPending ? 'Sending…' : 'Send a test notification'}
        </button>
        <button
          type="button"
          disabled={actions.turnOff.isPending}
          onClick={turnOff}
          className={`${buttonStyles.dangerOutline} w-full`}
        >
          {actions.turnOff.isPending ? 'Turning off…' : 'Turn off on this phone'}
        </button>
        <p className="text-sm text-muted">
          {others > 0
            ? `${others} other ${others === 1 ? 'phone gets' : 'phones get'} notifications too, each with its own choices.`
            : 'No other phone gets notifications.'}
        </p>
      </section>
    </>
  )
}

/** The last cooldown measured, to tune the end G-code's wait by. */
function LastCooldown({ record, marker }: { record?: CooldownRecord; marker: number }) {
  if (!record) {
    return (
      <span className="mt-1 block">
        Needs the M140 S{marker} marker before the push-off in the FarmLoop end G-code. None
        measured yet.
      </span>
    )
  }
  const needed =
    record.needed_s === null
      ? `the bed wasn’t cooling below ${record.release_c} °C`
      : `the bed ${record.estimated ? 'needed about' : 'needed'} ${formatSeconds(record.needed_s)}`
  return (
    <span className="mt-1 block">
      Last: waited {formatSeconds(record.waited_s)}, {needed}
      {record.job ? ` (${record.job}, ${formatWhen(Date.parse(record.at))})` : ''}.
    </span>
  )
}

/** What was sent lately, to any phone. */
function Recent({ config }: { config: NotificationConfig }) {
  const recent = config.recent.slice(0, 5)
  if (recent.length === 0) return null
  return (
    <section className="space-y-2">
      <h3 className={heading}>Sent lately</h3>
      <ul className="space-y-2">
        {recent.map((sent) => (
          <li key={`${sent.at} ${sent.title}`} className="text-sm">
            <p className="font-medium">{sent.title}</p>
            <p className="text-muted">{sent.body}</p>
            <p className="text-xs text-muted">
              {formatWhen(Date.parse(sent.at))} ·{' '}
              {sent.phones === 0
                ? 'no phone wanted it'
                : sent.delivered === sent.phones
                  ? `to ${sent.phones} ${sent.phones === 1 ? 'phone' : 'phones'}`
                  : `to ${sent.delivered} of ${sent.phones} phones`}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}
