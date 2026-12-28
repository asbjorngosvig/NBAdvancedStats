import { Link } from "react-router"
import { useApi, type GameDetails, type GameSide, type Injured, type StandingRow, type Stats } from "../lib/api"
import { format, ordinal, type Format } from "../lib/format"
import { explainNumbers } from "../lib/explain"
import { columnOf } from "../lib/stats"
import { teamColor } from "../lib/teams"
import { NameLink } from "./Names"
import { Panel, PanelFailed } from "./Page"
import { StatName, useStatGroup } from "./StatName"
import { TeamMark } from "./TeamMark"
import { Rated } from "./Tier"

const COMPARED: { stat: string; name: string; as: Format; low?: boolean; plain?: boolean }[] = [
  { stat: "ORTG", name: "Points per 100", as: "one" }, { stat: "DRTG", name: "Allowed per 100", as: "one", low: true },
  { stat: "NETRTG", name: "Net rating", as: "signed" }, { stat: "EFG_PCT", name: "Effective FG%", as: "share" },
  { stat: "FG3_PCT", name: "3P%", as: "share" }, { stat: "REB_PG", name: "Rebounds", as: "one" }, { stat: "AST_PG", name: "Assists", as: "one" },
  { stat: "TOV_PG", name: "Turnovers", as: "one", low: true }, { stat: "PACE", name: "Pace", as: "one", plain: true },
]

/** The chance of each team, the visiting team to the left. */
function Chances({ away, home, chance }: { away: GameSide; home: GameSide; chance: number }) {
  const right = Math.round(100 * chance), left = 100 - right
  // Many teams have the same color, so only the favorite has its own.
  const color = (team: GameSide, value: number) => (value >= 50 ? teamColor(team.team) : "var(--bar)")
  const side = (team: GameSide, value: number, other: number) => (
    <span className="flex items-center gap-2"><TeamMark team={team.team} /><strong className={`text-[24px] leading-none tabular-nums ${value < other ? "font-semibold text-soft" : "font-extrabold"}`}>{value}%</strong></span>
  )
  return (
    <div role="group" aria-label="Chance of winning" title="From the scores of every game so far, how strong the opponents were, who plays at home and who also played the day before. Injuries are not counted" className="mb-4">
      <p className="mb-1.5 text-center text-[13px] text-soft">Chance of winning</p>
      <div className="flex items-end justify-between">{side(away, left, right)}<span className="flex flex-row-reverse">{side(home, right, left)}</span></div>
      <span aria-hidden className="mt-2.5 flex h-2.5 gap-0.5 overflow-hidden rounded-full">
        <span style={{ width: `${left}%`, background: color(away, left) }} /><span className="flex-1" style={{ background: color(home, right) }} />
      </span>
    </div>
  )
}

/** `named`: the names of the teams are right above it already. */
function Strengths({ away, home, stats, last10, named }: { named: boolean; away: GameSide; home: GameSide; stats: [Stats, Stats]; last10: (string | undefined)[] }) {
  const group = useStatGroup<HTMLTableElement>()
  const cell = (as: Format, own: Stats[string] | undefined, better: boolean, plain = false) => (
    <td className={`border-t border-row py-2 text-center tabular-nums ${better ? "font-bold" : ""}`}>
      <Rated better={better} percentile={plain ? null : own?.percentile}>{format(own?.value, as)}</Rated>{own?.rank && <span className="block text-[12px] leading-tight font-normal text-soft">{ordinal(own.rank)}</span>}
    </td>
  )
  return (
    <table {...group} aria-label="The teams this season" className="w-full table-fixed">
      <thead className={named ? "sr-only" : ""}><tr><th scope="col" className="pb-2 text-center text-[15px]"><TeamMark team={away.team} id={away.id} /></th><td className="w-[40%]" />
        <th scope="col" className="pb-2 text-center text-[15px]"><TeamMark team={home.team} id={home.id} /></th></tr></thead>
      <tbody>
        {last10.every(Boolean) && <tr>{last10.map((record, i) => <td key={i} className="border-t border-row py-2 text-center tabular-nums">{record}</td>)
          .toSpliced(1, 0, <th key="name" scope="row" className="border-t border-row px-2 text-center text-[13px] font-medium text-soft">Last 10 games</th>)}</tr>}
        {COMPARED.map(({ stat, name, as, low, plain }) => {
          const [a, b] = stats.map((s) => s[stat]), x = a?.value, y = b?.value
          const ahead = plain || x == null || y == null || x === y ? 0 : (x > y) === !low ? 1 : 2
          const column = columnOf("teams", stat.replace("_PG", ""))
          const about = explainNumbers("teams", column, [away, home].map((t, i) => ({ id: t.id!, name: t.name ?? "", value: stats[i][stat]?.value, place: stats[i][stat] })))
          return <tr key={stat}>{cell(as, a, ahead === 1, plain)}<th scope="row" aria-label={name} title={column.title} className="relative border-t border-row px-2 text-center text-[13px] font-medium text-soft">
            <StatName cover label={name} about={about} /></th>{cell(as, b, ahead === 2, plain)}</tr>
        })}
      </tbody>
    </table>
  )
}

