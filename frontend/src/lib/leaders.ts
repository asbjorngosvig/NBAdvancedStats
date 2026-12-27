import type { Kind, Row } from "./api"
import { CATEGORIES, columnsOf, statName, type Category, type Column, type Mode } from "./stats"

const BOARDS: Record<Kind, [string, string, string][]> = { // category, stat, title
  players: [["overview", "RATING", "Overall rating"], ["overview", "PTS", "Points"], ["overview", "REB", "Rebounds"], ["overview", "AST", "Assists"],
    ["overview", "OFFENSE_RATING", "Offense rating"], ["overview", "DEFENSE_RATING", "Defense rating"],
    ["shooting", "TS_PCT", "True shooting"], ["shooting", "FG3M", "Threes made"], ["shooting", "FG3_PCT", "Three-point percentage"],
    ["overview", "STL", "Steals"], ["overview", "BLK", "Blocks"], ["shooting", "FT_PCT", "Free throw percentage"]],
  teams: [["overview", "RATING", "Overall rating"], ["overview", "NETRTG", "Net rating"], ["overview", "ORTG", "Offense"], ["overview", "DRTG", "Defense"],
    ["strength", "SOS", "Hardest schedule"], ["overview", "PACE", "Fastest pace"],
    ["shooting", "EFG_PCT", "Shooting"], ["shooting", "FG3M", "Threes made"], ["playmaking", "AST", "Assists"],
    ["rebounding", "OREB_PCT", "Offensive rebounding"], ["rebounding", "DREB_PCT", "Defensive rebounding"], ["factors", "TOV_PCT", "Taking care of the ball"]],
}
export type Board = { title: string; category: string; column: Column }
export function columnFor(kind: Kind, category: string, stat: string): Column {
  const column = CATEGORIES[kind].filter((c) => c.id === category).flatMap(columnsOf).find((c) => c.stat === stat)
  if (!column) throw new Error(`No column for ${stat} in ${category}`)
  return column
}
export const boardsFor = (kind: Kind): Board[] =>
  BOARDS[kind].map(([category, stat, title]) => ({ title, category, column: columnFor(kind, category, stat) }))

/** A board for every stat of a category. Games played is left out, because dozens of players share the lead. */
export const sectionsFor = (category: Category): { name: string; boards: Board[] }[] =>
  category.sections.map(({ name, columns }) => ({ name, boards: columns.filter((c) => c.stat !== "GP").map((column) => ({ title: column.label, category: category.id, column })) }))
    .filter((s) => s.boards.length)

/** The best in one stat. Only those with a percentile count, so a few lucky shots do not lead a percentage. Equals share a rank. */
export function leaders(rows: Row[], column: Column, mode: Mode, count: number): { row: Row; rank: number; value: number }[] {
  const stat = statName(column, mode), sign = column.low ? 1 : -1
  const sorted = rows.filter((r) => typeof r[stat] === "number" && r.percentiles?.[stat] != null)
    .map((row) => ({ row, value: row[stat] as number })).sort((a, b) => sign * (a.value - b.value))
  return sorted.slice(0, count).map((r) => ({ ...r, rank: sorted.findIndex((other) => other.value === r.value) + 1 }))
}
