import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, expect, it } from "vitest"
import { SmallTable } from "../components/SmallTable"
import { fake, open } from "./site"

const table = (name: string) => within(screen.getByRole("region", { name }))
const press = (name: string, column: string) => userEvent.click(table(name).getByRole("button", { name: column }))
const first = (name: string) => table(name).getAllByRole("rowheader").map((r) => r.textContent)
/** What a column shows from top to bottom, as numbers. */
const shown = (name: string, column: number) => table(name).getAllByRole("row").slice(1).map((r) => {
  const text = r.children[column].textContent!
  return /^[WL]$/.test(text) ? Number(text === "W") : /^[A-Z]/.test(text) ? Date.parse(`${text}, 2026`) : /^[–-]$/.test(text) ? null : parseFloat(text.replace("−", "-"))
})

// Numbers whose order is different in every column, and one row where all but the first few are missing.
const mix = (row: number, column: number) => row === 2 ? null : [[3, 1, 0, 2], [1, 2, 0, 3], [2, 3, 0, 1]][column % 3][row] * 7 + column
const rows = <T,>(make: (row: number, n: (column: number) => number | null) => T) => [0, 1, 2, 3].map((r) => make(r, (c) => mix(r, c)))
const NAMES = ["Ann", "Bo", "Cy", "Di"]

beforeEach(() => {
  const share = (x: number | null) => x == null ? null : x / 100
  fake.replies = {
    "/api/players": { season: "2026-27", rows: rows((r, n) => ({ id: 20 + r, name: NAMES[r], team_id: 1, team: "T1", position: "G", MIN_PG: 30 - r, GP: n(1), PTS_PG: n(2), REB_PG: n(3), AST_PG: n(4), TS_PCT: share(n(5)), USG_PCT: n(6), BPM: n(7)! - 15, VORP: n(8), percentiles: {} })) },
    "/api/teams/1/lineups": { rows: rows((r) => ({ GROUP_ID: `-${r}-`, PLAYERS: [{ id: r + 1, name: NAMES[r] }], MIN: 90 - r, OFF_RATING: 100 + (r * 3) % 4, DEF_RATING: 100 + (r * 3 + 2) % 4, NET_RATING: [2, -4, 1, -1][r] })) },
    "/api/teams/1/on-off": { rows: rows((r, n) => ({ team_id: 1, team: "T1", player_id: 20 + r, name: NAMES[r], on: { MIN: 500 + r, NET_RATING: 5 - 3 * r }, off: r === 2 ? null : { MIN: 90, NET_RATING: n(1) }, net_difference: n(2), rank: n(3), of: 300 })) },
    "/api/teams/1/play-types": { rows: rows((r, n) => ({ PLAY_TYPE: ["Cut", "Postup", "Misc", "Handoff"][r], TYPE_GROUPING: "offensive", TEAM_ID: 1, PERCENTILE: null, POSS: 9 - r, POSS_PCT: share(n(1)), PPP: share(n(2)), RANK: n(3), OF: 30, EFG_PCT: share(n(4)) })) },
    "/api/teams/1/stats/shot_zones": { stats: Object.fromEntries(["RESTRICTED_AREA", "MID_RANGE", "CORNER_3"].flatMap((zone, r) => [[`${zone}_FGM`, 5 + r], [`${zone}_FGA`, 40 - 9 * r], [`${zone}_FG_PCT`, 0.2 + 0.1 * ((r * 2) % 3)]]
      .map(([key, value]) => [key, { value, rank: 4 + (r * 2) % 3, of: 30, percentile: 50 }]))) },
    "/api/teams/1/games": { rows: rows((r, n) => ({ GAME_ID: `${r}`, GAME_DATE: `2026-12-${20 - r}`, START_UTC: null, MATCHUP: "T1 vs. T2", WL: "WLWL"[r], TEAM_SCORE: 100, OPP_SCORE: 98, PTS: n(1), REB: n(2), AST: n(3), STL: n(4), BLK: n(5), TOV: n(6), FGM: n(7), FGA: 60, FG3M: n(8), FG3A: 50, FTM: n(9), FTA: 70 - r, PLUS_MINUS: n(10)! - 20 })) },
  }
})

it.each([
  ["Roster", ["MIN", "GP", "PTS", "REB", "AST", "TS%", "USG%", "BPM", "VORP"], []],
  ["Lineups", ["MIN", "ORTG", "DRTG", "NET"], ["DRTG"]],
  ["On and off court", ["MIN", "On", "Off", "Diff", "Rank"], ["Rank"]],
  ["Play types", ["Share%", "Poss", "PPP", "Rank", "eFG%"], ["Rank"]],
  ["Shot zones", ["Share%", "FGM", "FGA", "FG%", "Rank"], ["Rank"]],
  ["Game log", ["Date", "W/L", "PTS", "REB", "AST", "STL", "BLK", "TOV", "FG", "3P", "FT", "+/−"], []],
] as [string, string[], string[]][])("sorts %s by every stat, by the numbers that are shown", async (name, stats, low) => {
  open("/teams/1")
  await screen.findByRole("region", { name })
  await waitFor(() => expect(table(name).getAllByRole("button").map((b) => b.textContent!.replace(/[▲▼]/, "")).toSorted()).toEqual(stats.toSorted()))
  const columns = table(name).getAllByRole("columnheader")
  for (const stat of stats) {
    const at = columns.findIndex((c) => c.textContent!.replace(/[▲▼]/, "") === stat)
    const active = columns[at].hasAttribute("aria-sort")
    for (const time of ["first", "second"]) {
      await press(name, stat)
      const up = columns[at].getAttribute("aria-sort") === "ascending", numbers = shown(name, at), known = numbers.filter((n) => n != null)
      // The best comes first, except in the column that the table was sorted by already. Pressing again turns it around.
      expect([stat, time, up]).toEqual([stat, time, (low.includes(stat) || active) === (time === "first")])
      expect(new Set(known).size, `${stat} has different numbers`).toBeGreaterThan(1)
      expect([stat, numbers]).toEqual([stat, [...known.toSorted((a, b) => (up ? a - b : b - a)), ...numbers.filter((n) => n == null)]])
    }
  }
})

it("keeps equal rows in their order and a total last, and cannot be sorted without numbers or with one row", async () => {
  const row = (key: string, value: number | null, last = false) => ({ key, last, cells: [key, value, "x"], values: [null, value, null] })
  const head: [string, string][] = [["Name", ""], ["PTS", "Points"], ["Text", ""]]
  const { rerender } = render(<SmallTable label="Test" head={head} rows={[row("a", 5), row("none", null), row("b", 9), row("c", 5), row("total", 19, true)]} />)
  expect(first("Test")).toEqual(["a", "none", "b", "c", "total"])
  expect(table("Test").getAllByRole("button").map((b) => b.title)).toEqual(["Points"])
  await press("Test", "PTS")
  expect(first("Test")).toEqual(["b", "a", "c", "none", "total"])
  await press("Test", "PTS")
  expect(first("Test")).toEqual(["a", "c", "b", "none", "total"])
  rerender(<SmallTable label="Test" head={head} rows={[row("a", 5)]} />)
  expect(table("Test").queryByRole("button", { name: "PTS" })).toBeNull() // only "PTS, Points", which explains it
})
