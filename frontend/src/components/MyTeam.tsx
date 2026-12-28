import { useEffect, useRef, useState, type ReactNode } from "react"
import { Link } from "react-router"
import { useApi, type Game, type Loaded, type Schedule, type StandingRow } from "../lib/api"
import { addDays, showTime, visitorDay } from "../lib/dates"
import { ordinal } from "../lib/format"
import { dismiss, setMyTeam, useDismissed, useMyTeam } from "../lib/myteam"
import { ownDays, useSchedule } from "../lib/schedule"
import { teamName } from "../lib/teams"
import { gameState, isPlaying, won } from "./GamesBar"
import { dayName } from "./NextGame"
import { TeamLogo, TeamMark } from "./TeamMark"

type Standings = { rows: StandingRow[] }

const Star = ({ full = false, className = "size-5" }: { full?: boolean; className?: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden className={`shrink-0 ${full ? "text-accent" : ""} ${className}`} fill={full ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    <path d="m12 2.8 2.85 5.8 6.35.9-4.6 4.5 1.1 6.3L12 17.300l-5.700 3 1.100-6.300-4.600-4.500 6.350-.9z" />
  </svg>
)

/** Beside the name on a team's page. */
export function MyTeamButton({ id, name }: { id: number; name: string }) {
  const mine = useMyTeam() === id
  return (
    <button aria-pressed={mine} aria-label={`Make ${name} my team`} title={mine ? "My team. Press to remove" : "Make this my team"}
      className="grid size-10 shrink-0 place-items-center rounded-full text-soft hover:bg-raised hover:text-ink" onClick={() => setMyTeam(mine ? null : id)}>
      <Star full={mine} className="size-6" />
    </button>
  )
}

const RECENT = 12 * 3_600_000

/** The game that says most right now: the one of the last hours with its score or result, then the next one. Postponed ones have no new day yet. */
export function mainGame(games: Game[], now = Date.now()): Game | undefined {
  const since = (g: Game) => (g.start ? now - Date.parse(g.start) : NaN)
  const played = games.filter((g) => g.status !== "postponed")
  return played.findLast((g) => isPlaying(g, now) || (since(g) >= 0 && since(g) < RECENT))
    ?? played.find((g) => g.status !== "final" && (g.start ? since(g) < 0 : g.date >= visitorDay(new Date(now))))
}

const SOON = 10 // days, more than any normal break
const LATEST = 200 // results, which is more than all playoffs and the last week before them

/** The next game of a team, the one being played, or the last one when none are left. It asks for the games of everyone, so that the
 *  server is not told which team it is. */
function useMainGame(team: number): { loaded: Loaded<unknown>; game?: Game } {
  const today = visitorDay()
  const own = (games: Game[] | undefined) => games?.filter((g) => [g.home.id, g.away.id].includes(team))
  const { games: near, ...soon } = useSchedule(addDays(today, -1), addDays(today, SOON))
  const first = near && mainGame(own(near)!), noneSoon = !!near && !first
  const { games: far, ...later } = useSchedule(addDays(today, SOON), addDays(today, 300), undefined, noneSoon)
  const next = noneSoon && far ? mainGame(own(far)!) : first, none = noneSoon && !!far && !next
  const last = useApi<Schedule>(none ? `/schedule?end=${addDays(today, 1)}&status=final&order=desc&limit=${LATEST}` : null)
  if (!noneSoon) return { loaded: { ...soon, data: near }, game: first }
  if (!none) return { loaded: { ...later, data: far }, game: next }
  return { loaded: last, game: last.data && own(ownDays(last.data.rows))!.at(-1) }
}

const LINE = "block text-[16px] leading-tight font-bold tabular-nums"

function When({ game, home }: { game: Game; home: boolean }) {
  const [own, other] = home ? [game.home, game.away] : [game.away, game.home], state = gameState(game)
  const scored = own.score != null && other.score != null
  if (isPlaying(game)) return (
    <>
      {scored && <span className={LINE}>{own.team} {own.score}–{other.score} {other.team}</span>}
      <span className={`flex items-center justify-end gap-1.5 text-live ${scored ? "text-[13.5px] font-semibold" : LINE}`}><span aria-hidden className="size-1.5 rounded-full bg-live" />{state}</span>
    </>
  )
  const day = dayName(game.date, "short")
  if (game.status === "final" && scored) return (
    <>
      <span className={LINE}><span className={won(own, other) ? "text-good" : "text-bad"}>{won(own, other) ? "W" : "L"}</span> {Math.max(own.score!, other.score!)}-{Math.min(own.score!, other.score!)}</span>
      <span className="text-[13.5px] text-soft">{day}</span>
    </>
  )
  const later = game.status === "scheduled" && (!game.start || Date.parse(game.start) > Date.now())
  return <><span className={LINE}>{later ? day : state}</span><span className="text-[13.5px] text-soft">{later ? showTime(game.start) : day}</span></>
}

function MainGame({ game, team }: { game: Game; team: number }) {
  const home = game.home.id === team, other = home ? game.away : game.home, [city, nickname] = teamName(other.name)
  const inScore = isPlaying(game) && other.score != null // then both teams are beside the score, and small screens have no room for the name
  return (
    <Link to={`/games/${game.id}`} className="flex items-center gap-2.5 px-4 hover:bg-raised">
      <span className="text-soft">{home || game.neutral ? "vs." : "at"}</span>
      <TeamLogo team={other.team} className="size-8" />
      <span className={`min-w-0 truncate font-semibold ${inScore ? "max-lg:sr-only" : ""}`}>{other.id ? <>{city && <span className="max-lg:sr-only">{city} </span>}{nickname}</> : "To be decided"}</span>
      <span className="ml-auto shrink-0 pl-1 text-right"><When game={game} home={home} /></span>
    </Link>
  )
}

const Failed = ({ retry }: { retry: () => void }) => (
  <p role="alert" className="self-center px-4 text-soft">Could not be loaded. <button className="control ml-1 text-ink" onClick={retry}>Try again</button></p>
)

/** It is as high from the start as with everything in it, so that nothing below it moves. */
const SPACE = "mb-5 h-[142px] md:h-[86px]"

function TeamGames({ id, standings, focus }: { id: number; standings: Loaded<Standings>; focus: boolean }) {
  const box = useRef<HTMLElement>(null)
  const { loaded, game } = useMainGame(id)
  const row = standings.data?.rows.find((r) => r.id === id), side = row ?? (game?.home.id === id ? game.home : game?.away)
  // The button that was pressed to choose is gone.
  useEffect(() => { if (focus) box.current?.focus() }, [focus])
  return (
    <section ref={box} tabIndex={-1} aria-label="My team" className={`panel grid grid-cols-1 grid-rows-2 divide-line overflow-hidden outline-hidden max-md:divide-y md:grid-cols-2 md:grid-rows-1 md:divide-x ${SPACE}`}>
      {side ? (
        <Link to={`/teams/${id}`} className="flex min-w-0 items-center gap-3 px-4 hover:bg-raised">
          <TeamLogo team={side.team} className="size-11" />
          <span className="min-w-0">
            <h2 className="truncate text-[18px] leading-tight">{side.name}</h2>
            {row && <span className="text-[14px]"><strong>{row.record}</strong>{row.conference_rank > 0 && <> <span aria-hidden className="px-1 text-soft">•</span> {ordinal(row.conference_rank)} in the {row.conference}</>}</span>}
          </span>
        </Link>
      ) : standings.error && !game ? <Failed retry={standings.retry} /> : <div />}
      {loaded.error ? <Failed retry={loaded.retry} /> : game ? <MainGame game={game} team={id} />
        : loaded.data ? <p className="self-center px-4 text-soft">No upcoming games.</p> : <div />}
    </section>
  )
}

/** A button that opens all teams. It is only there until a team is chosen, or it is dismissed. */
function Chooser({ standings, onDone }: { standings: Loaded<Standings>; onDone: (chosen: boolean) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null)
  const teams = standings.data?.rows.toSorted((a, b) => a.name.localeCompare(b.name)), ready = !!teams
  useEffect(() => { if (open) (list.current?.querySelector("button") ?? list.current)?.focus() }, [open, ready])
  useEffect(() => {
    if (!open) return
    const outside = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener("pointerdown", outside)
    return () => window.removeEventListener("pointerdown", outside)
  }, [open])
  return (
    <div ref={box} className="relative" onKeyDown={(e) => { if (open && e.key === "Escape") { setOpen(false); button.current?.focus() } }}
      onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      <div className="flex items-center justify-center gap-1">
        <button ref={button} aria-expanded={open} aria-haspopup="dialog" className="flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-soft hover:bg-raised hover:text-ink" onClick={() => setOpen(!open)}>
          <Star className="size-4.5" />Choose my team
        </button>
        <button aria-label="Never ask for my team" title="Don't show this again" className="size-9 rounded-md text-[18px] leading-none text-soft hover:bg-raised hover:text-ink" onClick={() => { dismiss(); onDone(false) }}>×</button>
      </div>
      {open && (
        <div ref={list} tabIndex={-1} role="dialog" aria-label="Choose my team" className="panel absolute inset-x-0 top-full z-30 mx-auto mt-1 max-w-[620px] p-2 shadow-xl outline-hidden">
          {standings.error || teams?.length === 0 ? <Failed retry={standings.retry} /> : !teams ? <p className="p-3 text-center text-soft">Loading</p> : (
            <ul className="grid grid-cols-5 gap-1 sm:grid-cols-6">
              {teams.map((t) => <li key={t.id}>
                <button aria-label={t.name} title={t.name} className="grid h-11 w-full place-items-center rounded-md hover:bg-raised" onClick={() => { setMyTeam(t.id); onDone(true) }}><TeamMark team={t.team} /></button>
              </li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

/** The front page's search with the team of the visitor below it, or the button to choose one. */
export function MyTeam({ children }: { children: ReactNode }) {
  const id = useMyTeam(), dismissed = useDismissed(), standings = useApi<Standings>("/standings")
  const [chosen, setChosen] = useState(false), top = useRef<HTMLDivElement>(null)
  // A saved id that is no team of today counts as none, but the space for it is there already.
  const unknown = id !== null && !!standings.data?.rows.length && !standings.data.rows.some((r) => r.id === id)
  const ask = !dismissed && (id === null || unknown)
  const chooser = ask && <Chooser standings={standings} onDone={(picked) => { setChosen(picked); if (!picked) top.current?.focus() }} />
  return (
    <>
      <div ref={top} tabIndex={-1} className={`mx-auto max-w-[620px] pt-6 text-center outline-hidden sm:pt-12 ${id === null && ask ? "pb-7 sm:pb-9" : "pb-10 sm:pb-14"}`}>
        {children}
        {!unknown && chooser && <div className="mt-3">{chooser}</div>}
      </div>
      {unknown ? <div className={SPACE}>{chooser}</div> : id !== null && <TeamGames key={id} id={id} standings={standings} focus={chosen} />}
    </>
  )
}
