import type { ReactNode } from "react"
import { useAddress } from "../lib/address"
import { LAST_10, usePeriod, useSeasons } from "../lib/period"

/** Chooses which games the stats on a page are about. The address holds the choice as `season`.
 *
 *  `only`: the seasons worth choosing, for the page of a player. `set`: from the page's own useAddress().
 *  `alone`: it is on the background instead of in a box. */
export function PeriodChoice({ only, alone = false, set }: { only?: string[]; alone?: boolean; set?: (changes: Record<string, string | null>, undo?: boolean) => void }) {
  const { value } = usePeriod(), seasons = useSeasons(), [, change] = useAddress()
  const [now, ...before] = seasons ?? []
  const earlier = before.map((s) => s.season).filter((s) => !only || s === value || only.includes(s))
  const known = !value || value === LAST_10 || earlier.includes(value) || value === now?.season
  return (
    <select className={`control ${alone ? "border-line! bg-surface! font-semibold hover:border-bar!" : ""}`} aria-label="Season" value={value === now?.season ? "" : value}
      title="Which games the stats are from. The last 10 are those that each team, and each player, played last."
      onChange={(e) => (set ?? change)({ season: e.target.value || null }, true)}>
      <option value="">This season</option>
      {(now?.last_10 || value === LAST_10) && <option value={LAST_10}>Last 10 games</option>}
      {!known && <option value={value}>{/^\d{4}-\d{2}$/.test(value) ? value : "Unknown season"}</option>}
      {earlier.length > 0 && <optgroup label="Earlier seasons">{earlier.map((s) => <option key={s}>{s}</option>)}</optgroup>}
    </select>
  )
}

/** The choice above the page of a player or team, with a few words about what is not there for it. */
export function PeriodBar({ only, children }: { only?: string[]; children?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
      <PeriodChoice only={only} alone />
      {children && <p className="text-[13px] text-soft">{children}</p>}
    </div>
  )
}
