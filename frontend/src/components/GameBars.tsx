import { useNavigate } from "react-router"
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { showDay } from "../lib/dates"

export type ChartGame = { id: string; date: string; game: string; value: number }

/** The drawing in the chart of games. Alone in this file, because it is the only part that needs the large chart library. */
export default function GameBars({ games, average, name }: { games: ChartGame[]; average: number; name: string }) {
  const navigate = useNavigate()
  const short = (id: string) => {
    const date = games.find((g) => g.id === id)?.date
    return date ? showDay(date, { month: "short", day: "numeric" }) : ""
  }
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={games} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap={2} className="cursor-pointer"
        onClick={({ activeTooltipIndex: i }) => { const g = games[Number(i ?? -1)]; if (g) void navigate(`/games/${g.id}`) }}>
        <CartesianGrid vertical={false} stroke="var(--line)" />
        <XAxis dataKey="id" tickFormatter={short} minTickGap={36} tickLine={false} axisLine={{ stroke: "var(--line)" }} tick={{ fill: "var(--soft)", fontSize: 12 }} />
        <YAxis width={32} tickLine={false} axisLine={false} allowDecimals={false} tick={{ fill: "var(--soft)", fontSize: 12 }} />
        <Tooltip cursor={{ fill: "var(--raised)" }} content={({ active, payload }) => {
          const g = payload?.[0]?.payload as ChartGame | undefined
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
  )
}
