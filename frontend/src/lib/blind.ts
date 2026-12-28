import type { Row } from "./api"
import { HEADLINE, perGame } from "./profile"
import { RATING } from "./tiers"

/** What is shown about both players. */
export const BLIND_STATS = ["PTS", "REB", "AST", "TS_PCT", "STOCKS", "BPM"].map((stat) => HEADLINE.players.find((c) => c.stat === stat)!)
export const BLIND_PATH = `/players?columns=${[...BLIND_STATS.map(perGame), RATING, "MIN_PG"]}&qualified=true`

const MINUTES = 24 // per game, for a regular
const CLOSEST = 2, FURTHEST = 6 // points of rating between the two. Less makes no real difference, and more is too easy.
const REMEMBERED = 300 // pairs that do not come again

export type Pair = [Row, Row]
const number = (row: Row, stat: string) => row[stat] as number
const pairName = ([a, b]: Pair) => [a.id, b.id].sort((x, y) => x - y).join("-")
/** The first position is the main one: a G-F is mostly a guard. */
const sameKind = ([a, b]: Pair) => !!a.position && a.position[0] === b.position?.[0]

export const regulars = (rows: Row[]) =>
  rows.filter((r) => [...BLIND_STATS.map(perGame), RATING, "MIN_PG"].every((stat) => Number.isFinite(r[stat])) && number(r, "MIN_PG") >= MINUTES)

/** Whether two players are hard to choose between: a similar rating, and nobody is ahead in everything. */
export function isClose([a, b]: Pair): boolean {
  const gap = Math.abs(number(a, RATING) - number(b, RATING))
  const ahead = (x: Row, y: Row) => BLIND_STATS.every((c) => number(x, perGame(c)) >= number(y, perGame(c)))
  return gap >= CLOSEST && gap <= FURTHEST && !ahead(a, b) && !ahead(b, a)
}

/** Which of the two our rating prefers. */
export const preferred = ([a, b]: Pair): 0 | 1 => (number(a, RATING) > number(b, RATING) ? 0 : 1)

/** A pair that was not seen before, without the players of the last one, and with the same kind of position if there is one. */
export function nextPair(rows: Row[], seen: string[], random = Math.random): Pair | null {
  const players = regulars(rows), known = new Set(seen), last = seen.at(-1)?.split("-") ?? []
  const all = players.flatMap((a, i) => players.slice(i + 1).map((b): Pair => [a, b])).filter(isClose)
  const others = all.filter((pair) => !pair.some((p) => last.includes(String(p.id)))), fresh = others.filter((pair) => !known.has(pairName(pair)))
  const pairs = [fresh.filter(sameKind), fresh, others.filter(sameKind), others, all].find((some) => some.length)
  if (!pairs) return null
  const one = <T,>(from: T[]) => from[Math.floor(random() * from.length)]
  // The player comes first, so that the best ones, who have few like them, come as often as others.
  const player = one([...new Set(pairs.flat())]), [a, b] = one(pairs.filter((pair) => pair.includes(player)))
  return random() < 0.5 ? [a, b] : [b, a]
}

/** How often the visitor agreed with the rating, and the pairs seen, the latest last. */
export type Results = { rounds: number; agreed: number; seen: string[] }
const KEY = "blind-test"
let kept: Results = { rounds: 0, agreed: 0, seen: [] } // for browsers that store nothing

/** Only in this browser. Without anything stored, or something that is not ours, it is what was kept since the page opened. */
export function readResults(): Results {
  try {
    const { rounds, agreed, seen } = JSON.parse(localStorage.getItem(KEY)!)
    const fine = Number.isInteger(rounds) && Number.isInteger(agreed) && agreed >= 0 && agreed <= rounds && Array.isArray(seen) && seen.every((s) => /^\d+-\d+$/.test(s))
    return fine ? { rounds, agreed, seen } : kept
  } catch {
    return kept
  }
}

export function addResult(pair: Pair, agreed: boolean): Results {
  const before = readResults() // another tab may have added some
  kept = { rounds: before.rounds + 1, agreed: before.agreed + Number(agreed), seen: [...before.seen, pairName(pair)].slice(-REMEMBERED) }
  try { localStorage.setItem(KEY, JSON.stringify(kept)) } catch { /* only until the page is closed */ }
  return kept
}

/** For the tests. */
export function forgetResults() {
  kept = { rounds: 0, agreed: 0, seen: [] }
  try { localStorage.removeItem(KEY) } catch { /* nothing is stored */ }
}
