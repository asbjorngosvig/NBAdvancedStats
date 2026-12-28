import { useState } from "react"
import { Navigate, useLocation, useSearchParams } from "react-router"
import { gameState, isPlaying, won } from "../components/GamesBar"
import { Failed, isMissing, Loading, MoreGames, Page } from "../components/Page"
import { GameLink, NameLink } from "../components/Names"
import { StatName } from "../components/StatName"
import { TeamMark } from "../components/TeamMark"
import { Rated } from "../components/Tier"
import type { Game, Side } from "../lib/api"
import { addDays, isDay, showDay, visitorDay } from "../lib/dates"
import { useSchedule } from "../lib/schedule"
import { teamName } from "../lib/teams"

/** The team's mark and name, with the mark next to the score. Phones only have room for the mark, and where the
 *  whole game is on one line there is only room for the city on wide screens. */
function Team({ side, bold, home = false }: { side: Side; bold: boolean; home?: boolean }) {
  const [city, name] = teamName(side.name)
  return (
    <div className={`flex min-w-0 items-center gap-2.5 ${home ? "" : "flex-row-reverse"}`}>
      <TeamMark team={side.team} id={side.id} />
      {side.id ? <NameLink kind="teams" id={side.id} className={`relative z-1 truncate max-md:hidden ${bold ? "font-bold" : "font-medium"}`}><span className="lg:max-[85rem]:hidden">{city && `${city} `}</span>{name}</NameLink>
        : <span className="truncate text-soft max-md:hidden">To be decided</span>}
    </div>
  )
}

/** Who scored the most for a team. Players with equally many share the place. */
function TopScorer({ side }: { side: Side }) {
  const top = side.top_scorers ?? []
  if (!top.length) return <span />
  return (
    <span className="flex min-w-0 items-baseline gap-1.5 text-[14px] lg:max-[85rem]:gap-1 lg:max-[96rem]:text-[13px]">
      <TeamMark letters team={side.team} className="self-center" />
      <span className="relative z-1 truncate" title={`Most points for ${side.name}: ${top.map((p) => p.name).join(", ")}`}>{top.map((p, i) => <span key={p.id}>{i > 0 && ", "}<NameLink kind="players" id={p.id}>{p.name}</NameLink></span>)}</span>
      <span className="shrink-0"><strong className="tabular-nums">{top[0].points}</strong> pts</span>
    </span>
  )
}

/** How worth watching a game is expected to be. Pressing it tells why. */
function Watchability({ watch }: { watch: NonNullable<Game["watch"]> }) {
  const about = { name: "Watchability", text: `How good the game is expected to be, from 0 to 100. Half of all possible games are below 50. Strong teams ${watch.strength}, even game ${watch.even}, stars who can play ${watch.stars}` }
  return (
    <span className="relative z-1 flex shrink-0 items-baseline gap-1.5 text-[13px] text-soft">
      <StatName cover label="Watchability" about={about} />
      <strong className="min-w-6 text-right text-[16px] tabular-nums"><Rated percentile={watch.score}>{watch.score}</Rated></strong>
    </span>
  )
}

