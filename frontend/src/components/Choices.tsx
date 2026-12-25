export function Choices<T extends string>({ label, options, value, onChange }: {
  label: string; options: [T, string][]; value: T; onChange: (v: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex h-[34px] overflow-hidden rounded-md bg-raised p-0.5">
      {options.map(([id, name]) => (
        <button key={id} aria-pressed={id === value} onClick={() => onChange(id)}
          className={`rounded px-2.5 max-sm:px-1.5 font-semibold whitespace-nowrap -outline-offset-2 ${id === value ? "bg-accent text-on-accent" : "text-soft hover:text-ink"}`}>
          {name}
        </button>
      ))}
    </div>
  )
}
