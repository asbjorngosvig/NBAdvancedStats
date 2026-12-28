import { useAddress } from "../lib/address"
import { Choices } from "./Choices"
import { LAST_10, usePeriod, useSeasons } from "../lib/period"

type Set = (changes: Record<string, string | null>, undo?: boolean) => void
/** Of an earlier season that is chosen but not known. */
const nameOf = (season: string) => (/^\d{4}-\d{2}$/.test(season) ? season : "Unknown season")

/** Chooses which games the stats on a page are about. The address holds the choice as `season`.
 *
 *  `set`: from the page's own useAddress(). `alone`: it is on the background instead of in a box. */
export function PeriodChoice({ alone = false, set }: { alone?: boolean; set?: Set }) {
  const { value } = usePeriod(), seasons = useSeasons(), [, change] = useAddress()
  const [now, ...before] = seasons ?? []
  const earlier = before.map((s) => s.season)
  const known = !value || value === LAST_10 || earlier.includes(value) || value === now?.season
  return (
    <select className={`control ${alone ? "border-line! bg-surface! font-semibold hover:border-bar!" : ""}`} aria-label="Season" value={value === now?.season ? "" : value}
      title="Last 10 means each player's or team's own last 10 games"
      onChange={(e) => (set ?? change)({ season: e.target.value || null }, true)}>
      <option value="">This season</option>
      {(now?.last_10 || value === LAST_10) && <option value={LAST_10}>Last 10 games</option>}
      {!known && <option value={value}>{nameOf(value)}</option>}
      {earlier.length > 0 && <optgroup label="Earlier seasons">{earlier.map((s) => <option key={s}>{s}</option>)}</optgroup>}
    </select>
  )
}

/** The choice above the page of a team. */
export const PeriodBar = () => <div className="mb-3 flex"><PeriodChoice alone /></div>

/** The same choice in the open, for the page of a player: buttons, and a menu with the earlier seasons in `only`. */
export function PeriodButtons({ only, set }: { only?: string[]; set: Set }) {
  const { value } = usePeriod(), [now, ...before] = useSeasons() ?? []
  const chosen = value === now?.season ? "" : value, old = chosen && chosen !== LAST_10 ? chosen : ""
  const earlier = before.map((s) => s.season).filter((s) => !only || s === old || only.includes(s))
  if (old && !earlier.includes(old)) earlier.unshift(old)
  return (
    <div role="group" aria-label="Season" data-period className="flex flex-wrap items-center gap-2">
      <Choices label="Games" value={chosen} onChange={(season) => set({ season: season || null }, true)}
        options={[["", "This season"], ...(now?.last_10 || value === LAST_10 ? [[LAST_10, "Last 10 games"] as [string, string]] : [])]} />
      {earlier.length > 0 && <select aria-label="Earlier seasons" value={old} onChange={(e) => set({ season: e.target.value }, true)}
        className={`control max-sm:px-1.5 [&>option]:bg-surface [&>option]:text-ink ${old ? "bg-accent! text-on-accent" : ""}`}>
        <option value="" disabled hidden>Earlier</option>
        {earlier.map((s) => <option key={s} value={s}>{nameOf(s)}</option>)}
      </select>}
    </div>
  )
}
