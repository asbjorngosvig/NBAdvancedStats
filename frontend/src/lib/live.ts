import { useEffect, useMemo, useState, useSyncExternalStore } from "react"
import type { Game } from "./api"

/** The score of a game being played. It can be ten minutes old, so it has its time. */
export type LiveGame = { id: string; status: Game["status"]; status_text: string; updated_at: string; home: LiveSide; away: LiveSide }
type LiveSide = { score: number; periods: number[] }

const EVERY = 60_000
/** By then every game is over. A score from the middle of a game that is older says nothing any more, but a final one does. */
const LONGEST = 16 * 3_600_000
const listeners = new Set<() => void>()
let known: Map<string, LiveGame> = new Map(), text = "", askedAt = -Infinity, timer: ReturnType<typeof setInterval> | undefined

/** Asks once a minute, for the whole page together and only while somebody can see it. */
async function ask() {
  if (document.hidden || Date.now() - askedAt < EVERY - 1000) return
  askedAt = Date.now()
  try {
    const answer = await fetch("/api/live"), found = answer.ok ? await answer.text() : text
    if (found === text) return
    // The API stops sending a result once the schedule has it, but this page can still have the schedule from before.
    known = new Map([...[...known.values()].filter((g) => g.status === "final"), ...(JSON.parse(found) as { games: LiveGame[] }).games].map((g) => [g.id, g]))
    text = found
    listeners.forEach((changed) => changed())
  } catch { /* the last scores stay, with their time */ }
}
function listen(changed: () => void) {
  listeners.add(changed)
  if (listeners.size === 1) {
    timer = setInterval(() => void ask(), EVERY)
    document.addEventListener("visibilitychange", ask)
  }
  void ask()
  return () => {
    listeners.delete(changed)
    if (listeners.size) return
    clearInterval(timer)
    document.removeEventListener("visibilitychange", ask)
  }
}
const nothing = () => () => {}

export function forgetLive() {
  known = new Map(); text = ""; askedAt = -Infinity
}

/** Whether a game has started and has no result in the schedule. */
const begun = (g: Game) => (g.status === "scheduled" || g.status === "live") && !!g.start && Date.parse(g.start) <= Date.now()

/** Shows the page again when the next of these games starts. */
function useStarts(games: Game[]) {
  const [, show] = useState(0)
  const next = Math.min(...games.filter((g) => g.status === "scheduled" && g.start).map((g) => Date.parse(g.start!)).filter((t) => t > Date.now()))
  useEffect(() => {
    if (next === Infinity) return
    let wait: ReturnType<typeof setTimeout>
    const look = () => {
      const left = next - Date.now()
      if (left <= 0) show(next)
      else wait = setTimeout(look, Math.min(left + 500, 3_600_000)) // a timer can't be weeks long, and stops while a computer sleeps
    }
    look()
    return () => clearTimeout(wait)
  }, [next])
}

/** The games with the latest scores of those that are being played. */
export function useLive<T extends Game>(games: T[] | undefined): T[] | undefined {
  useStarts(games ?? []) // so that a game changes by itself when it begins
  const wanted = !!games?.some(begun)
  const scores = useSyncExternalStore(wanted ? listen : nothing, () => known)
  return useMemo(() => (wanted ? games?.map((g) => withScore(g, scores.get(g.id))) : games), [games, scores, wanted])
}

function withScore<T extends Game>(g: T, now: LiveGame | undefined): T {
  if (!now || !begun(g) || (now.status !== "final" && Date.now() - Date.parse(g.start!) > LONGEST)) return g
  const side = (name: "home" | "away") => ({ ...g[name], score: now[name].score, ...("periods" in g[name] && { periods: now[name].periods }) })
  return { ...g, status: now.status, status_text: now.status_text, score_at: now.updated_at, home: side("home"), away: side("away") }
}
