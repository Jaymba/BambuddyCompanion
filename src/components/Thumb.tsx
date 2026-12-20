import { useState } from 'react'

/** A print thumbnail. Falls back to an empty tile when there is none. */
export function Thumb({ src, className = 'size-16' }: { src: string | null; className?: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const base = `${className} shrink-0 rounded-xl bg-surface-2`

  if (!src || failedSrc === src) return <div aria-hidden className={base} />
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      className={`${base} object-contain`}
      onError={() => setFailedSrc(src)}
    />
  )
}
