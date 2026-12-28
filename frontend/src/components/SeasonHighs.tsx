import { localDay, showDay } from "../lib/dates"
import { format, type Format } from "../lib/format"
import { GameLink } from "./Names"
import { Panel } from "./Page"
import type { GameRow } from "./Sections"
import { TeamMark } from "./TeamMark"

const SHOTS = 10 // in a game, or one shot that went in would be the best game of many

/** True shooting, which counts threes and free throws too. */
function trueShooting({ PTS, FGA, FTA }: GameRow) {
  if (typeof PTS !== "number" || typeof FGA !== "number" || typeof FTA !== "number") return null
  const shots = FGA + 0.44 * FTA
  return shots >= SHOTS ? PTS / (2 * shots) : null
}

const count = (stat: string) => (game: GameRow) => game[stat]
const STATS: { label: string; name: string; of: (game: GameRow) => unknown; as: Format; title?: string }[] = [
  ...[["PTS", "points"], ["REB", "rebounds"], ["AST", "assists"], ["STL", "steals"], ["BLK", "blocks"]].map(([stat, name]) => ({ label: stat, name, of: count(stat), as: "whole" as const })),
  { label: "TS%", name: "percent true shooting", of: trueShooting, as: "share", title: `Games with at least ${SHOTS} shots` }]

/** The finished game with the most of each stat, and the latest one of equals. Leaves out a stat without any, and everything
 *  for a player with a single game, which cannot be a high. `rows` can be in any order. */
export function seasonHighs(rows: GameRow[]) {
  const done = rows.filter((r) => r.WL)
  if (done.length < 2) return []
  return STATS.flatMap(({ of, ...stat }) => {
    let best: { value: number; game: GameRow } | undefined
    for (const game of done) {
      const value = of(game)
      if (typeof value !== "number" || value <= 0) continue
      if (!best || value > best.value || (value === best.value && game.GAME_DATE > best.game.GAME_DATE)) best = { value, game }
    }
    return best ? [{ ...stat, ...best }] : []
  })
}

/** The player's best of the season in the main stats. Each leads to its game. */
export function SeasonHighs({ rows }: { rows: GameRow[] }) {
  const highs = seasonHighs(rows)
  if (!highs.length) return null
  return (
    <Panel title="Season highs" className="mb-4 overflow-hidden pb-0!">
      <ul className="-mx-4 grid grid-cols-3 border-t border-line sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none">
        {highs.map(({ label, name, as, title, value, game }) => {
          const [, where, other] = game.MATCHUP.match(/^\S+ (vs\.|@) (\S+)$/) ?? ["", "", game.MATCHUP]
          const day = showDay(localDay(game.START_UTC, game.GAME_DATE), { month: "short", day: "numeric" }), at = where.replace(".", "")
          return (
            <li key={label} className="relative flex flex-col px-4 py-3 shadow-[0_0_0_0.5px_var(--line)] hover:bg-raised max-sm:px-3">
              <span className="caps" title={title}>{label}</span>
              <GameLink id={game.GAME_ID} label={`${format(value, as)} ${name}, ${at} ${other}, ${day}`} className="text-[32px] leading-tight font-bold tabular-nums">{format(value, as)}</GameLink>
              <span className="mt-1 flex items-center gap-1.5 text-[13px]"><span className="text-soft">{at}</span><TeamMark team={other} /></span>
              <span className="mt-0.5 text-[13px]">{day}</span>
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}
