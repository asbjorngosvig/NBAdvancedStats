import { Link } from "react-router"
import { usePeriodLink } from "../lib/period"
import { hasLogo, logoUrl } from "../lib/teams"

/** Our own drawing for a team, not the logo of the NBA. Always beside the name or the abbreviation, so it says nothing to a screen reader.
 *  Teams that no longer exist have none. */
export const TeamLogo = ({ team, className = "size-5" }: { team: string | null | undefined; className?: string }) =>
  hasLogo(team) ? <img src={logoUrl(team)} alt="" width={20} height={20} className={`inline-block max-w-none shrink-0 align-middle ${className}`} /> : null

/** The logo and the abbreviation of a team. With `id` it leads to the team, also inside a row that is a link itself.
 *  `letters` leaves the logo out, for lists where a player is the main thing.
 *  `now` is for the bar with games, which has nothing to do with the season that is chosen on the page. */
export function TeamMark({ team, id, className = "", now = false, letters = false }: { team: string | null | undefined; id?: number | null; className?: string; now?: boolean; letters?: boolean }) {
  const link = usePeriodLink()
  const mark = (
    <span className={`inline-flex shrink-0 items-center gap-1 align-middle text-[12px] leading-none font-bold text-ink ${className}`}>
      {!letters && <TeamLogo team={team} />}<span className={`min-w-[29px] text-left ${id ? "group-hover/mark:underline" : ""}`}>{team ?? "TBD"}</span>
    </span>
  )
  return id ? <Link to={now ? `/teams/${id}` : link(`/teams/${id}`)} className="group/mark relative z-1 shrink-0">{mark}</Link> : mark
}
