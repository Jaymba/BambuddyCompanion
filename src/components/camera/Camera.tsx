import { useEffect, useRef, useState } from 'react'
import { CAMERA_FPS_OPTIONS, type CameraFps } from '../../config'
import { formatHourlyData } from '../../lib/format'
import { usePageVisible } from '../../lib/usePageVisible'
import { useHoldUpdates } from '../../state/updates'
import { Segmented } from '../Segmented'
import { cameraBytesPerSecond, type CameraMode, useCameraPrefs } from './cameraPrefs'
import { LiveFeed } from './LiveFeed'
import { SnapshotFeed } from './SnapshotFeed'

const MODE_OPTIONS = [
  { value: 'snapshot', label: 'Snapshot' },
  { value: 'live', label: 'Live' },
] as const

const FPS_OPTIONS = CAMERA_FPS_OPTIONS.map((fps) => ({ value: fps, label: `${fps} fps` }))

/**
 * Camera on top of the printer view: Snapshot or Live, a frame-rate choice for
 * Live, and tap for full screen. Full screen is a CSS overlay (iPhone Safari
 * has no Fullscreen API for images) that turns with the phone. The same <img>
 * stays mounted when switching, so the stream isn't reopened.
 */
export function Camera({
  printerId,
  rotation,
  unavailableReason,
}: {
  printerId: number
  rotation: number | null | undefined
  /** Why the camera can't run right now (printer offline, still loading), or null. */
  unavailableReason: string | null
}) {
  const [prefs, setPrefs] = useCameraPrefs()
  const [expanded, setExpanded] = useState(false)
  useHoldUpdates(expanded)
  const visible = usePageVisible()
  const freshStreamRef = useRef(false)
  const active = visible && !unavailableReason

  useEffect(() => {
    if (!expanded) return
    const root = document.documentElement
    const previous = root.style.overflow
    root.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      root.style.overflow = previous
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [expanded])

  const setMode = (mode: CameraMode) => setPrefs({ ...prefs, mode })
  const setFps = (fps: CameraFps) => {
    if (fps === prefs.fps) return
    freshStreamRef.current = true
    setPrefs({ ...prefs, fps })
  }

  const label = prefs.mode === 'live' ? `Live · ${prefs.fps} fps` : 'Snapshot'

  return (
    <section aria-label="Camera" className="space-y-2">
      <div
        className={
          expanded
            ? // m-0: the section's space-y margin would otherwise shorten the overlay.
              'inset-safe fixed inset-0 z-50 m-0 bg-black'
            : 'relative aspect-video overflow-hidden rounded-2xl bg-black'
        }
      >
        {/* Same element in both layouts, so the <img> inside is never remounted. */}
        <div className="relative size-full overflow-hidden" style={{ containerType: 'size' }}>
          {unavailableReason ? (
            <p className="absolute inset-0 flex items-center justify-center px-4 text-center text-sm text-white/70">
              {unavailableReason}
            </p>
          ) : prefs.mode === 'live' ? (
            <LiveFeed
              printerId={printerId}
              fps={prefs.fps}
              active={active}
              rotation={rotation}
              freshStreamRef={freshStreamRef}
            />
          ) : (
            <SnapshotFeed printerId={printerId} active={active} rotation={rotation} />
          )}

          {!unavailableReason && (
            <span className="pointer-events-none absolute top-2 left-2 z-10 rounded-md bg-black/60 px-2 py-0.5 text-xs text-white">
              {label}
            </span>
          )}

          {expanded ? (
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label="Close full screen"
              className="absolute top-2 right-2 z-20 flex size-11 items-center justify-center rounded-full bg-black/60 text-white active:bg-black/80"
            >
              <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
                <path
                  d="M6 6l12 12M18 6L6 18"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          ) : (
            !unavailableReason && (
              <button
                type="button"
                onClick={() => setExpanded(true)}
                aria-label="Show camera full screen"
                className="absolute inset-0 z-5 cursor-zoom-in"
              />
            )
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          label="Camera mode"
          options={MODE_OPTIONS}
          value={prefs.mode}
          onChange={setMode}
        />
        {prefs.mode === 'live' && (
          <Segmented label="Frame rate" options={FPS_OPTIONS} value={prefs.fps} onChange={setFps} />
        )}
      </div>
      <p className="text-xs text-muted">
        {prefs.mode === 'live'
          ? `Live video uses ${formatHourlyData(cameraBytesPerSecond(prefs))}.`
          : `A new picture every few seconds, ${formatHourlyData(cameraBytesPerSecond(prefs))}.`}{' '}
        Stops when you leave the app.
      </p>
    </section>
  )
}
