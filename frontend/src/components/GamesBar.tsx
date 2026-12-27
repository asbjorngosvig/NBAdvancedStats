import { Fragment, useEffect, useRef, useState } from "react"
import { Link, useLocation, useSearchParams } from "react-router"
import type { Game, Side } from "../lib/api"
import { addDays, isDay, showDay, showStart, visitorDay } from "../lib/dates"
import { useSchedule } from "../lib/schedule"
import { Calendar } from "./Calendar"
import { NameLink } from "./Names"
import { TeamMark } from "./TeamMark"

const GAME_MS = 3 * 3_600_000

/** Results only arrive when the stats are updated, so a game that has started is not called live forever. */
export function gameState(g: Game, now = Date.now()): string {
  if (g.status === "final") return g.status_text
  if (g.status === "postponed") return "Postponed"
  const started = g.start ? now - Date.parse(g.start) : -1
  if (started > GAME_MS) return "Result to come"
  return g.status === "live" || started >= 0 ? "In progress" : showStart(g.start, g.date)
}

export const won = (side: Side, other: Side) => side.score != null && other.score != null && side.score > other.score

/** One line per game, with the score in the middle: away team first, as in "SAS at NYK". */
function ScoreLine({ game }: { game: Game }) {
  const number = (side: Side, other: Side) => (
    <span className={side.score == null ? "text-[12.5px] text-soft" : `text-[15px] ${won(side, other) ? "font-bold" : "text-soft"}`}>
      {side.score ?? (side.wins == null ? "" : `${side.wins}-${side.losses}`)}
    </span>
  )
  const state = gameState(game)
  return (
    <div className="relative mx-auto grid w-full max-w-[300px] grid-cols-[42px_1fr_auto_1fr_42px] items-center gap-2 rounded-md px-2 py-1.5 tabular-nums hover:bg-raised">
      <Link to={`/games?day=${game.date}`} className="absolute inset-0 rounded-md"
        aria-label={[game.away.team, game.away.score, state, game.home.score, game.home.team].filter((x) => x != null).join(" ")} />
      <TeamMark team={game.away.team} id={game.away.id} />
      {number(game.away, game.home)}
      <span className={`min-w-[78px] text-center text-[12.5px] ${state === "In progress" ? "font-semibold text-live" : "text-soft"}`}>{state}</span>
      <span className="text-right">{number(game.home, game.away)}</span>
      <TeamMark team={game.home.team} id={game.home.id} />
    </div>
  )
}

/** What is being played now, also since before midnight, or otherwise the next game of today and tomorrow. */
function NowOrNext() {
  const today = visitorDay()
  const { games = [] } = useSchedule(addDays(today, -1), addDays(today, 1))
  const playing = games.filter((g) => gameState(g) === "In progress")
  const next = games.filter((g) => g.status === "scheduled" && g.start && Date.parse(g.start) > Date.now())
    .sort((a, b) => Date.parse(a.start!) - Date.parse(b.start!))[0]
  const shown = playing[0] ?? next
  if (!shown) return null
  const team = ({ id, team }: Side) => (id ? <NameLink kind="teams" id={id}>{team}</NameLink> : "TBD")
  return (
    <p className="ml-auto flex shrink-0 items-center gap-2 text-[13px] max-lg:hidden">
      <Link to={`/games?day=${shown.date}`} className="flex items-center gap-2 hover:underline">
        {playing.length ? <span className="flex items-center gap-1.5 font-semibold text-live"><span aria-hidden className="size-2 rounded-full bg-live" />In progress</span>
          : <span className="text-soft">Next game</span>}
        {playing.length > 1 && `${playing.length} games`}
      </Link>
      {playing.length < 2 && <>
        <strong>{team(shown.away)} at {team(shown.home)}</strong>
        {!playing.length && <span className="text-soft">{showStart(shown.start, today)}</span>}
      </>}
    </p>
  )
}

const MARK: Record<string, string> = { final: "var(--bar)", postponed: "var(--soft)" } // others are still to be played
const SIDE = 3 // days shown on each side of the middle one

