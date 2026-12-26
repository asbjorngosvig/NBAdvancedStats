/** Hides players who will probably not be allowed to win season awards. The address holds the choice as `awards=1`. */
export function AwardsToggle({ on, change }: { on: boolean; change: (value: string | null) => void }) {
  return (
    <label className="flex items-center gap-2 px-1"
      title="MVP, All-NBA and most other season awards need 65 games, normally with at least 20 minutes. This hides players who can't reach that anymore, or won't at their current pace.">
      <input type="checkbox" className="size-4 accent-(--accent)" checked={on} onChange={(e) => change(e.target.checked ? "1" : null)} />
      Award eligible only
    </label>
  )
}
