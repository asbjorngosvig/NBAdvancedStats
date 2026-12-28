import type { Side } from "../lib/api"
import { addDays, showDay, showTime, visitorDay } from "../lib/dates"
import { useSchedule } from "../lib/schedule"
import { gameState, isPlaying } from "./GamesBar"
import { GameLink, NameLink } from "./Names"
import { Panel, PanelFailed } from "./Page"
import { TeamLogo } from "./TeamMark"

/** The games a team has left, with the one being played now first. One that has just ended stays until its result is in the game log. */
export function useNextGames(team: number) {
  const today = visitorDay()
  const { games, ...rest } = useSchedule(addDays(today, -1), addDays(today, 300), `team_id=${team}&limit=120`)
  // A game that began before midnight can still be played, or have ended just now.
  return { ...rest, games: games?.filter((g) => (g.status !== "final" || g.score_at) && (g.date >= today || isPlaying(g) || g.score_at)) }
}

/** Yesterday, today and tomorrow by name, because they are what most people look for. */
export function dayName(day: string, weekday: "long" | "short" = "long"): string {
  const today = visitorDay()
  if (day === today) return "Today"
  if (day === addDays(today, -1)) return "Yesterday"
  return day === addDays(today, 1) ? "Tomorrow" : showDay(day, { weekday, month: "short", day: "numeric" })
}

function Team({ side, home = false }: { side: Side; home?: boolean }) {
  return (
    <div className={`flex min-w-0 items-center gap-3 max-sm:flex-col max-sm:gap-1.5 max-sm:text-center ${home ? "" : "flex-row-reverse text-right"}`}>
      <TeamLogo team={side.team} className="size-12 max-sm:size-10" />
      <div className="min-w-0">
        {side.id ? <NameLink kind="teams" id={side.id} className="relative z-1 text-[17px] leading-tight font-bold max-sm:text-[14px]">{side.name}</NameLink> : <span className="text-soft">To be decided</span>}
        {side.wins != null && <p className="text-[13px] text-soft tabular-nums">{side.wins}-{side.losses}</p>}
      </div>
    </div>
  )
}

/** The game a team plays now or next, with the visiting team first. */
export function NextGame({ team }: { team: number }) {
  const { games, error, retry } = useNextGames(team)
  if (error) return <div className="mb-4"><PanelFailed title="Next game" error={error} retry={retry} /></div>
  // The result of a game from earlier today can still be missing, but that game is not the next one.
  const game = games?.find((g) => g.status !== "final" && g.status !== "postponed" && gameState(g) !== "Result to come")
  if (!game) return null
  const now = isPlaying(game)
  return (
    <Panel title="Next game" className="relative mb-4 hover:bg-raised">
      <div role="region" aria-label="Next game" className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 py-1 sm:gap-8">
        <Team side={game.away} />
        <div className="text-center">
          {now ? <GameLink id={game.id} className="block font-bold text-live">
            {game.score_at && <strong className="block text-[24px] leading-tight text-ink tabular-nums">{game.away.score}–{game.home.score}</strong>}
            <span className={game.score_at ? "text-[14px]" : "text-[17px]"}>{gameState(game)}</span>
          </GameLink> : <GameLink id={game.id} className="block">
            <strong className="block text-[17px] leading-tight max-sm:text-[15px]">{dayName(game.date)}</strong>
            <span className="text-[15px] font-semibold tabular-nums">{showTime(game.start)}</span>
          </GameLink>}
          {game.national_tv && <p className="text-[12.5px] text-soft">US TV: {game.national_tv}</p>}
        </div>
        <Team side={game.home} home />
      </div>
      {(game.arena || game.neutral) && <p className="mt-2 text-center text-[13px] text-soft">
        {[game.arena, game.city].filter(Boolean).join(", ")}{game.neutral && " (neutral court)"}
      </p>}
    </Panel>
  )
}
