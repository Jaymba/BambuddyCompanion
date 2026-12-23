import { type RefObject, useEffect, useRef, useState } from 'react'
import {
  BLANK_IMAGE,
  cameraStreamUrl,
  releaseCameraStream,
  requestCameraStop,
} from '../../api/camera'
import { rotationStyle } from './rotation'

/**
 * The MJPEG stream in an <img>. Runs only while `active` (app visible, printer
 * connected). Teardown order matters: drop the connection first, then tell
 * Bambuddy, which ignores the stop while a viewer is still attached (PLAN §5.2).
 */
export function LiveFeed({
  printerId,
  fps,
  active,
  rotation,
  freshStreamRef,
}: {
  printerId: number
  fps: number
  active: boolean
  rotation: number | null | undefined
  /** Set when the frame rate changes: end the old stream before starting the new one. */
  freshStreamRef: RefObject<boolean>
}) {
  const imgRef = useRef<HTMLImageElement>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  // The frame rate a switch couldn't apply, because someone else is watching the same stream.
  const [sharedAt, setSharedAt] = useState<number | null>(null)
  const running = active && !failed

  useEffect(() => {
    const img = imgRef.current
    if (!running || !img) return

    let stopped = false
    const stop = () => {
      if (stopped) return
      stopped = true
      img.src = BLANK_IMAGE
      requestCameraStop(printerId)
    }
    // Stop synchronously: iOS may freeze the page before React re-renders.
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') stop()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('pagehide', stop)

    const start = async () => {
      if (freshStreamRef.current) {
        freshStreamRef.current = false
        const released = await releaseCameraStream(printerId)
        setSharedAt(released ? null : fps)
      }
      if (!stopped) img.src = cameraStreamUrl(printerId, fps)
    }
    void start()

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [running, printerId, fps, attempt, freshStreamRef])

  return (
    <>
      {running && <Spinner />}
      <img
        ref={imgRef}
        src={BLANK_IMAGE}
        alt="Live camera"
        className="relative size-full object-contain"
        style={rotationStyle(rotation)}
        onError={() => setFailed(true)}
      />
      {sharedAt === fps && !failed && (
        <span className="pointer-events-none absolute right-2 bottom-2 left-2 z-10 rounded-md bg-black/60 px-2 py-1 text-xs text-white">
          Someone else is watching this camera (the clip recorder during a print, or Bambuddy's own
          page), so the video keeps their frame rate.
        </span>
      )}
      {failed && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-black/70 text-sm text-white">
          <p>Camera unavailable</p>
          <button
            type="button"
            onClick={() => {
              setFailed(false)
              setAttempt((n) => n + 1)
            }}
            className="min-h-11 rounded-xl bg-white/15 px-4 font-medium active:bg-white/25"
          >
            Try again
          </button>
        </div>
      )}
    </>
  )
}

/** Sits behind the <img>: visible until the first frame paints over it. */
export function Spinner() {
  return (
    <span
      aria-hidden
      className="absolute top-1/2 left-1/2 size-6 -translate-1/2 animate-spin rounded-full border-2 border-white/25 border-t-white/80"
    />
  )
}
