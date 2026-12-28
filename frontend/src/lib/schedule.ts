import { useMemo } from "react"
import { useApi, type Game, type Schedule } from "./api"
import { addDays, localDay } from "./dates"
import { useLive } from "./live"

/** The games from `start` to `end`, both included, where the days are the visitor's own.
 *
 *  The API has American days, which can start and end a day apart from the visitor's. So this asks for a day more
 *  at both ends, gives every game the visitor's day as its `date`, and drops the games that are outside. Games being played have their latest score.
 *  Nothing is loaded unless it is `wanted`. */
export function useSchedule(start: string, end: string, options = "limit=2000", wanted = true) {
  const { data, ...rest } = useApi<Schedule>(wanted ? `/schedule?start=${addDays(start, -1)}&end=${addDays(end, 1)}&${options}` : null)
  const games = useMemo(() => data?.rows && ownDays(data.rows).filter((g) => g.date >= start && g.date <= end), [data, start, end])
  return { ...rest, games: useLive(games) }
}

/** Games with the visitor's day as their date, earliest day first. */
export const ownDays = (games: Game[], timeZone?: string): Game[] =>
  games.map((g) => ({ ...g, date: localDay(g.start, g.date, timeZone) })).sort((a, b) => a.date.localeCompare(b.date))
