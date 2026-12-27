import { useSearchParams } from "react-router"
import { gameState, won } from "../components/GamesBar"
import { Failed, Loading, Page } from "../components/Page"
import { NameLink } from "../components/Names"
import { TeamMark } from "../components/TeamMark"
import type { Game, Side } from "../lib/api"
import { addDays, isDay, showDay, visitorDay } from "../lib/dates"
import { useSchedule } from "../lib/schedule"

function Line({ side, other }: { side: Side; other: Side }) {
  return (
    <div className="flex items-baseline gap-3 text-[16px]">
      <TeamMark team={side.team} id={side.id} />
      {side.id ? <NameLink kind="teams" id={side.id} className="truncate font-semibold">{side.name}</NameLink> : <span className="text-soft">To be decided</span>}
      {side.wins != null && <span className="text-[13px] text-soft">{side.wins}-{side.losses}</span>}
      {side.score != null && <span className={`ml-auto tabular-nums ${won(side, other) ? "font-bold" : "text-soft"}`}>{side.score}</span>}
    </div>
  )
}

export function GameCard({ game }: { game: Game }) {
  return (
    <article className="panel flex flex-col gap-1.5 p-4">
      <p className="mb-1 flex justify-between gap-3 text-[13px] text-soft">
        <strong className={gameState(game) === "In progress" ? "text-live" : "text-ink"}>{gameState(game)}</strong>
        <span className="truncate">{[game.label, game.sub_label, game.type !== "Regular Season" && game.type !== game.label && game.type].filter(Boolean).join(" · ")}</span>
      </p>
      <Line side={game.away} other={game.home} />
      <Line side={game.home} other={game.away} />
      <p className="mt-1 text-[13px] text-soft">
        {[game.arena, game.city].filter(Boolean).join(", ")}{game.national_tv && <><br />US TV: {game.national_tv}</>}
      </p>
    </article>
  )
}

export function GamesPage() {
  const [params] = useSearchParams()
  const inAddress = params.get("day")
  const day = isDay(inAddress) ? inAddress : visitorDay()
  const { games: week, error, retry } = useSchedule(day, addDays(day, 6))
  const days = Map.groupBy(week ?? [], (g) => g.date)
  return (
    <Page title="Games" text="A week of games from the day chosen above. Days and times are in your own time zone.">
      {error ? <Failed error={error} retry={retry} missing="The schedule is not available yet." /> : !week ? <Loading /> : <>
        {!days.size ? <p className="py-12 text-center text-soft">No games this week.</p>
          : !days.has(day) && <p className="mb-6 text-soft">No games on {showDay(day, { weekday: "long", month: "long", day: "numeric" })}.</p>}
        {[...days].map(([d, games]) => (
          <section key={d} className="mb-8">
            <h2 className="mb-3">{d === visitorDay() ? "Today, " : ""}{showDay(d, { weekday: "long", month: "long", day: "numeric" })}
              <span className="ml-2 font-normal text-soft">{games.length} {games.length === 1 ? "game" : "games"}</span></h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{games.map((g) => <GameCard key={g.id} game={g} />)}</div>
          </section>
        ))}
      </>}
    </Page>
  )
}
