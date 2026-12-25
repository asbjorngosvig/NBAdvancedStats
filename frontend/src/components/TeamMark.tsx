import { Link } from "react-router"
import { teamColor } from "../lib/teams"

/** A small tile in the team's colour with its abbreviation, in place of a logo. */
export function TeamMark({ team, id, className = "" }: { team: string | null | undefined; id?: number | null; className?: string }) {
  const color = teamColor(team)
  const mark = (
    <span className={`inline-block w-[42px] rounded-[4px] py-1 text-center align-middle text-[12px] leading-none font-bold text-ink ${className}`}
      style={{ background: `linear-gradient(115deg, color-mix(in oklab, ${color} 62%, var(--surface)), color-mix(in oklab, ${color} 24%, var(--surface)))` }}>
      {team ?? "TBD"}
    </span>
  )
  return id ? <Link to={`/teams/${id}`} className="hover:brightness-125">{mark}</Link> : mark
}