/** A week of days, with a mark for every game. A day unfolds its scores, and the month opens a calendar. */
export function GamesBar() {
  const { pathname, search } = useLocation()
  const [params, setParams] = useSearchParams()
  const [picked, setPicked] = useState(() => visitorDay())
  const [open, setOpen] = useState<"scores" | "calendar" | null>(null)
  const box = useRef<HTMLElement>(null)
  const focusOn = useRef<string>(null) // the day to focus when the calendar is gone
  const onGamesPage = pathname === "/games"
  const inAddress = params.get("day")
  const day = !onGamesPage ? picked : isDay(inAddress) ? inAddress : visitorDay()
  const [middle, setMiddle] = useState(day)
  const { games: week, error, retry } = useSchedule(addDays(middle, -SIDE), addDays(middle, SIDE))
  const gamesOn = (d: string) => week?.filter((g) => g.date === d) ?? []
  const today = visitorDay()

  const pick = (d: string) => {
    setPicked(d)
    if (onGamesPage) { // the page itself shows the games
      setOpen(null)
      setParams({ day: d })
    } else setOpen(open === "scores" && d === day ? null : "scores")
  }
  const move = (days: number) => { setMiddle(addDays(middle, days)); setOpen(null) }
  // Bring the chosen day into view, but do not move the days when it already is.
  useEffect(() => setMiddle((m) => (day >= addDays(m, -2) && day <= addDays(m, 2) ? m : day)), [day])
  useEffect(() => setOpen(null), [pathname, search])
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      const escape = e instanceof KeyboardEvent
      if (escape ? e.key !== "Escape" : box.current?.contains(e.target as Node)) return
      if (escape && box.current?.contains(document.activeElement)) box.current.querySelector<HTMLElement>("[aria-expanded=true], [data-day][aria-pressed=true]")?.focus()
      setOpen(null)
    }
    window.addEventListener("pointerdown", close)
    window.addEventListener("keydown", close)
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("keydown", close) }
  }, [open])

  useEffect(() => {
    if (focusOn.current) box.current?.querySelector<HTMLElement>(`[data-day="${focusOn.current}"]`)?.focus()
    focusOn.current = null
  })

  const games = gamesOn(day)
  return (
    <section ref={box} aria-label="Games by day" className="border-b border-line">
      <div className="wrap relative flex items-center gap-1 py-1.5">
        <button className="h-9 rounded-md px-2 text-[13px] font-semibold text-soft hover:bg-raised hover:text-ink" aria-expanded={open === "calendar"} aria-haspopup="dialog"
          aria-label={`Calendar, now ${showDay(middle, { month: "long", year: "numeric" })}`} onClick={() => setOpen(open === "calendar" ? null : "calendar")}>
          {showDay(middle, { month: "short" })} <span aria-hidden>▾</span>
        </button>
        {open === "calendar" && (
          <div role="dialog" aria-label="Calendar" className="panel absolute top-full left-4 z-40 mt-1 p-3 shadow-xl">
            <Calendar day={day} month={middle} onPick={(d) => { setPicked(d); setMiddle(d); focusOn.current = d; if (onGamesPage) pick(d); else setOpen("scores") }} />
          </div>
        )}
        <button className="h-9 rounded-md px-2 text-soft hover:bg-raised hover:text-ink" aria-label="Earlier days" onClick={() => move(-5)}>‹</button>
        <div className="flex min-w-0 max-sm:flex-1">
          {Array.from({ length: 2 * SIDE + 1 }, (_, i) => addDays(middle, i - SIDE)).map((d, i) => {
            const list = gamesOn(d), chosen = d === day && (open === "scores" || onGamesPage)
            return (
              <Fragment key={d}>
                <button data-day={d} aria-pressed={chosen} aria-expanded={onGamesPage ? undefined : chosen} onClick={() => pick(d)}
                  aria-label={`${showDay(d, { weekday: "long", month: "long", day: "numeric" })}${week ? `, ${list.length} ${list.length === 1 ? "game" : "games"}` : ""}`}
                  className={`flex h-10 min-w-0 flex-col items-center justify-center gap-1 rounded-md text-[13px] leading-none max-sm:flex-1 sm:w-[74px]
                    ${i === 0 || i === 2 * SIDE ? "max-sm:hidden" : ""} ${chosen ? "bg-raised text-ink ring-2 ring-accent ring-inset" : "text-soft hover:bg-raised hover:text-ink"}`}>
                  <span className="whitespace-nowrap">
                    {d === today ? <strong className="text-accent">Today</strong> : <>{showDay(d, { weekday: "short" })} <strong className="text-ink">{Number(d.slice(8))}</strong></>}
                  </span>
                  <span aria-hidden className="flex h-[5px] gap-px">
                    {list.map((g) => <span key={g.id} className={`w-[2px] rounded-full ${g.status === "postponed" ? "h-[2px] self-end" : ""}`} style={{ background: MARK[g.status] ?? "var(--accent)" }} />)}
                  </span>
                </button>
              {open === "scores" && d === day && ( // here, so that it is next in line for the keyboard
                <div role="group" aria-label="Scores" className="panel absolute inset-x-4 top-full z-40 mt-1 p-3 shadow-xl">
                  <p className="flex justify-between gap-3 px-2 pb-2">
                    <strong>{showDay(day, { weekday: "long", month: "long", day: "numeric" })}</strong>
                    {games.length > 0 && <Link to={`/games?day=${day}`} className="text-[13px] text-soft hover:text-ink">Arenas and TV ›</Link>}
                  </p>
                  {error ? <p className="flex items-center gap-3 px-2 pb-2 text-soft">The schedule is not available right now <button className="control" onClick={() => { focusOn.current = day; retry() }}>Try again</button></p>
                    : !week ? <p className="px-2 pb-2 text-soft">Loading</p>
                    : !games.length ? <p className="px-2 pb-2 text-soft">No games on this day</p>
                    : <div className="grid max-h-[60vh] grid-cols-1 gap-x-8 overflow-y-auto md:grid-cols-2 lg:grid-cols-3">{games.map((g) => <ScoreLine key={g.id} game={g} />)}</div>}
                </div>
              )}
              </Fragment>
            )
          })}
        </div>
        <button className="h-9 rounded-md px-2 text-soft hover:bg-raised hover:text-ink" aria-label="Later days" onClick={() => move(5)}>›</button>
        <NowOrNext />
      </div>
    </section>
  )
}
