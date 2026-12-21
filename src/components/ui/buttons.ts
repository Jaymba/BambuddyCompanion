// Button looks, shared so every action has the same size and weight. All are
// at least 44 px tall for thumbs (PLAN §8).

const BASE =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 text-base font-semibold select-none transition-opacity active:opacity-80 disabled:opacity-50'

export const buttonStyles = {
  primary: `${BASE} bg-accent text-accent-ink`,
  secondary: `${BASE} border border-line bg-surface-2 text-text`,
  danger: `${BASE} bg-danger text-white`,
  dangerOutline: `${BASE} border border-danger/50 bg-danger/10 text-danger`,
} as const

export type ButtonStyle = keyof typeof buttonStyles
