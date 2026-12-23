import { useEffect, useState } from 'react'
import { errorText, useTrainingActions } from '../../api/actions'
import { SessionExpiredError } from '../../api/errors'
import { useTrainingPhotos, useTrainingStatus } from '../../api/queries'
import {
  HARD_CASES,
  type TrainingLabel,
  type TrainingPhoto,
  type TrainingStatus,
  trainingPhotoUrl,
} from '../../api/training'
import { formatWhen } from '../../lib/format'
import { buttonStyles } from '../ui/buttons'
import { Sheet } from '../ui/Sheet'
import { SwipeCard } from './SwipeCard'

const KIND_TEXT: Record<TrainingPhoto['kind'], string> = {
  before: 'Before the push-off',
  after: 'After the push-off',
  manual: 'Taken by hand',
}

/** What went wrong, for the sheet to show; none when the app is off to the sign-in screen. */
function problemText(err: unknown): string | null {
  return err instanceof SessionExpiredError ? null : errorText(err)
}

const LABEL_TEXT: Record<TrainingLabel, string> = {
  unsorted: 'Unsorted',
  empty: 'Empty',
  occupied: 'Occupied',
  discarded: 'Discarded',
}

/**
 * Training photos (PLAN §7.6), opened from About: sort the "after" photos
 * the capture service took into empty and occupied, see what's been
 * collected, and take a photo by hand for a hard case.
 */
export function TrainingSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Training photos">
      <TrainingContent />
    </Sheet>
  )
}

function TrainingContent() {
  const status = useTrainingStatus()

  if (status.isPending) return <p className="pb-4 text-muted">Connecting to the capture service…</p>
  if (status.isError) {
    return (
      <div className="space-y-3 pb-4">
        <p className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm">
          {status.error.message}
        </p>
        <button
          type="button"
          onClick={() => void status.refetch()}
          className={`${buttonStyles.secondary} w-full`}
        >
          Try again
        </button>
      </div>
    )
  }
  return (
    <div className="space-y-6 pb-4">
      <CaptureState status={status.data} />
      <Sorter />
      <Collected status={status.data} />
      <TakePhoto printers={status.data.printers} />
    </div>
  )
}

/** Whether photos are being taken, and the last problem if it's newer than the last photo. */
function CaptureState({ status }: { status: TrainingStatus }) {
  const names = status.printers.map((p) => p.name ?? `Printer ${p.id}`).join(', ')
  const lastPhoto = status.last_capture ? Date.parse(status.last_capture.at) : null
  const lastError = status.last_error ? Date.parse(status.last_error.at) : null
  const showError = lastError !== null && (lastPhoto === null || lastError > lastPhoto)

  return (
    <div className="space-y-2 text-sm">
      {status.bambuddy === 'connected' ? (
        <p className="text-muted">
          Taking photos on {names || 'no printers yet'}.{' '}
          {lastPhoto !== null ? `Last one ${formatWhen(lastPhoto)}.` : 'None taken yet.'}
        </p>
      ) : status.bambuddy === 'connecting' ? (
        <p className="text-muted">The capture service is connecting to Bambuddy…</p>
      ) : (
        <p className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2">
          The capture service can't reach Bambuddy, so no photos are being taken right now.
        </p>
      )}
      {showError && status.last_error && (
        <p className="text-muted">
          Last problem, {formatWhen(lastError)}: {status.last_error.message}
        </p>
      )}
    </div>
  )
}

