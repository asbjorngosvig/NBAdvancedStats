import { Link, useSearchParams } from "react-router"
import { useApi, type Career, type Player, type SeasonRow } from "../lib/api"
import { format, type Format } from "../lib/format"
import { usePeriod } from "../lib/period"
import { titleOf } from "../lib/stats"
import { Panel, PanelFailed } from "./Page"
import { SmallTable } from "./SmallTable"
import { TeamMark } from "./TeamMark"

const COLUMNS: [name: string, stat: string, format: Format, title: string][] = [
  ["GP", "GP", "whole", titleOf("players", "GP")], ["MIN", "MIN_PG", "one", titleOf("players", "MIN_PG")],
  ["PTS", "PTS_PG", "one", "Points per game"], ["REB", "REB_PG", "one", "Rebounds per game"], ["AST", "AST_PG", "one", "Assists per game"],
  ["FG%", "FG_PCT", "share", titleOf("players", "FG_PCT")], ["3P%", "FG3_PCT", "share", titleOf("players", "FG3_PCT")],
  ["TS%", "TS_PCT", "share", titleOf("players", "TS_PCT")], ["BPM", "BPM", "signed", titleOf("players", "BPM")],
]

/** One row for each regular season, which leads to it, and the career from the top of the page. Not for a single season, which the page shows already. */
export function SeasonTable({ player }: { player: Player }) {
  const { last10, earlier } = usePeriod(), view = useSearchParams()[0].get("view") // the category of stats stays open
  // The same for every choice of season, so it is not loaded again. `season` in the answer is the latest one.
  const { data, error, retry } = useApi<{ season: string; rows: SeasonRow[] }>(`/players/${player.id}/seasons`)
  if (error) return <div className="mt-4"><PanelFailed title="Season by season" error={error} retry={retry} /></div>
  if (!data || data.rows.length < 2) return null
  const values = (stats: Career["stats"]) => COLUMNS.map(([, stat]) => stats[stat])
  const cells = (stats: Career["stats"]) => COLUMNS.map(([name, stat, as]) => name === "PTS" ? <strong>{format(stats[stat], as)}</strong> : format(stats[stat], as))
  const rows = data.rows.map(({ season, teams, stats }) => {
    const shown = !last10 && season === player.season
    return {
      key: season, marked: shown, values: [parseInt(season), null, ...values(stats)],
      cells: [
        <Link to={{ pathname: `/players/${player.id}`, search: String(new URLSearchParams({ ...(view && { view }), ...(season !== data.season && { season }) })) }} aria-current={shown ? "page" : undefined} onClick={() => window.scrollTo(0, 0)}
          className={`whitespace-nowrap after:absolute after:inset-0 hover:underline ${shown ? "font-bold text-accent" : ""}`}>{season}</Link>,
        <span className="flex justify-end gap-2">{teams.map((team) => <TeamMark key={team} team={team} />)}</span>, ...cells(stats)],
    }
  })
  // For someone who does not play this season. The same as in profile_html.py. Seasons before the first stored one are missing, so it does not say career.
  const seasons = data.rows.filter((r) => r.stats.GP), games = seasons.reduce((sum, r) => sum + r.stats.GP!, 0)
  const covered = seasons.length > 1 && seasons[0].season !== data.season
    && `Stats for ${seasons.length} regular seasons from ${seasons.at(-1)!.season} to ${seasons[0].season}, ${format(games, "whole")} games`
  // The career of an earlier season ends there, but the table has every season.
  const career = !earlier && player.career && { key: "career", last: true, values: [], cells: [<strong>Career</strong>, "", ...cells(player.career.stats)] }
  return (
    <Panel title="Season by season" note={covered} className="mt-4">
      <SmallTable label="Season by season" sorted="Season" head={[["Season", ""], ["Team", ""], ...COLUMNS.map(([name, , , title]): [string, string] => [name, title])]}
        rows={career ? [...rows, career] : rows} />
    </Panel>
  )
}
