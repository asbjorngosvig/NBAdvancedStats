import type { GameRow } from "../components/Sections"
import type { Kind, Row, SeasonRow } from "./api"
import { format, unit, type Format } from "./format"
import { FULL_NAMES } from "./names"
import { CATEGORIES, columnsOf, formatOf, statName, type Column, type Mode } from "./stats"

// The numbers and the geometry of the diagrams, without any drawing.

export type DiagramType = "scatter" | "bars" | "radar" | "line" | "career" | "duel"
export const TYPES: [DiagramType, string][] = [["scatter", "Scatter plot"], ["duel", "Head to head"], ["bars", "Bars"], ["radar", "Radar"], ["line", "Trend"], ["career", "Careers"]]
/** Careers and two players against each other are not for teams. */
export const typesOf = (kind: Kind) => TYPES.filter(([id]) => kind === "players" || (id !== "career" && id !== "duel"))
/** How many players or teams can be picked for each type. */
export const MOST: Record<DiagramType, number> = { scatter: 10, bars: 20, radar: 3, line: 3, career: 4, duel: 2 }
/** James, Durant, Curry and Dončić, the careers that are there before anyone is picked. */
export const CAREERS = [2544, 201142, 201939, 1629029]
export const MOST_STATS = 10, LEAST_STATS = 3
export const COUNTS = ["5", "10", "15", "20", "30"], WINDOWS = ["1", "5", "10", "20"]

/** The stats that each type starts with. */
export const START: Record<Kind, { x: string; y: string; stat: string; stats: string[]; log: string }> = {
  teams: { x: "ORTG", y: "DRTG", stat: "NETRTG", log: "PLUS_MINUS",
    stats: ["EFG_PCT", "TOV_PCT", "OREB_PCT", "FTM_RATE", "OPP_EFG_PCT", "OPP_TOV_PCT", "DREB_PCT", "OPP_FTM_RATE"] },
  players: { x: "USG_PCT", y: "TS_PCT", stat: "PTS", log: "PTS", stats: ["PTS", "TS_PCT", "FG3_PCT", "AST", "TOV", "REB", "STL", "BLK"] },
}

/** The stats when two players are compared. All of them are calculated, so that every season has them. */
export const DUELS: { id: string; name: string; stats: string[] }[] = [
  { id: "overall", name: "All-round", stats: ["PTS", "REB", "AST", "STL", "BLK", "TOV", "FG3_PCT", "TS_PCT"] },
  { id: "scoring", name: "Scoring", stats: ["PTS", "FG_PCT", "FG3M", "FG3_PCT", "FTA", "FT_PCT", "EFG_PCT", "TS_PCT"] },
  { id: "defense", name: "Defense", stats: ["DREB", "STL", "BLK", "PF", "STL_PCT", "BLK_PCT", "DBPM", "DWS"] },
  { id: "impact", name: "Impact", stats: ["PER", "BPM", "OBPM", "DBPM", "VORP", "WS", "OWS", "DWS"] },
]

/** The stats to choose from, each one once, in the categories of the tables. */
export function choices(kind: Kind, exists: (c: Column) => boolean): { name: string; columns: Column[] }[] {
  const seen = new Set<string>()
  return CATEGORIES[kind].map((c) => ({ name: c.name, columns: columnsOf(c).filter((s) => exists(s) && !seen.has(s.stat) && seen.add(s.stat)) }))
    .filter((c) => c.columns.length)
}

/** The players or teams in the address, or null when there is nothing about them. The latest ones stay when there are too many. */
export function parseIds(text: string | null, most: number): number[] | null {
  if (!text) return null
  return [...new Set(text.split(",").filter((id) => /^\d{1,12}$/.test(id)).map(Number))].slice(-most)
}

