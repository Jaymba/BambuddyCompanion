/** A row of mutually exclusive buttons (iOS-style segmented control). */
export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
  fill = false,
}: {
  label: string
  options: readonly { value: T; label: string }[]
  /** Null selects nothing (the value isn't known yet). */
  value: T | null
  onChange: (value: T) => void
  /** Stretch across the width, the options sharing it equally. */
  fill?: boolean
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`${fill ? 'flex w-full' : 'inline-flex'} rounded-xl bg-surface-2 p-1`}
    >
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={`min-h-10 rounded-lg text-sm font-medium transition-colors ${
              fill ? 'min-w-0 flex-1 px-1' : 'px-3'
            } ${selected ? 'bg-surface text-text shadow-sm' : 'text-muted active:text-text'}`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
