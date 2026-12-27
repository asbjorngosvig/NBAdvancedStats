import { Fragment } from "react"
import { Link } from "react-router"
import { useApi, type Kind, type Table } from "../lib/api"

/** The name of a player or team, which always leads to their page and is underlined under the mouse.
 *
 *  With `row` the whole row leads there. The row must be `relative`, and other links in it need `relative z-1`. */
export function NameLink({ kind, id, row = false, className = "", children }: { kind: Kind; id: number | string; row?: boolean; className?: string; children: React.ReactNode }) {
  return <Link to={`/${kind}/${id}`} className={`hover:underline ${row ? "after:absolute after:inset-0" : ""} ${className}`}>{children}</Link>
}

/** Teams by their abbreviation, for the places where NBA.com gives nothing else. Unknown ones are plain text. */
export function TeamNames({ teams, between = ", " }: { teams: string[]; between?: string }) {
  const { data } = useApi<Table>("/teams?columns=W")
  return teams.map((team, i) => {
    const id = data?.rows.find((t) => t.team === team)?.id
    return <Fragment key={team}>{i > 0 && between}{id ? <NameLink kind="teams" id={id}>{team}</NameLink> : team}</Fragment>
  })
}

/** "BOS vs. NYK" or "BOS @ NYK" */
export function Matchup({ text }: { text: string }) {
  const [, home, between, away] = text.match(/^(\S+)( vs\. | @ )(\S+)$/) ?? []
  return home ? <TeamNames teams={[home, away]} between={between} /> : text
}
