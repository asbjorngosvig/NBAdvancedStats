import { useEffect, useRef, useState } from "react"
import { Link, useLocation, useSearchParams } from "react-router"
import { useApi, type Game, type Schedule, type Side } from "../lib/api"
import { addDays, gameDay, isDay, showDay, showTime } from "../lib/dates"
import { Calendar } from "./Calendar"
import { TeamMark } from "./TeamMark"

const GAME_MS = 3 * 3_600_000

/** Results only arrive when the stats are updated, so a game that has started is not called live forever. */
export function gameState(g: Game, now = Date.now()): string {
  if (g.status === "final") return g.status_text
  if (g.status === "postponed") return "Postponed"
  const started = g.start ? now - Date.parse(g.start) : -1
  if (started > GAME_MS) return "Result to come"
  return g.status === "live" || started >= 0 ? "In progress" : showTime(g.start)
}

export const won = (side: Side, other: Side) => side.score != null && other.score != null && side.score > other.score

function Card({ game }: { game: Game }) {
  const line = (side: Side, other: Side) => (
    <span className="flex items-center justify-between gap-4">
      <TeamMark team={side.team} />
      <span className={side.score == null ? "text-[12px] text-soft" : won(side, other) ? "font-bold" : "text-soft"}>
        {side.score ?? (side.wins == null ? "" : `${side.wins}-${side.losses}`)}
      </span>
    </span>
  )
  return (
    <Link to={`/games?day=${game.date}`}
      className="flex min-w-[118px] shrink-0 flex-col gap-0.5 rounded-md border border-line bg-ground px-2.5 py-1.5 hover:border-mid">
      <span className={`text-[12px] ${gameState(game) === "In progress" ? "font-semibold text-hot" : "text-soft"}`}>{gameState(game)}</span>
      {line(game.away, game.home)}
      {line(game.home, game.away)}
    </Link>
  )
}

export function GamesBar() {
  const { pathname } = useLocation()
  const [params, setParams] = useSearchParams()
  const [picked, setPicked] = useState(gameDay)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const onGamesPage = pathname === "/games"
  const inAddress = params.get("day")
  const day = onGamesPage && isDay(inAddress) ? inAddress : picked
  const { data, error } = useApi<Schedule>(`/schedule?start=${day}&end=${day}&limit=100`)

  const pick = (d: string) => {
    setPicked(d)
    setOpen(false)
    if (onGamesPage) setParams({ day: d })
  }
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener("pointerdown", close)
    window.addEventListener("keydown", close)
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("keydown", close) }
  }, [open])

  return (
    <section aria-label="Games by day" className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-[1480px] items-stretch gap-3 px-4 py-2 sm:px-6">
        <div ref={box} className="relative flex shrink-0 items-center gap-1">
          <button className="control px-2.5" aria-label="Previous day" onClick={() => pick(addDays(day, -1))}>‹</button>
          <button className="control h-[52px] w-[84px] px-0 leading-tight" aria-expanded={open} aria-haspopup="dialog"
            aria-label={`Choose a day, now ${showDay(day, { weekday: "long", month: "long", day: "numeric" })}`}
            onClick={() => setOpen(!open)}>
            <span className="block text-[12px] text-soft">
              {day === gameDay() ? "Today" : showDay(day, { weekday: "short" })} <span aria-hidden>▾</span>
            </span>
            <strong>{showDay(day, { month: "short", day: "numeric" })}</strong>
          </button>
          <button className="control px-2.5" aria-label="Next day" onClick={() => pick(addDays(day, 1))}>›</button>
          {open && (
            <div role="dialog" aria-label="Calendar" className="panel absolute top-full left-0 z-40 mt-2 p-3 shadow-xl">
              <Calendar day={day} onPick={pick} />
            </div>
          )}
        </div>
        <div className="flex min-h-[70px] min-w-0 items-stretch gap-2 overflow-x-auto" tabIndex={0} aria-label="Games">
          {data?.rows.map((g) => <Card key={g.id} game={g} />)}
          {data?.rows.length === 0 && <p className="self-center text-soft">No games on this day</p>}
          {error && <p className="self-center text-soft">The schedule is not available right now</p>}
        </div>
      </div>
    </section>
  )
}