/** The after photos to sort, one at a time: swipe right for empty, left for occupied. */
function Sorter() {
  const unsorted = useTrainingPhotos('unsorted')
  const { label } = useTrainingActions()
  /** Filed this time round: hidden at once, before the list is fetched again. */
  const [filed, setFiled] = useState<ReadonlySet<string>>(new Set())
  /** Hard-case tags picked per photo, until it's filed. */
  const [tagsById, setTagsById] = useState<Record<string, string[]>>({})
  const [last, setLast] = useState<{
    photo: TrainingPhoto
    label: TrainingLabel
    tags: string[]
  } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const pile = (unsorted.data ?? []).filter((photo) => !filed.has(photo.id))
  const current = pile[0]
  const nextId = pile[1]?.id

  // Fetch the next photo while this one is looked at.
  useEffect(() => {
    if (nextId) new Image().src = trainingPhotoUrl(nextId)
  }, [nextId])

  const setVisible = (id: string, visible: boolean) =>
    setFiled((current) => {
      const next = new Set(current)
      if (visible) next.delete(id)
      else next.add(id)
      return next
    })

  const file = (photo: TrainingPhoto, to: TrainingLabel) => {
    const tags = tagsById[photo.id] ?? photo.tags
    setVisible(photo.id, false)
    setLast({ photo, label: to, tags })
    setProblem(null)
    // On a failure the photo comes back to be sorted again.
    label.mutateAsync({ photo, label: to, tags }).catch((err: unknown) => {
      setVisible(photo.id, true)
      setLast((current) => (current?.photo.id === photo.id ? null : current))
      const text = problemText(err)
      setProblem(text && `Couldn't file that photo, so it's back to sort. ${text}`)
    })
  }

  const undo = () => {
    if (!last) return
    setLast(null)
    setProblem(null)
    label
      .mutateAsync({ photo: last.photo, label: 'unsorted', tags: last.tags })
      .then(() => setVisible(last.photo.id, true))
      .catch((err: unknown) => {
        const text = problemText(err)
        setProblem(
          text &&
            `Couldn't undo, so the photo stays ${LABEL_TEXT[last.label].toLowerCase()}. ${text}`,
        )
      })
  }

  if (unsorted.isPending) return <p className="text-muted">Loading the photos…</p>
  if (unsorted.isError) return <p className="text-danger">{unsorted.error.message}</p>

  const tags = current ? (tagsById[current.id] ?? current.tags) : []
  const toggleTag = (tag: string) =>
    current &&
    setTagsById({
      ...tagsById,
      [current.id]: tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag],
    })

  return (
    <section className="space-y-3">
      {current ? (
        <>
          <div className="flex items-baseline justify-between gap-3 text-sm text-muted">
            <span>{pile.length} to sort</span>
            <span aria-hidden>← Occupied · Empty →</span>
          </div>
          <SwipeCard
            key={current.id}
            left={<Stamp tone="warn">Occupied</Stamp>}
            right={<Stamp tone="ok">Empty</Stamp>}
            onSwipe={(side) => file(current, side === 'right' ? 'empty' : 'occupied')}
          >
            <img
              src={trainingPhotoUrl(current.id)}
              alt={`The plate ${KIND_TEXT[current.kind].toLowerCase()}`}
              draggable={false}
              className="aspect-video w-full rounded-2xl bg-surface-2 object-cover [-webkit-touch-callout:none]"
            />
          </SwipeCard>
          <PhotoDetails photo={current} />
          <fieldset className="space-y-2">
            <legend className="text-sm text-muted">Hard case? Tap what it shows (optional)</legend>
            <div className="flex flex-wrap gap-2">
              {HARD_CASES.map(({ tag, label: text }) => {
                const on = tags.includes(tag)
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleTag(tag)}
                    className={`min-h-11 rounded-full border px-3 text-sm font-medium ${
                      on ? 'border-accent bg-accent/10 text-accent' : 'border-line text-muted'
                    }`}
                  >
                    {text}
                  </button>
                )
              })}
            </div>
          </fieldset>
          <div className="grid grid-cols-[1fr_auto_1fr] gap-2 whitespace-nowrap">
            <button
              type="button"
              onClick={() => file(current, 'occupied')}
              className={buttonStyles.secondary}
            >
              ← Occupied
            </button>
            <button
              type="button"
              onClick={() => file(current, 'discarded')}
              className={`${buttonStyles.secondary} px-3 text-muted`}
            >
              Discard
            </button>
            <button
              type="button"
              onClick={() => file(current, 'empty')}
              className={buttonStyles.secondary}
            >
              Empty →
            </button>
          </div>
          <p className="text-sm text-muted">
            Anything left on the plate, even a thin string, is occupied. Discard a photo that's
            blurred, dark or blocked.
          </p>
        </>
      ) : (
        <p className="rounded-2xl border border-line bg-surface p-4 text-center text-muted">
          Nothing to sort. A new photo arrives here after each FarmLoop print.
        </p>
      )}
      {problem && (
        <p
          role="alert"
          className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm"
        >
          {problem}
        </p>
      )}
      {last && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl bg-surface-2 px-3 text-sm"
        >
          <span className="min-w-0 truncate">
            Filed as {LABEL_TEXT[last.label].toLowerCase()}
            {last.tags.length > 0 &&
              ` · ${last.tags.map((tag) => HARD_CASES.find((c) => c.tag === tag)?.label ?? tag).join(', ')}`}
          </span>
          <button
            type="button"
            onClick={undo}
            // One at a time, so the two can't reach the service the wrong way round.
            disabled={label.isPending}
            className="min-h-11 shrink-0 px-2 font-medium text-accent disabled:opacity-50"
          >
            Undo
          </button>
        </div>
      )}
    </section>
  )
}

