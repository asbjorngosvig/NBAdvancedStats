const AGES = Array.from({ length: 28 }, (_, i) => String(18 + i))

/** From one age to another, where both ends can be left open. The address holds them as `youngest` and `oldest`. */
export function AgeChoice({ youngest, oldest, set }: { youngest: string; oldest: string; set: (changes: Record<string, string | null>) => void }) {
  const menu = (name: string, value: string, open: string, change: (v: string | null) => void, fits: (age: string) => boolean) => (
    <select className="cursor-pointer rounded bg-raised px-1 font-semibold" aria-label={name} value={value} onChange={(e) => change(e.target.value || null)}>
      <option value="">{open}</option>
      {value && !AGES.includes(value) && <option>{value}</option>}
      {AGES.map((age) => <option key={age} disabled={!fits(age)}>{age}</option>)}
    </select>
  )
  return (
    <div role="group" aria-label="Age" className="control flex items-center gap-1 px-2!" title="How old the players are now">
      <span className="text-soft">Age</span>
      {menu("Youngest", youngest, "Any", (v) => set({ youngest: v }), (age) => !oldest || age <= oldest)}
      <span className="text-soft">to</span>
      {menu("Oldest", oldest, "Any", (v) => set({ oldest: v }), (age) => !youngest || age >= youngest)}
    </div>
  )
}
