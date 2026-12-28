import { useEffect, useState } from "react"

export type Kind = "players" | "teams"
/** `would_be` is the percentile of a player with too few minutes to be ranked. Only the comparison shows it. */
export type Stat = { value: number | null; rank: number | null; of: number; percentile: number | null; would_be?: number }
export type Stats = Record<string, Stat>
export type Row = {
  id: number; name: string; team_id: number; team: string; position?: string | null
  percentiles?: Record<string, number | null>
} & Record<string, unknown>
export type Table = { season: string; season_type: string; total: number; rows: Row[] }
export type Side = {
  id: number | null; team: string | null; name: string | null; score: number | null
  wins: number | null; losses: number | null
  /** Empty until the game is finished and its stats are in. */
  top_scorers?: { id: number; name: string; points: number }[]
}
export type Game = {
  id: string; type: string; date: string; start: string | null
  status: "scheduled" | "live" | "final" | "postponed"; status_text: string
  /** When the score of a game being played is from. */
  score_at?: string
  label: string | null; sub_label: string | null; series: string | null; if_necessary: boolean
  arena: string | null; city: string | null; neutral: boolean; national_tv: string | null; home: Side; away: Side
  /** How worth watching it is expected to be, and what that is made of. Only the next seven days. */
  watch?: { score: number; strength: number; even: number; stars: number } | null
}
/** A team in one game, with `record` its games at home or away until then. */
export type GameSide = Side & {
  record: { wins: number; losses: number }; periods: number[]; stats: Record<string, number | null> | null
  players: { id: number; name: string; stats: Record<string, number | null> }[]
}
export type GameDetails = Omit<Game, "home" | "away"> & { season: string; home: GameSide; away: GameSide; meetings: (Game & { season: string })[]; home_chance?: number | null }
export type Schedule = { season: string; updated_at: string; total: number; rows: Game[] }
/** Regular seasons until this one, with plain numbers instead of ranks. */
export type Career = { seasons: number; games: number; stats: Record<string, number | null> }
/** One season of a player, with the same stats as a career. */
export type SeasonRow = { season: string; teams: string[]; stats: Career["stats"] }
/** Players at the same point of their careers. Without `complete` the first row is not the start of the career. */
export type Careers = {
  season: string; unfinished: string | null
  players: { id: number; name: string; began: string | null; complete: boolean; rows: SeasonRow[] }[]
}
/** An honor with the seasons it was won in, the latest first. */
export type Trophy = { name: string; seasons: string[] }
export type Player = {
  id: number; name: string; team_id: number | null; team: string | null; teams_this_season: string[]
  position: string | null; age: number | null; number: string | null; height: string | null; weight: string | null
  college: string | null; country: string | null; qualified: boolean; season: string; stats: Stats
  draft: { year: number | null; round: number | null; pick: number | null }
  last_10?: boolean; seasons?: string[] // those with stats of this player, the latest first
  trophies?: Trophy[] // from the whole career, the most important first
  career?: Career | null // missing when earlier seasons are not in the database
}
export type Standing = {
  conference: string; division: string; conference_rank: number; record: string; home: string; road: string
  last_10: string; streak: string; games_back: number | null
}
export type Team = { id: number; name: string; team: string; season: string; standing: Standing | null; stats: Stats }
/** From the NBA's own report, which has the players whose status is not certain or who are out. */
export type Injured = { id: number | null; name: string; position: string | null; status: string; injury: string | null }
export type StandingRow = Standing & { id: number; name: string; team: string; wins: number; losses: number }

export class ApiError extends Error {
  constructor(public status: number) {
    super(status === 404 ? "Not found" : "The stats could not be loaded")
  }
}

const KEEP_MS = 5 * 60_000
const answers = new Map<string, { at: number; promise: Promise<unknown> }>()

export function load<T>(path: string): Promise<T> {
  const known = answers.get(path)
  if (known && Date.now() - known.at < KEEP_MS) return known.promise as Promise<T>
  const promise = fetch(`/api${path}`).then((r) => {
    if (!r.ok) throw new ApiError(r.status)
    return r.json()
  })
  answers.set(path, { at: Date.now(), promise })
  promise.catch(() => answers.delete(path)) // so that trying again really asks again
  return promise as Promise<T>
}

export function clearAnswers() {
  answers.clear()
}

export type Loaded<T> = { data?: T; error?: Error; retry: () => void }

/** Loads one or more addresses together. The previous data stays while new data is loading. */
export function useApiAll<T>(paths: string[], skipMissing = false): Loaded<T[]> & { loading: boolean } {
  const key = paths.join("\n")
  const [state, setState] = useState<{ key?: string; data?: T[]; error?: Error }>({})
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    Promise.all(key.split("\n").filter(Boolean).map((p) => load<T>(p).catch((error) => {
      if (skipMissing && error instanceof ApiError && [404, 422].includes(error.status)) return null as T
      throw error
    }))).then(
      (data) => current && setState({ key, data }),
      (error) => current && setState({ key, error }),
    )
    return () => { current = false }
  }, [key, attempt, skipMissing])
  return { data: state.data, error: state.error, loading: state.key !== key, retry: () => setAttempt((n) => n + 1) }
}

/** Loads many of the same kind, where one that does not exist gives null instead of an error for all of them. */
export function useApiEach<T>(paths: string[]) {
  return useApiAll<T | null>(paths, true)
}

/** Loads one address, and forgets the old answer at once when the address changes. */
export function useApi<T>(path: string | null): Loaded<T> {
  const { data, error, loading, retry } = useApiAll<T>(path ? [path] : [])
  return loading || !path ? { retry } : { data: data?.[0], error, retry }
}
