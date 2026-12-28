import type { Kind } from "./api"
import { format } from "./format"
import { CATEGORIES, statName, STOCKS, type Column } from "./stats"

const pick = (kind: Kind, category: string, stats: string[]): Column[] => {
  const all = CATEGORIES[kind].flatMap((c) => c.sections.flatMap((s) => s.columns.map((column) => ({ id: c.id, column }))))
  return stats.map((stat) => {
    const matches = all.filter((a) => a.column.stat === stat && a.column.group === "calculated")
    const found = matches.find((a) => a.id === category) ?? matches[0]
    if (!found) throw new Error(`No column for ${stat}`)
    return found.column
  })
}

/** The big numbers at the top of a page, and the percentile bars below them. All from the calculated group. */
export const HEADLINE: Record<Kind, Column[]> = {
  players: [...pick("players", "overview", ["PTS", "AST", "REB"]), STOCKS, ...pick("players", "overview", ["FG_PCT", "FG3_PCT", "FT_PCT", "TS_PCT", "BPM"])],
  teams: pick("teams", "overview", ["ORTG", "DRTG", "NETRTG", "SRS", "PACE", "PTS", "OPP_PTS"]),
}
/** Below the numbers of a career: how many points and so on, and how many shots were made. */
export function careerTotal(c: Column, stats: Record<string, number | null>): string {
  const made = ({ FG_PCT: "FGM", FG3_PCT: "FG3M", FT_PCT: "FTM" } as Record<string, string>)[c.stat]
  if (made) return `${format(stats[made], "whole")} made`
  return c.scaled ? `${format(stats[c.stat], "whole")} total` : ""
}
export const PROFILE: Record<Kind, { name: string; columns: Column[] }[]> = {
  players: [
    { name: "Scoring", columns: pick("players", "scoring", ["PTS", "FGA", "FTA", "USG_PCT", "TS_PCT", "EFG_PCT"]) },
    { name: "Shooting", columns: pick("players", "shooting", ["FG_PCT", "FG3M", "FG3A", "FG3_PCT", "REAL_3P_PCT", "FT_PCT"]) },
    { name: "Playmaking", columns: pick("players", "playmaking", ["AST", "AST_PCT", "TOV", "TOV_PCT"]) },
    { name: "Rebounding", columns: pick("players", "rebounding", ["REB", "REB_PCT", "OREB_PCT", "DREB_PCT"]) },
    { name: "Defense", columns: pick("players", "defense", ["STL", "BLK", "STL_PCT", "BLK_PCT", "DBPM", "DWS"]) },
    { name: "Ratings", columns: pick("players", "overview", ["RATING", "OFFENSE_RATING", "DEFENSE_RATING"]) },
    { name: "Impact", columns: pick("players", "impact", ["BPM", "OBPM", "VORP", "WS", "WS_PER48", "PER"]) },
  ],
  teams: [
    { name: "Overall", columns: pick("teams", "overview", ["RATING", "ORTG", "DRTG", "NETRTG", "SRS", "ADJ_NETRTG"]) },
    { name: "Offense", columns: pick("teams", "factors", ["EFG_PCT", "TOV_PCT", "OREB_PCT", "FTM_RATE", "TS_PCT"]) },
    { name: "Defense", columns: pick("teams", "factors", ["OPP_EFG_PCT", "OPP_TOV_PCT", "DREB_PCT", "OPP_FTM_RATE"]) },
    { name: "Box score", columns: pick("teams", "shooting", ["FG3M", "FG3_PCT", "AST", "REB", "STL", "BLK"]) },
  ],
}
/** For comparisons: how much someone has played says how much to trust the rest. */
export const PLAYED: Record<Kind, { name: string; columns: Column[] }[]> = {
  players: [{ name: "Playing time", columns: pick("players", "overview", ["GP", "MIN_PG"]) }],
  teams: [{ name: "Record", columns: pick("teams", "overview", ["W", "L"]).map((c) => ({ ...c, plain: true })) }],
}
export const perGame = (c: Column) => statName(c, "game")
