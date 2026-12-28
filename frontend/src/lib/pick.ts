import type { Row } from "./api"
import { HEADLINE } from "./profile"
import { RATING } from "./tiers"

/** What is shown about both players. The API sends these, see backend/nbastats/pairs.py. */
export const PICK_STATS = ["PTS", "REB", "AST", "TS_PCT", "STOCKS", "BPM"].map((stat) => HEADLINE.players.find((c) => c.stat === stat)!)
export const PICK_PATH = "/pairs"

/** The same pairs in the same order for everyone, so that the first ones quickly get answers from others. */
export type Pairs = { season: string; pairs: [number, number][]; players: Row[] }
export type Pair = [Row, Row]
export const pairName = ([a, b]: Pair) => [a.id, b.id].sort((x, y) => x - y).join("-")

/** Which of the two our rating prefers. */
export const preferred = ([a, b]: Pair): 0 | 1 => ((a[RATING] as number) > (b[RATING] as number) ? 0 : 1)

/** The first pair that was not seen before, if possible without the players of the last one, on random sides. When all are seen, the one from longest ago. */
export function nextPair({ pairs, players }: Pairs, seen: string[], random = Math.random): Pair | null {
  const by = new Map(players.map((p) => [p.id, p])), last = seen.at(-1)?.split("-") ?? []
  const all = pairs.map((ids) => ids.map((id) => by.get(id))).filter((pair): pair is Pair => pair.every(Boolean))
  const age = (pair: Pair) => seen.lastIndexOf(pairName(pair)), again = (pair: Pair) => pair.some((p) => last.includes(String(p.id)))
  const order = (pair: Pair) => [Number(age(pair) >= 0), Number(again(pair)), age(pair)]
  const [a, b] = all.map((pair) => ({ pair, at: order(pair) })).toSorted((x, y) => x.at[0] - y.at[0] || x.at[1] - y.at[1] || x.at[2] - y.at[2])[0]?.pair ?? []
  return !a || !b ? null : random() < 0.5 ? [a, b] : [b, a]
}

/** How many have picked each player, by id. */
export type Answers = Record<string, number>
export type Split = { answers: Answers; counted: boolean }

/** Saves an answer and gets those of everyone. Without a choice it only gets them. The game goes on without them if it fails. */
export async function sendAnswer(pair: Pair, choice?: Row): Promise<Split | null> {
  try {
    const answer = await fetch("/api/pairs/answers", { method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true, // also when the visitor leaves
      signal: AbortSignal.timeout(10_000), body: JSON.stringify({ pair: pair.map((p) => p.id), choice: choice?.id ?? null }) })
    return answer.ok ? await answer.json() : null
  } catch { return null }
}

/** How often the visitor agreed with the rating, and the pairs seen, the latest last. */
export type Results = { rounds: number; agreed: number; seen: string[] }
const KEY = "pick-a-player", OLD_KEY = "blind-test" // its name until December 2026
const REMEMBERED = 1000 // the pairs of ten weeks for someone who plays all of them
let kept: Results = { rounds: 0, agreed: 0, seen: [] } // for browsers that store nothing

/** Only in this browser. Without anything stored, or something that is not ours, it is what was kept since the page opened. */
export function readResults(): Results {
  try {
    const { rounds, agreed, seen } = JSON.parse((localStorage.getItem(KEY) ?? localStorage.getItem(OLD_KEY))!)
    const fine = Number.isInteger(rounds) && Number.isInteger(agreed) && agreed >= 0 && agreed <= rounds && Array.isArray(seen) && seen.every((s) => /^\d+-\d+$/.test(s))
    return fine ? { rounds, agreed, seen } : kept
  } catch {
    return kept
  }
}

export function addResult(pair: Pair, agreed: boolean): Results {
  const before = readResults() // another tab may have added some
  kept = { rounds: before.rounds + 1, agreed: before.agreed + Number(agreed), seen: [...before.seen, pairName(pair)].slice(-REMEMBERED) }
  try {
    localStorage.setItem(KEY, JSON.stringify(kept))
    localStorage.removeItem(OLD_KEY)
  } catch { /* only until the page is closed */ }
  return kept
}

/** For the tests. */
export function forgetResults() {
  kept = { rounds: 0, agreed: 0, seen: [] }
  try { [KEY, OLD_KEY].forEach((key) => localStorage.removeItem(key)) } catch { /* nothing is stored */ }
}
