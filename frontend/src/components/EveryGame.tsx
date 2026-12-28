import { useRef, useState, type CSSProperties, type ReactNode } from "react"
import { Link, useNavigate } from "react-router"
import { useApi, type Player } from "../lib/api"
import { localDay, showDay } from "../lib/dates"
import { format } from "../lib/format"
import { usePeriod } from "../lib/period"
import { useNextGames } from "./NextGame"
import type { GameRow } from "./Sections"
import { TeamMark } from "./TeamMark"

type Item = { game: GameRow; missed?: boolean; look: ReactNode; className?: string }

const oldestFirst = (a: GameRow, b: GameRow) => a.GAME_DATE.localeCompare(b.GAME_DATE) || a.GAME_ID.localeCompare(b.GAME_ID)
const marginOf = (g: GameRow) => Math.abs(g.TEAM_SCORE != null && g.OPP_SCORE != null ? Number(g.TEAM_SCORE) - Number(g.OPP_SCORE) : Number(g.PLUS_MINUS ?? 0))

/** What there is to say about a game: when, against whom and how it went, with the winner's points first. */
function about({ game, missed }: Item) {
  const [, where, other] = game.MATCHUP.match(/^\S+ (vs\.|@) (\S+)$/) ?? ["", "", game.MATCHUP]
  const points = [Number(game.TEAM_SCORE), Number(game.OPP_SCORE)]
  return { day: showDay(localDay(game.START_UTC, game.GAME_DATE), { month: "short", day: "numeric" }), at: where.replace(".", ""), other,
    won: game.WL === "W", score: missed ? "did not play" : game.TEAM_SCORE == null || game.OPP_SCORE == null ? "" : `${Math.max(...points)}-${Math.min(...points)}` }
}
const inWords = (item: Item) => {
  const { day, at, other, won, score } = about(item)
  return [day, `${at === "@" ? "at" : at} ${other}`, item.missed ? score : `${won ? "won" : "lost"} ${score}`.trim()].join(", ")
}

/** All games of a season as small marks that lead to the games. The one under the mouse is written out beside the title.
 *
 *  For the keyboard and screen readers they are one slider instead of a link for every game: the arrows go through the
 *  games, and Enter opens one. With `thin`, a finger first chooses a mark, which is too small to hit, and then opens it. */
function EveryGame({ title, label, items, thin = false, className, style, children }: {
  title: string; label: string; items: Item[]; thin?: boolean; className: string; style?: CSSProperties; children?: ReactNode
}) {
  const [picked, pick] = useState<number | null>(null), latest = items.length - 1
  const touch = useRef(false), navigate = useNavigate()
  const shown = picked == null ? undefined : items[picked], text = shown && about(shown)
  return (
    <section aria-label={title} className="panel relative mb-4 p-4 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-accent"
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) pick(null) }}>
      <div className="mb-3 flex items-baseline justify-between gap-x-4">
        <h2>{title}</h2>
        <input type="range" className="sr-only" aria-label={label} min={0} max={latest} value={picked ?? latest} aria-valuetext={inWords(items[picked ?? latest])}
          onFocus={() => pick(picked ?? latest)} onChange={(e) => pick(Number(e.target.value))}
          onKeyDown={(e) => { if (e.key === "Enter") void navigate(`/games/${items[picked ?? latest].game.GAME_ID}`) }} />
        {shown && text && (
          <Link to={`/games/${shown.game.GAME_ID}`} className="flex items-center gap-1.5 whitespace-nowrap tabular-nums hover:underline">
            {text.day} <span className="text-soft">{text.at}</span><TeamMark team={text.other} />
            {!shown.missed && <strong className={text.won ? "text-good" : "text-bad"}>{shown.game.WL}</strong>}
            <span className="font-semibold">{text.score}</span>
          </Link>
        )}
      </div>
      <div aria-hidden className={`grid ${className}`} style={style} onPointerLeave={(e) => { if (e.pointerType === "mouse") pick(null) }}>
        {items.map((item, i) => (
          <Link key={item.game.GAME_ID} to={`/games/${item.game.GAME_ID}`} tabIndex={-1} draggable={false} className={`${item.className ?? ""} ${i === picked ? "outline-2 outline-ink" : ""}`}
            onPointerEnter={(e) => { if (e.pointerType === "mouse") pick(i) }} onPointerDown={(e) => { touch.current = e.pointerType !== "mouse" }}
            onMouseDown={(e) => e.preventDefault()} // the slider has the focus, not these
            onClick={(e) => { if (thin && touch.current && picked !== i) { e.preventDefault(); pick(i) } }}>{item.look}</Link>
        ))}
        {children}
      </div>
    </section>
  )
}

