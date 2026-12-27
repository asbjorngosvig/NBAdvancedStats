/** Hides players who will probably not be allowed to win season awards. The address holds the choice as `awards=1`. */
export function AwardsToggle({ on, change }: { on: boolean; change: (value: string | null) => void }) {
  return (
    <label className="flex items-center gap-2 px-1"
      title="MVP, All-NBA and most other awards require 65 games. Hides players who won't get there at their current pace.">
      <input type="checkbox" className="size-4 accent-(--accent)" checked={on} onChange={(e) => change(e.target.checked ? "1" : null)} />
      Award eligible only
    </label>
  )
}
