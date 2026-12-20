import type { ReactNode } from 'react'

const TITLE_TONES = {
  muted: 'text-muted',
  warn: 'text-warn',
  danger: 'text-danger',
  ok: 'text-ok',
} as const

export function Card({
  title,
  aside,
  tone = 'muted',
  children,
}: {
  title: string
  aside?: ReactNode
  tone?: keyof typeof TITLE_TONES
  children: ReactNode
}) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-4">
      <header className="mb-3 flex items-center justify-between gap-3">
        <h2 className={`text-sm font-semibold tracking-wide uppercase ${TITLE_TONES[tone]}`}>
          {title}
        </h2>
        {aside}
      </header>
      {children}
    </section>
  )
}
