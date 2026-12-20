/** A row of mutually exclusive buttons (iOS-style segmented control). */
export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-xl bg-surface-2 p-1">
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={`min-h-10 rounded-lg px-3 text-sm font-medium transition-colors ${
              selected ? 'bg-surface text-text shadow-sm' : 'text-muted active:text-text'
            }`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
