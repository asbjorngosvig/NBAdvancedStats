import type { GameDetails, Side } from "../lib/api"
import { localDay, showDay } from "../lib/dates"
import { won } from "./GamesBar"
import { GameLink } from "./Names"
import { Panel } from "./Page"
import { TeamLogo, TeamMark } from "./TeamMark"

/** The latest finished games between the two teams of a game, also of last season. The visiting team is to the left. */
export function Matchups({ game }: { game: GameDetails }) {
  const { away, home, meetings } = game
  if (!away.id || !home.id) return null
  const wins = (team: Side) => meetings.filter((m) => [[m.home, m.away], [m.away, m.home]].some(([a, b]) => a.id === team.id && won(a, b))).length
  const [first, second] = [away, home].toSorted((a, b) => wins(b) - wins(a)), equal = wins(first) === wins(second)
  return (
    <Panel title="Recent matchups" className="mb-4 flex flex-col" note={meetings.length > 1 && (equal ? `${wins(first)} ${wins(first) === 1 ? "win" : "wins"} each` : <><TeamLogo team={first.team} className="mr-1 size-4.5 align-[-4px]" />{first.team} won {wins(first)} of {meetings.length}</>)}>
      {!meetings.length ? <p className="text-soft">No earlier games between these two teams.</p> : (
        <ul aria-label="Recent matchups" className="flex flex-1 flex-col">
          {meetings.map((m) => {
            const day = localDay(m.start, m.date)
            const kind = m.type !== "Regular Season" && m.type.replace("PlayIn", "Play-In")
            const score = (side: Side, other: Side) => <span className={`w-9 text-center text-[17px] ${won(side, other) ? "font-extrabold" : "text-soft"}`}>{side.score}</span>
            return (
              <li key={m.id} className="relative -mx-4 flex min-h-12 flex-1 items-center gap-2 max-sm:gap-1.5 border-t border-row px-4 py-2 tabular-nums hover:bg-raised">
                <GameLink id={m.id} label={`${m.away.team} ${m.away.score}, ${m.home.team} ${m.home.score}, ${showDay(day, { month: "long", day: "numeric", year: "numeric" })}`} className="mr-auto min-w-0">
                  <span className="block text-[14px] min-[360px]:whitespace-nowrap max-sm:text-[13px]">{showDay(day, { month: "short", day: "numeric", year: "numeric" })}</span>
                  {kind && <span className="block text-[12px] text-soft">{kind}</span>}
                </GameLink>
                <TeamMark team={m.away.team} id={m.away.id} />{score(m.away, m.home)}
                <span className="text-[13px] text-soft">{m.neutral ? "vs." : "at"}</span>
                {score(m.home, m.away)}<TeamMark team={m.home.team} id={m.home.id} />
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}
