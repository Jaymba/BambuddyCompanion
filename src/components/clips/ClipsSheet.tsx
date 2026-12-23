import { useState } from 'react'
import { type Clip, clipPosterUrl, type ClipStatus, clipVideoUrl } from '../../api/clips'
import { useClips } from '../../api/queries'
import { formatBytes, formatClipLength, formatWhen } from '../../lib/format'
import { Badge } from '../queue/QueueCard'
import { buttonStyles } from '../ui/buttons'
import { Sheet } from '../ui/Sheet'

const REASON: Record<Clip['reason'], { label: string; tone: 'ok' | 'danger' | 'warn' }> = {
  finish: { label: 'Finished', tone: 'ok' },
  fail: { label: 'Failed', tone: 'danger' },
  pause: { label: 'Paused', tone: 'warn' },
}

/** The queue job whose clips to show; without one, every clip. */
export interface ClipsJob {
  queueItemId: number
  name: string
}

/**
 * Clips of the last minutes before a print finished, failed or paused
 * (PLAN §7.7): one job's, from the Queue's Done list, or all of them, with
 * what's being recorded, from About.
 */
export function ClipsSheet({
  open,
  onClose,
  job = null,
}: {
  open: boolean
  onClose: () => void
  job?: ClipsJob | null
}) {
  return (
    <Sheet open={open} onClose={onClose} title={job ? job.name : 'Print clips'}>
      <ClipsContent job={job} />
    </Sheet>
  )
}

function ClipsContent({ job }: { job: ClipsJob | null }) {
  const query = useClips(10_000)

  if (query.isPending) return <p className="pb-4 text-muted">Loading the clips…</p>
  if (query.isError) {
    return (
      <div className="space-y-3 pb-4">
        <p className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm">
          {query.error.message}
        </p>
        <button
          type="button"
          onClick={() => void query.refetch()}
          className={`${buttonStyles.secondary} w-full`}
        >
          Try again
        </button>
      </div>
    )
  }

  const { status, clips } = query.data
  if (job) {
    // In the order they happened: a pause, then how it ended.
    const mine = clips.filter((clip) => clip.queue_item_id === job.queueItemId).reverse()
    return (
      <div className="space-y-6 pb-4">
        {mine.length === 0 ? (
          <p className="text-muted">
            There's no clip of this job any more: the oldest are deleted after {limitsText(status)}.
          </p>
        ) : (
          mine.map((clip) => <ClipPlayer key={clip.id} clip={clip} autoPlay={mine.length === 1} />)
        )}
      </div>
    )
  }
  return (
    <div className="space-y-6 pb-4">
      <RecordingState status={status} />
      <AllClips clips={clips} />
      <p className="text-sm text-muted">
        {status.count === 1 ? '1 clip' : `${status.count} clips`}, {formatBytes(status.bytes)}. Each
        is the last {formatClipLength(status.clip_seconds)} before a print finished, failed or
        paused. The oldest are deleted after {limitsText(status)}. While a print is recorded, the
        camera stream is shared at {status.fps} fps, so the Printer tab's Live view can't change
        rate.
      </p>
    </div>
  )
}

function limitsText({ keep_days, max_bytes }: ClipStatus): string {
  const days = keep_days > 0 ? `${keep_days} days` : null
  const size = max_bytes > 0 ? `${formatBytes(max_bytes)} of them` : null
  return [days, size].filter(Boolean).join(' or past ') || 'a while'
}

/** Whether each printer is being recorded, and why not. */
function RecordingState({ status }: { status: ClipStatus }) {
  if (!status.enabled) {
    return (
      <p className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm">
        No clips are being recorded. {status.off_reason}
      </p>
    )
  }
  const lastClip = status.last_clip ? Date.parse(status.last_clip.at) : null
  const lastError = status.last_error ? Date.parse(status.last_error.at) : null
  const showError = lastError !== null && (lastClip === null || lastError > lastClip)
  return (
    <div className="space-y-2 text-sm">
      {status.printers.map((printer) => {
        const name = printer.printer_name ?? `Printer ${printer.printer_id}`
        if (printer.camera_down) {
          return (
            <p
              key={printer.printer_id}
              className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2"
            >
              Can't get {name}'s camera, so this print isn't being recorded. Trying again.
            </p>
          )
        }
        return (
          <p key={printer.printer_id} className="flex items-center gap-2 text-muted">
            {printer.recording && (
              <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-danger" />
            )}
            {printer.saving
              ? `Saving a clip of ${name}…`
              : printer.recording
                ? printer.buffered_s >= status.clip_seconds
                  ? `Recording ${name}: keeping the last ${formatClipLength(status.clip_seconds)}.`
                  : `Recording ${name}: ${formatClipLength(printer.buffered_s)} so far.`
                : `${name} isn't printing, so nothing is being recorded.`}
          </p>
        )
      })}
      {showError && status.last_error && (
        <p className="text-muted">
          Last problem, {formatWhen(lastError)}: {status.last_error.message}
        </p>
      )}
    </div>
  )
}

