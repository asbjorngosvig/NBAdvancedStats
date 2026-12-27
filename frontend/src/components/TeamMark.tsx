import { Link } from "react-router"
import { usePeriodLink } from "../lib/period"
import { teamColor } from "../lib/teams"

/** A small tile in the team's colour with its abbreviation, in place of a logo. With `id` it leads to the team, also inside a row that is a link itself.
 *  `now` is for the bar with games, which has nothing to do with the season that is chosen on the page. */
export function TeamMark({ team, id, className = "", now = false }: { team: string | null | undefined; id?: number | null; className?: string; now?: boolean }) {
  const color = teamColor(team), link = usePeriodLink()
  const mark = (
    <span className={`inline-block w-[42px] rounded-[4px] py-1 text-center align-middle text-[12px] leading-none font-bold text-ink ${id ? "group-hover/mark:underline" : ""} ${className}`}
      style={{ background: `linear-gradient(115deg, color-mix(in oklab, ${color} 50%, var(--surface)), color-mix(in oklab, ${color} 24%, var(--surface)))` }}>
      {team ?? "TBD"}
    </span>
  )
  return id ? <Link to={now ? `/teams/${id}` : link(`/teams/${id}`)} className="group/mark relative z-1 shrink-0 hover:brightness-125">{mark}</Link> : mark
}
