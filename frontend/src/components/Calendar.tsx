import { useEffect, useRef, useState } from "react"
import { useApi, type Schedule } from "../lib/api"
import { addDays, addMonths, gameDay, monthGrid, showDay } from "../lib/dates"

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

/** A month where each day shows its number of games. */
export function Calendar({ day, month: opensOn, onPick }: { day: string; month: string; onPick: (day: string) => void }) {
  const [month, setMonth] = useState(addMonths(opensOn, 0))
  const { data } = useApi<Schedule>(`/schedule?start=${month}&end=${addDays(addMonths(month, 1), -1)}&limit=2000`)
  const games: Record<string, number> = {}
  for (const g of data?.rows ?? []) games[g.date] = (games[g.date] ?? 0) + 1
  const most = Math.max(1, ...Object.values(games))
  const today = gameDay()
  // Preseason starts in September and the last games are in June.
  const autumn = Number(today.slice(0, 4)) - (today.slice(5, 7) < "08" ? 1 : 0)
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => first.current?.focus(), []) // so the keyboard can be used at once
  return (
    <div className="w-[308px]">
      <div className="mb-2 flex items-center justify-between">
        <button ref={first} className="control px-2.5" aria-label="Previous month" disabled={month <= `${autumn}-09-01`} onClick={() => setMonth(addMonths(month, -1))}>‹</button>
        <strong aria-live="polite">{showDay(month, { month: "long", year: "numeric" })}</strong>
        <button className="control px-2.5" aria-label="Next month" disabled={month >= `${autumn + 1}-06-01`} onClick={() => setMonth(addMonths(month, 1))}>›</button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((d) => <span key={d} className="pb-1 text-[12px] text-soft">{d}</span>)}
        {monthGrid(month).map((d, i) => d === null ? <span key={`blank-${i}`} /> : (
          <button key={d} onClick={() => onPick(d)} aria-pressed={d === day}
            aria-label={`${showDay(d, { month: "long", day: "numeric" })}, ${games[d] ?? 0} games`}
            className={`relative flex h-10 flex-col items-center justify-center rounded-md border leading-tight
              hover:border-accent ${d === day ? "border-accent" : d === today ? "border-soft" : "border-transparent"}`}
            style={{ background: games[d] ? `color-mix(in oklab, var(--accent) ${Math.round((games[d] / most) * 38)}%, transparent)` : undefined }}>
            <span className={games[d] ? "font-semibold" : "text-soft"}>{Number(d.slice(8))}</span>
            <span className="text-[11px] text-soft">{games[d] ?? ""}</span>
          </button>
        ))}
      </div>
      <button className="control mt-3 w-full" onClick={() => onPick(today)}>Today</button>
    </div>
  )
}
