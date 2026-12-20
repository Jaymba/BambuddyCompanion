import type { CSSProperties } from 'react'

/**
 * Bambuddy's per-printer camera rotation, applied to the <img>. The frame's
 * container sets `container-type: size`, so a quarter turn can swap width and
 * height with cqw/cqh units and still fit inside it.
 */
export function rotationStyle(rotation: number | null | undefined): CSSProperties | undefined {
  const degrees = (((rotation ?? 0) % 360) + 360) % 360
  if (degrees === 90 || degrees === 270) {
    return {
      position: 'absolute',
      left: '50%',
      top: '50%',
      width: '100cqh',
      height: '100cqw',
      transform: `translate(-50%, -50%) rotate(${degrees}deg)`,
    }
  }
  if (degrees === 180) return { transform: 'rotate(180deg)' }
  return undefined
}