/** Every clip, newest first; tap one to play it. */
function AllClips({ clips }: { clips: Clip[] }) {
  const [playing, setPlaying] = useState<string | null>(null)
  if (clips.length === 0) {
    return (
      <p className="rounded-2xl border border-line bg-surface p-4 text-center text-muted">
        No clips yet. One is saved when a print finishes, fails or pauses.
      </p>
    )
  }
  return (
    <ul className="space-y-3">
      {clips.map((clip) =>
        clip.id === playing ? (
          <li key={clip.id}>
            <ClipPlayer clip={clip} autoPlay showJob />
          </li>
        ) : (
          <li key={clip.id}>
            <button
              type="button"
              onClick={() => setPlaying(clip.id)}
              className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface p-2 text-left active:opacity-80"
            >
              <span className="relative w-28 shrink-0">
                <img
                  src={clipPosterUrl(clip.id)}
                  alt=""
                  loading="lazy"
                  className="aspect-video w-full rounded-lg bg-surface-2 object-cover"
                />
                <PlayIcon className="absolute inset-0 m-auto size-7 text-white drop-shadow" />
              </span>
              <span className="min-w-0 space-y-1">
                <span className="block truncate font-medium">{clip.job ?? 'Unknown print'}</span>
                <ClipFacts clip={clip} />
              </span>
            </button>
          </li>
        ),
      )}
    </ul>
  )
}

function ClipFacts({ clip }: { clip: Clip }) {
  const reason = REASON[clip.reason]
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
      <Badge tone={reason.tone}>{reason.label}</Badge>
      <span>{formatWhen(Date.parse(clip.trigger_at))}</span>
      <span className="tabular-nums">{formatClipLength(clip.duration_s)}</span>
    </span>
  )
}

/** One clip's video, with what it shows and a way to keep it. */
function ClipPlayer({
  clip,
  autoPlay = false,
  showJob = false,
}: {
  clip: Clip
  autoPlay?: boolean
  showJob?: boolean
}) {
  const src = clipVideoUrl(clip.id)
  const fileName = `${clip.job ?? 'Print'} ${clip.trigger_at.slice(0, 16).replace('T', ' ')} ${REASON[clip.reason].label.toLowerCase()}.mp4`
  return (
    <figure className="space-y-2">
      {src ? (
        <video
          src={src}
          poster={clipPosterUrl(clip.id)}
          controls
          playsInline
          muted
          autoPlay={autoPlay}
          preload="metadata"
          aria-label={`Clip of ${clip.job ?? 'the print'}`}
          className="aspect-video w-full rounded-xl bg-black object-contain"
        />
      ) : (
        <div className="relative">
          <img
            src={clipPosterUrl(clip.id)}
            alt={`Clip of ${clip.job ?? 'the print'}`}
            className="aspect-video w-full rounded-xl bg-surface-2 object-cover"
          />
          <span className="absolute right-2 bottom-2 left-2 rounded-md bg-black/60 px-2 py-1 text-xs text-white">
            Mock mode has no video.
          </span>
        </div>
      )}
      <figcaption className="flex items-start justify-between gap-3">
        <span className="min-w-0 space-y-1">
          {showJob && (
            <span className="block truncate font-medium">{clip.job ?? 'Unknown print'}</span>
          )}
          <ClipFacts clip={clip} />
        </span>
        {src && (
          <a
            href={src}
            download={fileName}
            className="min-h-11 shrink-0 content-center px-2 text-sm font-medium text-accent"
          >
            Download · {formatBytes(clip.bytes)}
          </a>
        )}
      </figcaption>
    </figure>
  )
}

export function PlayIcon({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className}>
      <path
        d="M8 5.5v13a.5.5 0 0 0 .77.42l10.2-6.5a.5.5 0 0 0 0-.84L8.77 5.08A.5.5 0 0 0 8 5.5Z"
        fill="currentColor"
      />
    </svg>
  )
}
