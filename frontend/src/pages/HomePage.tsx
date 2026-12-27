import { useState, type ReactNode } from "react"
import { Link } from "react-router"
import { Logo } from "../components/Header"
import { usePageTitle } from "../components/Page"
import { Search } from "../components/Search"
import { NameLink } from "../components/Names"
import { TeamMark } from "../components/TeamMark"
import { TierBadge } from "../components/Tier"
import { useApi, type Kind, type Loaded, type Row, type StandingRow, type Table } from "../lib/api"
import { format, unit } from "../lib/format"
import { columnFor, leaders } from "../lib/leaders"
import { statName, titleOf } from "../lib/stats"
import { RATING } from "../lib/tiers"

function Card({ title, to, edge, loaded, children }: { title: string; to: string; edge: string; loaded: Loaded<unknown>; children: ReactNode }) {
  return (
    <section className="panel flex min-h-[270px] min-w-0 flex-col overflow-hidden" style={{ borderBottom: `3px solid ${edge}` }}>
      <h2 className="border-b border-line text-center">
        <Link to={to} className="block py-2.5 hover:text-accent">{title} <span aria-hidden className="text-soft">›</span></Link>
      </h2>
      {loaded.error ? (
        <p role="alert" className="m-auto p-4 text-center text-soft">Could not be loaded. <button className="control ml-1 text-ink" onClick={loaded.retry}>Try again</button></p>
      ) : children}
    </section>
  )
}

const ROW = "relative flex items-center gap-3 px-4 py-2 not-last:border-b border-row hover:bg-raised"

function Line({ kind, row, value }: { kind: Kind; row: Row; value: string }) {
  return (
    <li className={ROW}>
      <TeamMark letters={kind === "players"} team={row.team} id={kind === "teams" ? row.id : row.team_id} />
      <NameLink row kind={kind} id={row.id} className="truncate font-bold">{row.name}</NameLink>
      {/* Above the link of the row, so that the badge can explain itself. It leads to the same page. */}
      <Link to={`/${kind}/${row.id}`} aria-hidden tabIndex={-1} className="relative ml-auto"><TierBadge rating={row[RATING] as number | null} /></Link>
      <span className="w-12 text-right font-semibold tabular-nums">{value}</span>
    </li>
  )
}

const caption = (left: string, stat: string, title: string) => (
  <p className="caps flex justify-between px-4 pt-2.5 pb-1"><span>{left}</span><span title={title}>{stat}</span></p>
)

// Title, category of the player table, stat and colour of the edge. The badge shows how good the player is overall.
const PLAYER_CARDS: [string, string, string, string][] = [
  ["Rating", "overview", "RATING", "var(--tier-top)"],
  ["Offensive rating", "overview", "OFFENSE_RATING", "var(--tier-a)"],
  ["Defensive rating", "overview", "DEFENSE_RATING", "var(--tier-s)"],
  ["Points per game", "overview", "PTS", "var(--tier-b)"],
  ["Assists per game", "overview", "AST", "var(--tier-top)"],
  ["Rebounds per game", "overview", "REB", "var(--tier-a)"],
]
const BOARDS = PLAYER_CARDS.map(([title, category, stat, edge]) => ({ title, category, edge, column: columnFor("players", category, stat) }))

function BestPlayers() {
  const columns = [...new Set([RATING, ...BOARDS.map((b) => statName(b.column, "game"))])]
  const loaded = useApi<Table>(`/players?columns=${columns}&qualified=true&percentiles=true`)
  return BOARDS.map(({ title, category, edge, column }) => (
    <Card key={title} title={title} to={`/players?view=${category}&sort=${column.stat}`} edge={edge} loaded={loaded}>
      {caption("Player", column.label, column.title)}
      <ol>
        {leaders(loaded.data?.rows ?? [], column, "game", 5).map(({ row, value }) => (
          <Line key={row.id} kind="players" row={row} value={format(value, column.format) + unit(column.format)} />
        ))}
      </ol>
    </Card>
  ))
}

function BestTeams() {
  const loaded = useApi<Table>(`/teams?columns=${RATING}&sort=${RATING}&limit=5`)
  return (
    <Card title="Best teams" to={`/teams?view=overview&sort=${RATING}`} edge="var(--tier-s)" loaded={loaded}>
      {caption("Team", "RTG", titleOf("teams", RATING))}
      <ol>{loaded.data?.rows.map((r) => <Line key={r.id} kind="teams" row={r} value={format(r[RATING], "whole")} />)}</ol>
    </Card>
  )
}

function TopOfConference() {
  const [conference, setConference] = useState("East")
  const loaded = useApi<{ rows: StandingRow[] }>("/standings")
  return (
    <Card title="Standings" to="/standings" edge="var(--tier-a)" loaded={loaded}>
      <div role="tablist" aria-label="Conference" className="grid grid-cols-2 border-b border-line">
        {["East", "West"].map((c) => <button key={c} role="tab" aria-selected={c === conference} className="tab py-1.5!" onClick={() => setConference(c)}>{c}</button>)}
      </div>
      <ol>
        {loaded.data?.rows.filter((r) => r.conference === conference).slice(0, 5).map((r) => (
          <li key={r.id} className={ROW}>
            <span className="w-3 text-right text-soft tabular-nums">{r.conference_rank}</span>
            <TeamMark team={r.team} id={r.id} />
            <NameLink row kind="teams" id={r.id} className="truncate font-bold">{r.name}</NameLink>
            <span className="ml-auto font-semibold tabular-nums">{r.record}</span>
          </li>
        ))}
      </ol>
    </Card>
  )
}

export function HomePage() {
  usePageTitle()
  return (
    <>
      <div className="mx-auto max-w-[620px] pt-6 pb-10 text-center sm:pt-12 sm:pb-14">
        <h1 className="mb-6 flex items-center justify-center gap-3 text-[34px] font-extrabold sm:text-[46px]"><Logo className="size-10 sm:size-13" />NBAdvancedStats</h1>
        <Search big />
      </div>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3"><BestPlayers /></div>
      <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2"><BestTeams /><TopOfConference /></div>
    </>
  )
}
