import type { ReactNode } from 'react'

export type Tab = 'printer' | 'queue' | 'library' | 'ams'

const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  {
    id: 'printer',
    label: 'Printer',
    icon: (
      <path d="M5 4h14v12H5zM3 16h18v4H3zM9 10h6" strokeLinejoin="round" strokeLinecap="round" />
    ),
  },
  {
    id: 'queue',
    label: 'Queue',
    icon: <path d="M4 6h16M4 12h16M4 18h10" strokeLinecap="round" />,
  },
  {
    id: 'library',
    label: 'Library',
    icon: (
      <path
        d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"
        strokeLinejoin="round"
      />
    ),
  },
  {
    id: 'ams',
    label: 'AMS',
    // A spool, seen from the side.
    icon: (
      <path
        d="M6 4h12M6 20h12M8 4v16M16 4v16M8 9h8M8 13h8M8 17h8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    ),
  },
]

/** Bottom tab bar, within thumb reach. */
export function TabBar({ tab, onChange }: { tab: Tab; onChange: (tab: Tab) => void }) {
  return (
    <nav
      aria-label="Sections"
      className="tabbar-safe px-safe fixed inset-x-0 bottom-0 z-20 border-t border-line bg-canvas/90 backdrop-blur"
    >
      <ul className="mx-auto flex max-w-xl">
        {TABS.map((item) => {
          const selected = item.id === tab
          return (
            <li key={item.id} className="flex-1">
              <button
                type="button"
                onClick={() => onChange(item.id)}
                aria-current={selected ? 'page' : undefined}
                className={`flex min-h-14 w-full flex-col items-center justify-center gap-0.5 text-xs font-medium ${
                  selected ? 'text-accent' : 'text-muted active:text-text'
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  className="size-6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  aria-hidden
                >
                  {item.icon}
                </svg>
                {item.label}
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
