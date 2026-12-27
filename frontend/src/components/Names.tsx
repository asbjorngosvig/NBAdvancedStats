import { Fragment } from "react"
import { Link } from "react-router"
import { useApi, type Kind, type Table } from "../lib/api"
import { usePeriod, usePeriodLink } from "../lib/period"
import { TeamLogo } from "./TeamMark"

/** The name of a player or team, which always leads to their page and is underlined under the mouse.
 *  The chosen season goes along, unless it is for another `season`. Players are always bold.
 *
 *  With `row` the whole row leads there. The row must be `relative`, and other links in it need `relative z-1`. */
export function NameLink({ kind, id, row = false, season, className = "", children }: { kind: Kind; id: number | string; row?: boolean; season?: string; className?: string; children: React.ReactNode }) {
  const keep = usePeriodLink(), link = season ? (to: string) => `${to}?season=${season}` : keep
  return <Link to={link(`/${kind}/${id}`)} className={`hover:underline ${kind === "players" ? "font-bold" : ""} ${row ? "after:absolute after:inset-0" : ""} ${className}`}>{children}</Link>
}

/** Makes the whole row or box around it lead to the page of a game. That must be `relative`, and other links in it need `relative z-1`. */
export function GameLink({ id, label, className = "", children }: { id: string; label?: string; className?: string; children: React.ReactNode }) {
  return <Link to={`/games/${id}`} aria-label={label} className={`after:absolute after:inset-0 hover:underline ${className}`}>{children}</Link>
}

/** Teams by their abbreviation, for the places where NBA.com gives nothing else. Unknown ones are plain text. */
export function TeamNames({ teams, between = ", " }: { teams: string[]; between?: string }) {
  const { data } = useApi<Table>(usePeriod().path("/teams?columns=W"))
  return teams.map((team, i) => {
    const id = data?.rows.find((t) => t.team === team)?.id
    return <Fragment key={team}>{i > 0 && between}<TeamLogo team={team} className="mr-1 size-4.5 align-[-4px]" />{id ? <NameLink kind="teams" id={id} className="relative z-1">{team}</NameLink> : team}</Fragment>
  })
}

/** "BOS vs. NYK" or "BOS @ NYK" */
export function Matchup({ text }: { text: string }) {
  const [, home, between, away] = text.match(/^(\S+)( vs\. | @ )(\S+)$/) ?? []
  return home ? <TeamNames teams={[home, away]} between={between} /> : text
}
