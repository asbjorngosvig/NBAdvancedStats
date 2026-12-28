import { useSearchParams } from "react-router"
import { useApi, type Kind } from "./api"
import { REAL_FG3, type Category, type Column } from "./stats"
import { RATINGS } from "./tiers"

export const LAST_10 = "last-10"
export type Status = { seasons: { season: string; season_type: string; complete: boolean; last_10: boolean }[] }

/** Adds a setting to an address, which may have others already. */
const add = (path: string, setting: string) => (setting ? `${path}${path.includes("?") ? "&" : "?"}${setting}` : path)

/** Lets a link inside the site keep the season that is chosen on this page. */
export function usePeriodLink() {
  const value = useSearchParams()[0].get("season")
  return (to: string) => add(to, value ? `season=${encodeURIComponent(value)}` : "")
}

/** The regular seasons with stats, the latest first. */
export function useSeasons(wanted = true) {
  const { data } = useApi<Status>(wanted ? "/status" : null)
  return data?.seasons.filter((s) => s.season_type === "Regular Season")
}

/** What the stats on this page are about, which is `season` in the address: this season when it is not there, the last
 *  ten games, or an earlier season. */
export function usePeriod() {
  const value = useSearchParams()[0].get("season") ?? ""
  const last10 = value === LAST_10, season = last10 ? "" : value
  const seasons = useSeasons(!!season), found = seasons?.find((s) => s.season === season)
  const earlier = !!season && seasons?.[0]?.season !== season
  /** Whether there is more than the calculated stats. Seasons that were only downloaded for those have no game logs either. */
  const complete = !value || !!found?.complete
  return {
    value, last10, complete, earlier,
    /** The address in the API for this choice. */
    path: (path: string) => add(path, last10 ? "last_10=true" : season && `season=${encodeURIComponent(season)}`),
    /** Whether a stat exists. The ratings of players need stats that only complete seasons have. */
    has: (kind: Kind, c: Column) => complete || (c.group === "calculated" && !(last10 && c.stat === REAL_FG3.stat) && (!RATINGS.includes(c.stat) || (kind === "teams" && !last10))),
    /** For the title of the page. */
    title: (text: string) => (last10 ? `${text}, last 10 games` : season ? `${text}, ${season}` : text),
    /** What to say when the API has nothing for this address. `otherwise` is for when the season itself does exist. */
    missing: (otherwise: string) => !season || !seasons || found ? otherwise
      : /^\d{4}-\d{2}$/.test(season) ? `There are no stats for ${season}. Choose another season.` : "There is no such season. Choose another one.",
  }
}
export type Period = ReturnType<typeof usePeriod>

/** The category with only the columns that exist. */
export function withColumns(category: Category, exists: (c: Column) => boolean): Category {
  return { ...category, sections: category.sections.map((s) => ({ ...s, columns: s.columns.filter(exists) })).filter((s) => s.columns.length) }
}
