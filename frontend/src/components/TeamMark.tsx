import { Link } from "react-router"
import { teamColor } from "../lib/teams"

/** A stripe in the team's colour with its abbreviation, in place of a logo. */
export function TeamMark({ team, id, className = "" }: { team: string | null | undefined; id?: number | null; className?: string }) {
  const mark = (
    <span className={`inline-block border-l-4 pl-1.5 leading-none font-semibold narrow ${className}`} style={{ borderColor: teamColor(team) }}>
      {team ?? "TBD"}
    </span>
  )
  return id ? <Link to={`/teams/${id}`} className="inline-block leading-none hover:underline">{mark}</Link> : mark
}
