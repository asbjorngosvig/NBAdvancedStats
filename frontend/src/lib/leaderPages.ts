import type { Kind } from "./api"
import catalog from "./leaderboards.json"
import { CATEGORIES, columnsOf, statName, type Column } from "./stats"

/** The address of the leaders in one stat. Without a season it is this season. */
export const leaderPath = (kind: Kind, metric: string, season?: string) => `/leaders/${kind}/${metric}${season ? `/${season}` : ""}`

/** A box score stat of the tables is per game on these pages, and the catalog may call it by either name. */
const isAbout = (stat: string, c: Column) => stat === statName(c, "game") || stat === c.stat

/** The page with the leaders in a stat of the tables, if it has one. */
export const leaderPageOf = (kind: Kind, column: Column) => catalog.find((e) => e.kind === kind && isAbout(e.stat, column))

/** All pages with leaders of players or teams, each with its category and column in the tables. */
export const leaderPages = (kind: Kind) => catalog.filter((e) => e.kind === kind).map((e) => {
  const category = CATEGORIES[kind].find((c) => columnsOf(c).some((column) => isAbout(e.stat, column)))
  return { ...e, category, column: category && columnsOf(category).find((column) => isAbout(e.stat, column)) }
})
