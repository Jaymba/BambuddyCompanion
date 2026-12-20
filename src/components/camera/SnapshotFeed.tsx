import { useEffect, useState } from 'react'
import { isAbortError } from '../../api/errors'
import { getCameraSnapshot } from '../../api/endpoints'
import { SNAPSHOT_INTERVAL_MS, SNAPSHOT_RETRY_MS } from '../../config'
import { formatAgo } from '../../lib/format'
import { useNow } from '../../lib/useNow'
import { Spinner } from './LiveFeed'
import { rotationStyle } from './rotation'

interface Frame {
  url: string
  at: number
}

/**
 * A still that refreshes every few seconds. Each capture takes Bambuddy about
 * 2.5 s, so the next one is requested only after the last has arrived.
 * Snapshots hold no stream open, so there is nothing to stop when leaving.
 */
export function SnapshotFeed({
  printerId,
  active,
  rotation,
}: {
  printerId: number
  active: boolean
  rotation: number | null | undefined
}) {
  const [frame, setFrame] = useState<Frame | null>(null)
  const [failing, setFailing] = useState(false)
  const now = useNow(1000)

  // Free each frame's memory once the next one has replaced it.
  useEffect(() => {
    if (!frame) return
    return () => URL.revokeObjectURL(frame.url)
  }, [frame])

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    let timer: number | undefined

    const load = async () => {
      let delay = SNAPSHOT_INTERVAL_MS
      try {
        const blob = await getCameraSnapshot(printerId, controller.signal)
        if (controller.signal.aborted) return
        setFrame({ url: URL.createObjectURL(blob), at: Date.now() })
        setFailing(false)
      } catch (err) {
        if (controller.signal.aborted || isAbortError(err)) return
        setFailing(true)
        delay = SNAPSHOT_RETRY_MS
      }
      timer = window.setTimeout(() => void load(), delay)
    }
    void load()

    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [active, printerId])

  return (
    <>
      {!frame && !failing && active && <Spinner />}
      {frame && (
        <img
          src={frame.url}
          alt="Camera snapshot"
          className="relative size-full object-contain"
          style={rotationStyle(rotation)}
        />
      )}
      {!frame && failing && (
        <p className="absolute inset-0 flex items-center justify-center text-sm text-white/80">
          Camera unavailable. Retrying…
        </p>
      )}
      {frame && (
        <span className="pointer-events-none absolute bottom-2 left-2 z-10 rounded-md bg-black/60 px-2 py-0.5 text-xs text-white tabular-nums">
          {failing ? `Can't refresh · ${formatAgo(frame.at, now)}` : formatAgo(frame.at, now)}
        </span>
      )}
    </>
  )
}
