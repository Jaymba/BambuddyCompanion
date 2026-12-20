import { useEffect, useRef, useState } from 'react'
import { BLANK_IMAGE, cameraStreamUrl, requestCameraStop } from '../api/camera'
import { CAMERA_FPS } from '../config'

/**
 * Phase 0 camera test: proves MJPEG streams through the tunnel and nginx, and
 * that it stops when you leave the app. Teardown order matters: drop the
 * connection first, then tell Bambuddy (it ignores /stop while a viewer is attached).
 */
export function CameraCheck({ printerId }: { printerId: number }) {
  const [on, setOn] = useState(false)
  const [failed, setFailed] = useState(false)
  const imgRef = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const img = imgRef.current
    if (!on || !img) return

    let stopped = false
    const stop = () => {
      if (stopped) return
      stopped = true
      img.src = BLANK_IMAGE
      requestCameraStop(printerId)
    }
    // Stop synchronously: iOS may freeze the page before React re-renders.
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stop()
        setOn(false)
      }
    }

    img.src = cameraStreamUrl(printerId)
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('pagehide', stop)
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [on, printerId])

  const start = () => {
    setFailed(false)
    setOn(true)
  }

  return (
    <div className="space-y-2">
      {on && (
        <div className="relative aspect-video overflow-hidden rounded-xl bg-black">
          <img
            ref={imgRef}
            alt="Live camera"
            className="size-full object-contain"
            onError={() => setFailed(true)}
          />
          <span className="absolute top-2 left-2 rounded-md bg-black/60 px-2 py-0.5 text-xs text-white">
            Live · {CAMERA_FPS} fps
          </span>
          {failed && (
            <p className="absolute inset-0 flex items-center justify-center text-sm text-white/80">
              Camera unavailable
            </p>
          )}
        </div>
      )}
      <button
        type="button"
        onClick={on ? () => setOn(false) : start}
        className="min-h-11 w-full rounded-xl border border-line bg-surface-2 px-4 text-base font-medium active:opacity-80"
      >
        {on ? 'Stop camera' : 'Test camera'}
      </button>
      {on && (
        <p className="text-center text-xs text-muted">
          The stream stops by itself when you leave the app.
        </p>
      )}
    </div>
  )
}
