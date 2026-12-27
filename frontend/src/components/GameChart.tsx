import { useState } from "react"
import { useNavigate } from "react-router"
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { localDay, showDay } from "../lib/dates"
import { Panel } from "./Page"
import type { GameRow } from "./Sections"

const CHOICES: [string, string][] = [["PTS", "Points"], ["REB", "Rebounds"], ["AST", "Assists"], ["FG3M", "Threes made"],
  ["STL", "Steals"], ["BLK", "Blocks"], ["TOV", "Turnovers"], ["MIN", "Minutes"], ["PLUS_MINUS", "Plus/minus"]]

/** One bar per game, oldest first, with the average as a line. */
export default function GameChart({ rows, averageName }: { rows: GameRow[]; averageName: string }) {
  const [stat, setStat] = useState("PTS")
  const navigate = useNavigate()
  const name = CHOICES.find(([id]) => id === stat)![1]
  const games = rows.toReversed().map((r) => ({ id: r.GAME_ID, date: localDay(r.START_UTC, r.GAME_DATE), game: r.MATCHUP, value: Number(r[stat] ?? 0) }))
  const average = games.reduce((sum, g) => sum + g.value, 0) / games.length
  const short = (id: string) => {
    const date = games.find((g) => g.id === id)?.date
    return date ? showDay(date, { month: "short", day: "numeric" }) : ""
  }
  return (
    <Panel title="Game by game" className="mb-4" note={
      <span className="flex items-center gap-3">
        {averageName} {average.toFixed(1)}
        <select className="control text-ink" aria-label="Stat in the chart" value={stat} onChange={(e) => setStat(e.target.value)}>
          {CHOICES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </span>}>
      <div className="h-56" role="img" aria-label={`${name} in each game. The numbers are in the game log.`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={games} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap={2} className="cursor-pointer"
            onClick={({ activeTooltipIndex: i }) => { const g = games[Number(i ?? -1)]; if (g) void navigate(`/games/${g.id}`) }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="id" tickFormatter={short} minTickGap={36} tickLine={false} axisLine={{ stroke: "var(--line)" }} tick={{ fill: "var(--soft)", fontSize: 12 }} />
            <YAxis width={32} tickLine={false} axisLine={false} allowDecimals={false} tick={{ fill: "var(--soft)", fontSize: 12 }} />
            <Tooltip cursor={{ fill: "var(--raised)" }} content={({ active, payload }) => {
              const g = payload?.[0]?.payload as (typeof games)[number] | undefined
              return active && g ? (
                <div className="panel px-3 py-2 shadow-lg">
                  <strong className="text-[16px]">{g.value}</strong> {name.toLowerCase()}
                  <div className="text-[13px] text-soft">{g.game}, {showDay(g.date, { month: "short", day: "numeric" })}</div>
                </div>
              ) : null
            }} />
            <Bar dataKey="value" fill="var(--bar)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
            <ReferenceLine y={average} stroke="var(--ink)" strokeDasharray="4 4" />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  )
}
