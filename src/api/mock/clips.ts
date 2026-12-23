// The capture service's clips in mock mode (PLAN §7.7): the print under way
// being recorded, and clips of jobs in the Queue's Done list. Mock mode has
// posters but no video.
// `?scenario=capture-down`: the service isn't running.
// `?scenario=clips-off`: it runs, but can't record (no ffmpeg); saved clips still show.
// `?scenario=idle`, `plate` or `failed`: nothing printing, so nothing recording.
import { CAPTURE_NOT_RUNNING } from '../captureService'
import type { Clip, ClipList } from '../clips'
import { ApiError, OfflineError } from '../errors'

const scenario = new URLSearchParams(window.location.search).get('scenario')
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

function clip(
  minutes: number,
  reason: Clip['reason'],
  job: string,
  queueItemId: number | null,
  seconds = 190,
): Clip {
  const triggerAt = minutesAgo(minutes)
  return {
    id: `${triggerAt.replace(/[:.]/g, '-')}_p1_${reason}`,
    reason,
    printer_id: 1,
    printer_name: 'P2S',
    job,
    queue_item_id: queueItemId,
    trigger_at: triggerAt,
    started_at: minutesAgo(minutes + (seconds - 10) / 60),
    ended_at: minutesAgo(minutes - 10 / 60),
    duration_s: seconds,
    frames: seconds * 5,
    fps: 5,
    bytes: seconds * 70_000,
  }
}

/** Newest first, as the service lists them. */
const clips: Clip[] = [
  clip(90, 'finish', 'Cable clips', 21),
  clip(170, 'finish', 'Cable clips', 20),
  clip(60 * 26, 'fail', 'Spool holder', 19),
  // Paused (filament ran out) before it failed.
  clip(60 * 26 + 48, 'pause', 'Spool holder', 19),
  // Started on the printer's screen: no queue job.
  clip(60 * 75, 'finish', 'Nozzle wipe test', null, 95),
]

function list(): ClipList {
  const off = scenario === 'clips-off'
  const printing = !off && !['idle', 'plate', 'failed', 'offline'].includes(scenario ?? '')
  return {
    status: {
      enabled: !off,
      off_reason: off
        ? "Can't run ffmpeg (ffmpeg), so no clips are being recorded: spawn ffmpeg ENOENT"
        : null,
      printers: [
        {
          printer_id: 1,
          printer_name: 'P2S',
          recording: printing,
          camera_down: false,
          saving: false,
          buffered_s: printing ? 195 : 0,
          buffered_bytes: printing ? 230_000_000 : 0,
        },
      ],
      last_clip: { id: clips[0].id, at: clips[0].trigger_at },
      last_error: null,
      clip_seconds: 180,
      fps: 5,
      keep_days: 30,
      max_bytes: 20e9,
      count: clips.length,
      bytes: clips.reduce((sum, c) => sum + c.bytes, 0),
    },
    clips,
  }
}

export async function mockClipsRequest<T>(method: 'GET' | 'POST', path: string): Promise<T> {
  await delay(200)
  if (scenario === 'capture-down') throw new OfflineError(CAPTURE_NOT_RUNNING)
  if (method === 'GET' && path === '/list') return structuredClone(list()) as T
  throw new ApiError(404, `[mock] No clips fixture for ${method} ${path}`)
}
