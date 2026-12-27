import { Link } from "react-router"
import { teamColor } from "../lib/teams"

/** A small tile in the team's colour with its abbreviation, in place of a logo. With `id` it leads to the team, also inside a row that is a link itself. */
export function TeamMark({ team, id, className = "" }: { team: string | null | undefined; id?: number | null; className?: string }) {
  const color = teamColor(team)
  const mark = (
    <span className={`inline-block w-[42px] rounded-[4px] py-1 text-center align-middle text-[12px] leading-none font-bold text-ink ${id ? "group-hover/mark:underline" : ""} ${className}`}
      style={{ background: `linear-gradient(115deg, color-mix(in oklab, ${color} 50%, var(--surface)), color-mix(in oklab, ${color} 24%, var(--surface)))` }}>
      {team ?? "TBD"}
    </span>
  )
  return id ? <Link to={`/teams/${id}`} className="group/mark relative z-1 shrink-0 hover:brightness-125">{mark}</Link> : mark
}
