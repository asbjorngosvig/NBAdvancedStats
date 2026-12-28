import { lazy, Suspense, useState } from "react"
import { localDay } from "../lib/dates"
import { Panel } from "./Page"
import type { GameRow } from "./Sections"

// Only asked for when there are games to draw. The rest of the page must not wait for it, or fail with it.
const GameBars = lazy(() => import("./GameBars").catch(() => ({
  default: () => <p className="text-soft">The chart could not be loaded. The numbers are in the game log.</p>,
})))

const CHOICES: [string, string][] = [["PTS", "Points"], ["REB", "Rebounds"], ["AST", "Assists"], ["FG3M", "Threes made"],
  ["STL", "Steals"], ["BLK", "Blocks"], ["TOV", "Turnovers"], ["MIN", "Minutes"], ["PLUS_MINUS", "Plus/minus"]]

/** One bar per game, oldest first, with the average as a line. */
export default function GameChart({ rows, averageName }: { rows: GameRow[]; averageName: string }) {
  const [stat, setStat] = useState("PTS")
  const name = CHOICES.find(([id]) => id === stat)![1]
  const games = rows.toReversed().map((r) => ({ id: r.GAME_ID, date: localDay(r.START_UTC, r.GAME_DATE), game: r.MATCHUP, value: Number(r[stat] ?? 0) }))
  const average = games.reduce((sum, g) => sum + g.value, 0) / games.length
  return (
    <Panel title="Game by game" className="mb-4" note={
      <span className="flex items-center gap-3">
        {averageName} {average.toFixed(1)}
        <select className="control text-ink" aria-label="Stat in the chart" value={stat} onChange={(e) => setStat(e.target.value)}>
          {CHOICES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </span>}>
      <div className="h-56" role="img" aria-label={`${name} in each game. The numbers are in the game log.`}>
        <Suspense fallback={null}><GameBars games={games} average={average} name={name} /></Suspense>
      </div>
    </Panel>
  )
}