const PER: Record<Mode, string> = { game: " per game", 36: " per 36 minutes", 100: " per 100 possessions", total: "" }
/** The whole name of a stat, for example "Points per game". */
export const nameOf = (c: Column, mode: Mode) => (FULL_NAMES[c.stat] ?? c.label).replace(/ and tier$|, or tempo$/, "") + (c.scaled ? PER[mode] : "")
/** A name in the middle of a sentence. The names of methods keep their capital letters. */
export const inside = (name: string) => (/^(Player [EI]|Box P|Win S|Offensive (Box|Win)|Defensive (Box|Win)|Simple R)/.test(name) ? name : name[0].toLowerCase() + name.slice(1))
export const show = (value: number | null, c: Column, mode: Mode) => format(value, formatOf(c, mode)) + (value === null ? "" : unit(c.format))
export const valueOf = (row: Row, c: Column, mode: Mode): number | null => {
  const value = row[statName(c, mode)]
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

/** Whether someone has played enough to be compared with the league in this stat. Every team has. */
export const isRanked = (kind: Kind, row: Row, c: Column, mode: Mode) =>
  valueOf(row, c, mode) !== null && (kind === "teams" || row.percentiles?.[statName(c, mode)] != null)

/** The share of the ranked players or teams that are worse, so 100 is best also when a low number is good. For those with
 *  too few minutes it is where their number would be. */
export function percentileOf(kind: Kind, rows: Row[], row: Row, c: Column, mode: Mode): number | null {
  const value = valueOf(row, c, mode), known = row.percentiles?.[statName(c, mode)]
  if (value === null) return null
  if (known != null) return known
  const others = rows.filter((r) => r.id !== row.id && isRanked(kind, r, c, mode)).map((r) => valueOf(r, c, mode)!)
  return others.length ? (100 * others.filter((o) => (c.low ? o > value : o < value)).length) / others.length : null
}

/** Which of two is ahead, judged by what is shown so that equal numbers are equal. Nobody is when a number is missing, or when
 *  only one of them has enough minutes or shots to be ranked. */
export function aheadIn(kind: Kind, pair: [Row, Row], c: Column, mode: Mode): 0 | 1 | null {
  const [a, b] = pair.map((r) => valueOf(r, c, mode))
  if (a === null || b === null || show(a, c, mode) === show(b, c, mode) || isRanked(kind, pair[0], c, mode) !== isRanked(kind, pair[1], c, mode)) return null
  return a > b === !c.low ? 0 : 1
}

export const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length

/** The highest or lowest first. Those without a number are left out. */
export function ordered(rows: Row[], c: Column, mode: Mode, lowest: boolean): { row: Row; value: number }[] {
  return rows.flatMap((row) => { const value = valueOf(row, c, mode); return value === null ? [] : [{ row, value }] })
    .sort((a, b) => (lowest ? a.value - b.value : b.value - a.value) || a.row.name.localeCompare(b.row.name))
}

/** The best ones, for the diagram that is there before anyone is picked. */
export const examples = (rows: Row[], stat: string, count: number): number[] =>
  rows.filter((r) => typeof r[stat] === "number" && r.percentiles?.[stat] !== null)
    .sort((a, b) => (b[stat] as number) - (a[stat] as number)).slice(0, count).map((r) => r.id)

/** A stat in the game logs. The average of some games is the sum of `made` through the sum of `tried`, so that a game
 *  with one shot does not count as much as a game with twenty. */
export type LogStat = { id: string; name: string; label: string; format: Format; low?: boolean; made: (g: GameRow) => number | null; tried?: (g: GameRow) => number | null }
const num = (g: GameRow, name: string) => (typeof g[name] === "number" ? g[name] : null)
const both = (a: number | null, b: number | null, how: (a: number, b: number) => number) => (a === null || b === null ? null : how(a, b))
const count = (id: string, label = id, low = false): LogStat => ({ id, label, name: `${FULL_NAMES[id]} per game`, format: "one", low, made: (g) => num(g, id) })
const share = (id: string, label: string, made: LogStat["made"], tried: LogStat["made"]): LogStat => ({ id, label, name: FULL_NAMES[id], format: "share", made, tried })
const BOX = [count("PTS"), count("REB"), count("AST"), count("STL"), count("BLK"), count("TOV", "TOV", true), count("FG3M", "3PM"),
  share("TS_PCT", "TS%", (g) => num(g, "PTS"), (g) => both(num(g, "FGA"), num(g, "FTA"), (shots, free) => 2 * (shots + 0.44 * free))),
  share("EFG_PCT", "eFG%", (g) => both(num(g, "FGM"), num(g, "FG3M"), (all, threes) => all + 0.5 * threes), (g) => num(g, "FGA")),
  share("FG_PCT", "FG%", (g) => num(g, "FGM"), (g) => num(g, "FGA")),
  share("FG3_PCT", "3P%", (g) => num(g, "FG3M"), (g) => num(g, "FG3A")),
  share("FT_PCT", "FT%", (g) => num(g, "FTM"), (g) => num(g, "FTA"))]
export const LOG_STATS: Record<Kind, LogStat[]> = {
  players: [...BOX, { id: "MIN", label: "MIN", name: "Minutes per game", format: "one", made: (g) => num(g, "MIN") },
    { id: "PLUS_MINUS", label: "+/−", name: "Plus/minus per game", format: "signed", made: (g) => num(g, "PLUS_MINUS") }],
  teams: [{ id: "PLUS_MINUS", label: "Margin", name: "Margin per game", format: "signed", made: (g) => num(g, "PLUS_MINUS") }, ...BOX,
    { id: "OPP_PTS", label: "Opp PTS", name: "Points allowed per game", format: "one", low: true, made: (g) => num(g, "OPP_SCORE") }],
}

export type LogPoint = { game: GameRow; at: number; value: number | null; average: number | null }
/** The number of one game or bar, without ".0" when it is whole. */
export const single = (v: number | null, as: Format) => format(v, as).replace(/\.0$/, "") + (v === null ? "" : unit(as))
/** Every game, oldest first, with the average of it and those before, `size` games in all. There is none until that many were played. */
export function rolling(games: GameRow[], stat: LogStat, size: number): LogPoint[] {
  const all = games.map((game) => ({ game, at: Date.parse(game.START_UTC ?? `${game.GAME_DATE}T12:00`), made: stat.made(game), tried: stat.tried ? stat.tried(game) : 1 }))
    .sort((a, b) => a.at - b.at)
  const average = (some: typeof all) => {
    const known = some.filter((g) => g.made !== null && g.tried !== null), tried = known.reduce((sum, g) => sum + g.tried!, 0)
    return tried > 0 ? known.reduce((sum, g) => sum + g.made!, 0) / tried : null
  }
  return all.map((g, i) => ({ game: g.game, at: g.at, value: average([g]), average: i + 1 < size ? null : average(all.slice(i + 1 - size, i + 1)) }))
}

/** The seasons since a career began, where the first one with a game is number 1 and `value` is null without a number.
 *  A season that was missed counts too, so the next one is not `joined` to the one before it. */
export type CareerPoint = { number: number; season: string; teams: string[]; games: number | null; value: number | null; joined: boolean }
/** One stat in every season, or with `total` everything until then. The rows come with the first season first. */
export function careerLine(rows: SeasonRow[], stat: string, total = false): CareerPoint[] {
  const first = parseInt(rows[0]?.season)
  let sum = 0
  const points = rows.map((r): CareerPoint => {
    const raw = r.stats[stat] ?? null
    return { number: parseInt(r.season) - first + 1, season: r.season, teams: r.teams, games: r.stats.GP ?? null, value: total ? (sum += raw ?? 0) : raw, joined: false }
  })
  return points.map((p, i) => ({ ...p, joined: i > 0 && p.value !== null && points[i - 1].value !== null && (total || p.number === points[i - 1].number + 1) }))
}

/** Round numbers from `low` to `high`, about `count` of them. */
export function ticks(low: number, high: number, count: number): number[] {
  const rough = (high - low) / Math.max(1, count)
  if (!(rough > 0)) return [low]
  const power = 10 ** Math.floor(Math.log10(rough)), step = power * ([1, 2, 5].find((n) => n * power >= rough * 0.8) ?? 10)
  const found: number[] = []
  for (let i = Math.ceil(low / step - 1e-9); i * step <= high + step * 1e-9; i++) found.push(Number((i * step).toPrecision(12)))
  return found
}
/** The numbers beside an axis, without ".0" when all of them end with that. */
export function tickTexts(values: number[], as: Format): string[] {
  const texts = values.map((v) => format(v, as))
  const short = as !== "fraction" && texts.every((t) => /\.0+$/.test(t)) ? texts.map((t) => t.replace(/\.0+$/, "")) : texts
  return short.map((t) => t + unit(as))
}

/** The part of an axis that has all values, with a little room at both ends. */
export function around(values: number[], room = 0.07): [number, number] {
  const low = Math.min(...values), high = Math.max(...values), more = (high - low) * room || Math.abs(high) * 0.1 || 1
  return [low - more, high + more]
}

const DAY = 86_400_000
/** Days for the axis of a season: the first of each month, or every few days when it is short. They begin at midnight where the visitor is. */
export function dayTicks(from: number, to: number, most: number): { at: number; month: boolean }[] {
  const days = (to - from) / DAY, found: { at: number; month: boolean }[] = [], start = new Date(from)
  if (days > 50) {
    for (let i = 1; ; i++) {
      const at = new Date(start.getFullYear(), start.getMonth() + i, 1).getTime()
      if (at > to) return found
      found.push({ at, month: true })
    }
  }
  const step = [1, 2, 4, 7, 14].find((n) => days / n <= most) ?? 28
  const midnight = (i: number) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i).getTime() // a day can have 23 or 25 hours
  for (let i = midnight(0) < from ? 1 : 0; midnight(i) <= to; i += step) found.push({ at: midnight(i), month: false })
  return found
}