function Hurt({ side }: { side: GameSide }) {
  const { data, error, retry } = useApi<{ updated: string | null; rows: Injured[] }>(`/teams/${side.id}/injuries`)
  return (
    <div className="min-w-0">
      <h3 className="mb-1 text-[15px]"><TeamMark team={side.team} /></h3>
      {error && <p role="alert" className="border-t border-row py-2 text-soft">Could not be loaded. <button className="control ml-1 text-ink" onClick={retry}>Try again</button></p>}
      {data && (!data.rows.length ? <p className="border-t border-row py-2 text-soft">{data.updated ? "No injured players" : "No injury report yet"}</p>
        : <ul aria-label={`Injuries of ${side.name}`}>{data.rows.map((p) => (
          <li key={p.name} className="flex items-baseline justify-between gap-3 border-t border-row py-1.5">
            {p.id ? <NameLink kind="players" id={p.id} className="min-w-0 truncate">{p.name}</NameLink> : <strong className="min-w-0 truncate">{p.name}</strong>}
            <span title={p.injury ?? undefined} className={`text-[13px] font-bold ${p.status === "Out" ? "text-bad" : "text-soft"}`}>{p.status}</span>
          </li>))}</ul>)}
    </div>
  )
}

/** What to know before a game: who should win, how good the teams have been, and who is hurt. */
export function Preview({ game }: { game: GameDetails }) {
  const { away, home, home_chance: chance } = game
  const teams = useApi<{ rows: { id: number; stats: Stats }[] }>(`/compare/teams?ids=${away.id},${home.id}`)
  const standings = useApi<{ rows: StandingRow[] }>("/standings")
  const [a, b] = [away, home].map((t) => teams.data?.rows.find((r) => r.id === t.id)?.stats)
  const begun = game.status !== "scheduled" || (game.start != null && Date.parse(game.start) <= Date.now())
  const shown = chance != null && !begun
  if (teams.error && !shown) return <PanelFailed title="Preview" error={teams.error} retry={teams.retry} />
  if (!shown && !(a && b)) return null
  return (
    <Panel title="Preview" className="mb-4" note={<Link to={`/compare/teams?ids=${away.id},${home.id}`} className="underline hover:text-ink">Compare the teams</Link>}>
      {shown && <Chances away={away} home={home} chance={chance} />}
      {teams.error && <p role="alert" className="text-soft">The stats of the teams could not be loaded. <button className="control ml-1 text-ink" onClick={teams.retry}>Try again</button></p>}
      {a && b && <Strengths named={shown} away={away} home={home} stats={[a, b]} last10={[away, home].map((t) => standings.data?.rows.find((r) => r.id === t.id)?.last_10)} />}
    </Panel>
  )
}

export function PreviewInjuries({ game: { away, home } }: { game: GameDetails }) {
  return <Panel title="Injuries" className="mb-4"><div className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2"><Hurt side={away} /><Hurt side={home} /></div></Panel>
}