function Stamp({ tone, children }: { tone: 'ok' | 'warn'; children: string }) {
  return (
    <span
      className={`rounded-lg border-2 bg-canvas/80 px-3 py-1 text-lg font-bold tracking-wide uppercase ${
        tone === 'ok' ? 'border-ok text-ok' : 'border-warn text-warn'
      }`}
    >
      {children}
    </span>
  )
}

/** What was printing, when, and the before photo to compare with. */
function PhotoDetails({ photo }: { photo: TrainingPhoto }) {
  const filament = [photo.filament_type, photo.plate_type && `on ${photo.plate_type}`]
    .filter(Boolean)
    .join(' ')
  return (
    <div className="flex items-start gap-3">
      {photo.pair && (
        <figure className="w-28 shrink-0 space-y-1">
          <img
            src={trainingPhotoUrl(photo.pair)}
            alt="The plate before the push-off"
            className="aspect-video w-full rounded-lg bg-surface-2 object-cover"
          />
          <figcaption className="text-xs text-muted">Before the push-off</figcaption>
        </figure>
      )}
      <div className="min-w-0 space-y-0.5 text-sm">
        <p className="truncate font-medium">{photo.job ?? 'No print'}</p>
        <p className="text-muted">
          {KIND_TEXT[photo.kind]} · {formatWhen(Date.parse(photo.taken_at))}
        </p>
        {filament && (
          <p className="flex items-center gap-1.5 text-muted">
            {photo.filament_color && (
              <span
                aria-hidden
                className="size-3.5 shrink-0 rounded-full border border-text/25"
                style={{ backgroundColor: photo.filament_color }}
              />
            )}
            <span className="truncate">{filament}</span>
          </p>
        )}
      </div>
    </div>
  )
}

/** How many photos each folder holds, and how well the hard cases are covered. */
function Collected({ status }: { status: TrainingStatus }) {
  const { counts, tags } = status
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold tracking-wide text-muted uppercase">Collected</h3>
      <dl className="grid grid-cols-3 gap-2 text-center">
        {(['empty', 'occupied', 'discarded'] as const).map((label) => (
          <div key={label} className="rounded-xl border border-line bg-surface p-2">
            <dd className="text-2xl font-semibold tabular-nums">{counts[label]}</dd>
            <dt className="text-xs text-muted">{LABEL_TEXT[label]}</dt>
          </div>
        ))}
      </dl>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-muted">
            <th className="py-1 font-normal">Hard cases</th>
            <th className="py-1 text-right font-normal">Occupied</th>
            <th className="py-1 text-right font-normal">Empty</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {HARD_CASES.map(({ tag, label }) => (
            <tr key={tag}>
              <td className="py-1.5">{label}</td>
              <td className="py-1.5 text-right tabular-nums">{tags.occupied[tag] ?? 0}</td>
              <td className="py-1.5 text-right tabular-nums">{tags.empty[tag] ?? 0}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-sm text-muted">
        Before photos are filed as occupied by themselves. On the Bambuddy server the photos are in
        the training folder beside docker-compose.yml, one folder per label.
      </p>
    </section>
  )
}

/** A photo of the plate as it is now, for a hard case set up by hand. */
function TakePhoto({ printers }: { printers: TrainingStatus['printers'] }) {
  const { capture } = useTrainingActions()
  const [printerId, setPrinterId] = useState<number | null>(null)
  const chosen = printerId ?? printers[0]?.id ?? null
  const problem = capture.isError ? problemText(capture.error) : null

  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold tracking-wide text-muted uppercase">Take a photo now</h3>
      <p className="text-sm text-muted">
        For a hard case set up by hand: black parts on the black plate, thin strings, small parts.
        The light goes on and the plate is photographed as it is, so put the bed at the same height
        as for the automatic photos. The photo joins the ones to sort.
      </p>
      {printers.length > 1 && (
        <select
          value={chosen ?? ''}
          onChange={(event) => setPrinterId(Number(event.target.value))}
          aria-label="Printer"
          className="min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-text"
        >
          {printers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name ?? `Printer ${p.id}`}
            </option>
          ))}
        </select>
      )}
      <button
        type="button"
        disabled={chosen === null || capture.isPending}
        onClick={() => chosen !== null && capture.mutate(chosen)}
        className={`${buttonStyles.secondary} w-full`}
      >
        {capture.isPending ? 'Taking the photo…' : 'Take a photo now'}
      </button>
      {capture.isSuccess && (
        <p role="status" className="text-sm text-ok">
          Photo taken. It’s with the ones to sort.
        </p>
      )}
      {problem && (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      )}
    </section>
  )
}