const HIGHEST = 30 // points, where a bar is full

/** The season of a team as one bar for each game: up and green for a win, down and red for a loss, and longer the bigger the margin.
 *  The games that are left are only a line. On a phone it is in two rows. */
export function TeamSeason({ id, rows }: { id: number; rows: GameRow[] | undefined }) {
  const { games: left, error } = useNextGames(id) // the next game on the page says when they cannot be loaded
  const played = rows?.filter((r) => r.WL).sort(oldestFirst)
  if (!played?.length || (!left && !error)) return null
  const known = new Set(played.map((g) => g.GAME_ID))
  const toCome = left?.filter((g) => g.type === "Regular Season" && !known.has(g.id)) ?? []
  const wins = played.filter((g) => g.WL === "W").length, all = played.length + toCome.length
  return (
    <EveryGame title="Every game" label={`Games played, ${wins} won and ${played.length - wins} lost`} thin
      className="grid-cols-[repeat(var(--half),minmax(0,1fr))] gap-y-3 sm:grid-cols-[repeat(var(--all),minmax(0,1fr))]"
      style={{ "--all": all, "--half": Math.ceil(all / 2) } as CSSProperties}
      items={played.map((game) => {
        const won = game.WL === "W", size = `max(4px, ${Math.min(marginOf(game), HIGHEST) / HIGHEST * 50}%)`
        return { game, className: "relative h-18 rounded-[2px]",
          look: <span data-bar={game.WL} className={`absolute inset-x-px rounded-[2px] ${won ? "bottom-1/2 bg-good" : "top-1/2 bg-bad"}`} style={{ height: size }} /> }
      })}>
      {toCome.map((g) => <span key={g.id} data-left className="mx-px h-px self-center bg-row" />)}
    </EveryGame>
  )
}

const STEPS = [30, 20, 12, 5] // Game Score, where 10 is average

/** The games of a player's team that the player missed. Only those after the first one played, because nobody knows from when a new
 *  player could have played, and none for a player with several teams, where the day of the trade is not known. */
export function missedGames(played: GameRow[], team: GameRow[], teamId: number | null) {
  if (!played.length || !teamId || played.some((g) => g.TEAM_ID !== teamId)) return []
  const known = new Set(played.map((g) => g.GAME_ID)), first = played.map((g) => g.GAME_DATE).sort()[0]
  return team.filter((g) => g.WL && g.GAME_DATE > first && !known.has(g.GAME_ID))
}

/** The season of a player as one square for each game with the Game Score, stronger the better it is. Missed games are empty. */
export function PlayerSeason({ player, rows }: { player: Player; rows: GameRow[] }) {
  const path = usePeriod().path(`/teams/${player.team_id}/games`)
  const { data, error } = useApi<{ rows: GameRow[] }>(player.team_id ? path : null)
  if (player.team_id && !data && !error) return null
  const played = rows.filter((r) => r.WL), missed = missedGames(played, data?.rows ?? [], player.team_id)
  if (played.length + missed.length < 2) return null
  const items = [...played.map((game) => ({ game, missed: false })), ...missed.map((game) => ({ game, missed: true }))].sort((a, b) => oldestFirst(a.game, b.game))
  return (
    <EveryGame title="Game Score" label={`Games, ${played.length} played${missed.length ? ` and ${missed.length} missed` : ""}`}
      className="grid-cols-[repeat(auto-fill,minmax(28px,1fr))] gap-1 sm:grid-cols-[repeat(auto-fill,32px)]"
      items={items.map(({ game, missed }) => {
        const score = game.GAME_SCORE, step = STEPS.filter((from) => typeof score === "number" && Math.round(score) >= from).length // like the number in the square
        return { game, missed, className: "flex aspect-square items-center justify-center rounded-[4px] text-[12.5px] font-semibold tabular-nums",
          look: missed ? <span data-missed className="size-full rounded-[4px] border border-line" />
            : <span data-step={step} className="flex size-full items-center justify-center rounded-[4px]" style={{ background: `var(--game-${step})`, color: `var(--on-game-${step})` }}>{format(score, "whole")}</span> }
      })} />
  )
}