const NARROW = /[iljtfrI1 .,:;'’|()/-]/, WIDE = /[mwMW%@]/, CAPITAL = /[A-Z0-9+−–&]/
/** About how wide a text is, rather too much than too little. Works the same everywhere, also without a screen. */
export const textWidth = (text: string, size: number) =>
  size * [...text].reduce((sum, c) => sum + (NARROW.test(c) ? 0.36 : WIDE.test(c) ? 0.9 : CAPITAL.test(c.normalize("NFD")[0]) ? 0.67 : 0.57), 0)
/** The text in lines that are not wider than `width`, except for a single word that is. */
export function wrap(text: string, size: number, width: number): string[] {
  const lines: string[] = []
  for (const word of text.split(" ")) {
    const last = lines.at(-1)
    if (last !== undefined && textWidth(`${last} ${word}`, size) <= width) lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  return lines
}

/** Names in at most two lines, as large as they can be while all have the same size. A name with a hyphen is broken there
 *  before it gets very small. */
export function fitNames(names: string[], width: number, sizes: number[]): { size: number; lines: string[][] } {
  const lines = (size: number, hyphens: boolean) => names.map((n) => wrap(n, size, width).flatMap((l) => (hyphens && textWidth(l, size) > width ? l.split(/(?<=-)/) : [l])))
  const tries = [...sizes.map((size) => ({ size, hyphens: false })), ...[15, 13, 11, 9].map((size) => ({ size, hyphens: true }))].map((t) => ({ size: t.size, lines: lines(t.size, t.hyphens), most: t.hyphens ? 4 : 2 }))
  const { size, lines: found } = tries.find((t) => t.lines.every((l) => l.length <= t.most && l.every((part) => textWidth(part, t.size) <= width))) ?? tries.at(-1)!
  return { size, lines: found }
}

export type Box = { x: number; y: number; w: number; h: number }
export const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
export type Label = { x: number; y: number; r: number; text: string; size: number }

const AROUND = [[1, 0], [-1, 0], [0, -1], [0, 1], [1, -1], [1, 1], [-1, -1], [-1, 1]]
/** A place for every label beside its point, inside `area`. No label covers another or anything in `taken`, and points in the
 *  way are avoided when possible. `steps` is how far away from the point they may be. A label without room is null. */
export function placeLabels(labels: Label[], area: Box, taken: Box[], points: Box[], steps: number[]): (Box | null)[] {
  const placed = [...taken]
  return labels.map((label) => {
    const w = textWidth(label.text, label.size), h = label.size * 1.2
    let best: Box | null = null, least = Infinity
    for (const step of steps) for (const [dx, dy] of AROUND) {
      const gap = label.r + step, up = dy * (dx ? gap * 0.8 : gap)
      const box = { x: label.x + dx * gap - (dx > 0 ? 0 : dx < 0 ? w : w / 2), y: label.y + up - (dy > 0 ? 0 : dy < 0 ? h : h / 2), w, h }
      if (box.x < area.x || box.y < area.y || box.x + w > area.x + area.w || box.y + h > area.y + area.h) continue
      if (placed.some((p) => overlap(p, box) > 0)) continue
      const cost = step * 4 + points.reduce((sum, p) => sum + overlap(p, box), 0) + (dy && dx ? 3 : 0)
      if (cost < least) { best = box; least = cost }
    }
    if (best) placed.push(best)
    return best
  })
}