function GameLine({ game }: { game: Game }) {
  const { away, home } = game, state = gameState(game), final = game.status === "final"
  const label = [game.label, game.sub_label, game.type !== "Regular Season" && game.type !== game.label && game.type].filter(Boolean).join(" · ")
  const place = [game.arena, game.city].filter(Boolean).join(", ")
  const score = (side: Side, other: Side) => <span className={isPlaying(game) || won(side, other) ? "font-bold" : "text-soft"}>{side.score}</span>
  return (
    <article className="relative grid grid-cols-[76px_1fr_84px_1fr] items-center gap-x-3 gap-y-1.5 border-t border-row px-4 py-2.5 first:border-t-0 hover:bg-raised max-sm:px-3 lg:max-[85rem]:gap-x-2.5 lg:max-[85rem]:px-3 lg:grid-cols-[72px_minmax(0,1fr)_80px_minmax(0,1fr)_minmax(0,3.2fr)] min-[85rem]:grid-cols-[84px_minmax(0,1fr)_88px_minmax(0,1fr)_minmax(0,1.9fr)]">
      <GameLink id={game.id} label={[away.team, away.score, state, home.score, home.team].filter((x) => x != null).join(" ")}
        className={`text-[13px] font-bold ${isPlaying(game) ? "text-live" : "text-soft"}`}>{state}</GameLink>
      <Team side={away} bold={final && won(away, home)} />
      <span className="flex justify-center gap-1.5 text-[16px] tabular-nums">
        {home.score != null && away.score != null ? <>{score(away, home)}<span className="text-soft">–</span>{score(home, away)}</>
          : <span className="text-[13px] text-soft">{game.neutral ? "vs." : "@"}</span>}
      </span>
      <Team side={home} bold={final && won(home, away)} home />
      <div className="col-span-full min-w-0 lg:col-span-1">
        {final ? <div className="grid grid-cols-1 gap-x-2 gap-y-0.5 sm:grid-cols-2"><TopScorer side={away} /><TopScorer side={home} /></div>
          : <div className="flex items-baseline justify-between gap-3">
            <p className="truncate text-[13px] text-soft">{[place, game.national_tv && `US TV: ${game.national_tv}`].filter(Boolean).join(" · ")}</p>
            {game.watch && game.status === "scheduled" && !isPlaying(game) && <Watchability watch={game.watch} />}
          </div>}
        {label && <p className="truncate text-[12px] text-soft">{label}</p>}
      </div>
    </article>
  )
}

/** The page used to be called Games. */
export const OldGamesAddress = () => <Navigate replace to={`/schedule${useLocation().search}`} />

/** The games of seven days, by day. Only the first week says so when there are none. */
function Week({ start, first }: { start: string; first: boolean }) {
  const { games: week, error, retry } = useSchedule(start, addDays(start, 6))
  if (error) return <Failed error={error} retry={retry} missing="The schedule is not available yet." />
  if (!week) return <Loading />
  const days = Map.groupBy(week, (g) => g.date)
  return (
    <>
      {first && (!days.size ? <p className="py-12 text-center text-soft">No games this week.</p>
        : !days.has(start) && <p className="mb-6 text-soft">No games on {showDay(start, { weekday: "long", month: "long", day: "numeric" })}.</p>)}
      {[...days].map(([d, games]) => (
        <section key={d} className="mb-7">
          <h2 className="mb-2.5">{d === visitorDay() ? "Today, " : ""}{showDay(d, { weekday: "long", month: "long", day: "numeric" })}
            <span className="ml-2 font-normal text-soft">{games.length} {games.length === 1 ? "game" : "games"}</span></h2>
          <div className="panel overflow-hidden">{games.map((g) => <GameLine key={g.id} game={g} />)}</div>
        </section>
      ))}
    </>
  )
}

/** A week of games, and a button for the next one, which starts on the next day with a game. So breaks are skipped. */
function Weeks({ day }: { day: string }) {
  const [starts, setStarts] = useState([day])
  const [wanted, setWanted] = useState(1)
  const after = addDays(starts[starts.length - 1], 7)
  const { games: later, error, retry } = useSchedule(after, addDays(after, 300), "limit=60") // more than there are in two days
  const more = later ? later.length > 0 : error ? !isMissing(error) : starts.length > 1 // stays while the next ones are loaded
  // A click while the next games are being loaded counts when they arrive.
  if (later?.length && starts.length < wanted) setStarts([...starts, later[0].date])
  return (
    <>
      {starts.map((start) => <Week key={start} start={start} first={start === day} />)}
      {more && (
        <MoreGames onClick={() => { setWanted(starts.length + 1); if (error) retry() }} />
      )}
    </>
  )
}

export function SchedulePage() {
  const inAddress = useSearchParams()[0].get("day")
  const day = isDay(inAddress) ? inAddress : visitorDay()
  return <Page title="Schedule"><Weeks key={day} day={day} /></Page>
}
