import { useEffect, useRef, useState } from "react"
import { Link, useLocation, useSearchParams } from "react-router"
import type { Game, Side } from "../lib/api"
import { addDays, isDay, showDay, showStart, showTime, visitorDay, weekStart } from "../lib/dates"
import { useMyTeam } from "../lib/myteam"
import { useSchedule } from "../lib/schedule"
import { Calendar } from "./Calendar"
import { TeamMark } from "./TeamMark"

const GAME_MS = 3 * 3_600_000

/** Without a score, results only arrive when the stats are updated, so a game that has started is not called live forever. */
export function isPlaying(g: Game, now = Date.now()): boolean {
  if (g.status === "final" || g.status === "postponed") return false
  const started = g.start ? now - Date.parse(g.start) : -1
  return g.status === "live" && !!g.score_at || started <= GAME_MS && (g.status === "live" || started >= 0)
}

/** What to say about a game: the result, the start, or how far it is with the time of the score. */
export function gameState(g: Game, now = Date.now()): string {
  if (g.status === "final") return g.status_text
  if (g.status === "postponed") return "Postponed"
  if (isPlaying(g, now)) return g.score_at ? `${g.status_text.replace(/^Half$/, "Halftime")} at ${showTime(g.score_at)}` : "In progress"
  return g.start && now >= Date.parse(g.start) ? "Result to come" : showStart(g.start, g.date)
}

export const won = (side: Side, other: Side) => side.score != null && other.score != null && side.score > other.score

/** One game, with the visiting team first. The winner is bold and has a small arrow in the colour of the site. */
function GameBox({ game }: { game: Game }) {
  const state = gameState(game), playing = isPlaying(game)
  const line = (side: Side, other: Side) => (
    <span className="flex items-center gap-2 tabular-nums">
      <TeamMark now team={side.team} id={side.id} />
      {side.score == null ? <span className="ml-auto text-[13px] text-soft">{side.wins == null ? "" : `${side.wins}-${side.losses}`}</span>
        : <span className={`relative ml-auto text-[15px] leading-none ${playing ? "" : won(side, other) ? "font-bold" : "text-soft"}`}>{side.score}
          {!playing && won(side, other) && <span aria-hidden className="absolute top-1/2 -right-3 -translate-y-1/2 border-y-[5px] border-r-[6px] border-y-transparent border-r-accent" />}
        </span>}
    </span>
  )
  return (
    <li className={`relative flex max-w-[190px] flex-1 ${game.score_at && playing ? "min-w-[168px]" : "min-w-[128px]"} flex-col gap-1.5 border-r border-line py-2 pr-4 pl-3 hover:bg-raised`}>
      <Link to={`/games/${game.id}`} className="absolute inset-0"
        aria-label={[game.away.team, game.away.score, state, game.home.score, game.home.team].filter((x) => x != null).join(" ")} />
      <span className={`flex items-center gap-1.5 text-[12px] leading-tight font-semibold whitespace-nowrap ${playing ? "text-live" : game.status === "final" ? "text-ink" : "text-soft"}`}>
        {playing && <span aria-hidden className="size-1.5 rounded-full bg-live" />}{state}
      </span>
      {line(game.away, game.home)}
      {line(game.home, game.away)}
    </li>
  )
}

/** The games of one day. The arrows go a day back or forward, and the day opens a calendar. */
export function GamesBar() {
  const { pathname, search } = useLocation()
  const [params, setParams] = useSearchParams()
  const [picked, setPicked] = useState(() => visitorDay())
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLElement>(null), dayButton = useRef<HTMLButtonElement>(null)
  const onSchedule = pathname === "/schedule"
  const inAddress = params.get("day"), today = visitorDay()
  const day = !onSchedule ? picked : isDay(inAddress) ? inAddress : today
  if (picked !== day) setPicked(day) // so that the day stays when a game is opened from the schedule
  const monday = weekStart(day) // a week at a time, so that the next day is there at once
  const { games: week, error, retry } = useSchedule(addDays(monday, -1), addDays(monday, 6))
  // A game that began before midnight can still be played.
  const own = useMyTeam(), isOwn = (g: Game) => own !== null && [g.home.id, g.away.id].includes(own)
  const games = week?.filter((g) => g.date === day || (day === today && g.date < day && isPlaying(g)))
    .sort((a, b) => Number(isOwn(b)) - Number(isOwn(a)))

  const pick = (d: string) => {
    setPicked(d)
    if (onSchedule) setParams({ day: d })
  }
  useEffect(() => setOpen(false), [pathname, search])
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      const escape = e instanceof KeyboardEvent
      if (escape ? e.key !== "Escape" : box.current?.contains(e.target as Node)) return
      if (escape && box.current?.contains(document.activeElement)) dayButton.current?.focus()
      setOpen(false)
    }
    window.addEventListener("pointerdown", close)
    window.addEventListener("keydown", close)
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("keydown", close) }
  }, [open])

  const long = showDay(day, { weekday: "long", month: "long", day: "numeric" })
  const arrow = "h-7 flex-1 rounded-md text-soft hover:bg-raised hover:text-ink"
  return (
    <section ref={box} aria-label="Games by day" className="border-b border-line">
      <div className="wrap relative flex h-[92px] items-stretch">
        <div className="flex w-[104px] shrink-0 flex-col justify-center gap-1 border-r border-line pr-3">
          <button ref={dayButton} className="rounded-md py-1 leading-tight hover:bg-raised" aria-expanded={open} aria-haspopup="dialog"
            aria-label={`Calendar, now ${long}`} onClick={() => setOpen(!open)}>
            <strong className={`block text-[14px] ${day === today ? "text-accent" : ""}`}>{day === today ? "Today" : showDay(day, { weekday: "long" })}</strong>
            <span className="text-[12.5px] text-soft">{showDay(day, { month: "short", day: "numeric" })} <span aria-hidden>▾</span></span>
          </button>
          <div className="flex gap-1">
            <button className={arrow} aria-label="Day before" onClick={() => pick(addDays(day, -1))}>‹</button>
            <button className={arrow} aria-label="Day after" onClick={() => pick(addDays(day, 1))}>›</button>
          </div>
        </div>
        {open && (
          <div role="dialog" aria-label="Calendar" className="panel absolute top-full left-4 z-40 mt-1 p-3 shadow-xl">
            <Calendar day={day} month={day} onPick={(d) => { pick(d); setOpen(false); dayButton.current?.focus() }} />
          </div>
        )}
        {error ? <p className="flex items-center gap-3 px-4 text-soft">The schedule is not available right now <button className="control" onClick={() => { dayButton.current?.focus(); retry() }}>Try again</button></p>
          : !games ? <p className="flex items-center px-4 text-soft">Loading</p>
          : !games.length ? <p className="flex items-center px-4 text-soft">No games on this day</p>
          : <ul key={day} aria-label={`Games on ${long}`} className="flex min-w-0 flex-1 overflow-x-auto overflow-y-hidden">{games.map((g) => <GameBox key={g.id} game={g} />)}</ul>}
      </div>
    </section>
  )
}
