import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"
import { seasonHighs } from "../components/SeasonHighs"
import type { GameRow } from "../components/Sections"
import { CATEGORIES, columnsOf, groupsNeeded } from "../lib/stats"
import { address, back, fake, open, stat } from "./site"

const NONE = { PTS: 0, REB: 0, AST: 0, STL: 0, BLK: 0, FG3M: 0 }
const row = (day: string, stats: Record<string, number | null>, changes: Partial<GameRow> = {}): GameRow =>
  ({ GAME_ID: day, GAME_DATE: day, START_UTC: null, MATCHUP: "T1 vs. T2", WL: "W", TEAM_SCORE: 100, OPP_SCORE: 90, MIN: 30, ...NONE, ...stats, ...changes }) as GameRow
const highs = (rows: GameRow[]) => seasonHighs(rows).map((h) => `${h.label} ${Number(h.value.toFixed(4))} ${h.game.GAME_ID}`)

it("finds the best game of the season in each stat", () => {
  expect(highs([
    row("2026-11-03", { PTS: 20, REB: 11, AST: 3, STL: 1, BLK: 0, FGA: 20, FTA: 0 }),
    row("2026-11-02", { PTS: 9, REB: 12, AST: 2, STL: 0, BLK: 4, FGA: 5, FTA: 0 }),
    row("2026-11-01", { PTS: 30, REB: 10, AST: 7, STL: 0, BLK: 1, FGA: 16, FTA: 10 }),
  ])).toEqual(["PTS 30 2026-11-01", "REB 12 2026-11-02", "AST 7 2026-11-01", "STL 1 2026-11-03", "BLK 4 2026-11-02", "TS% 0.7353 2026-11-01"]) // 30 / (2 * (16 + 4.4)), and 90% is from too few shots
})

it("needs ten shots for the best true shooting, where a free throw is a part of one", () => {
  const shooting = (...games: [PTS: number, FGA: number | null, FTA: number][]) => highs(games.map(([PTS, FGA, FTA], i) => row(`2026-11-0${i + 1}`, { PTS, FGA, FTA }))).filter((h) => h.startsWith("TS%"))
  expect(shooting([16, 10, 0], [30, 9, 2])).toEqual(["TS% 0.8 2026-11-01"]) // 9.88
  expect(shooting([16, 10, 0], [30, 9, 3])).toEqual(["TS% 1.4535 2026-11-02"]) // 10.32
  expect(shooting([16, null, 0], [2, 1, 0])).toEqual([])
})

it("takes the latest of equal games in any order, and leaves out a stat without any", () => {
  const rows = [row("2026-11-01", { PTS: 25 }), row("2026-11-09", { PTS: 25 }), row("2026-11-05", { PTS: 25 })]
  expect(highs(rows)).toEqual(["PTS 25 2026-11-09"])
  expect(highs(rows.toReversed())).toEqual(["PTS 25 2026-11-09"])
  expect(highs(rows.map((r) => ({ ...r, PTS: 0 })))).toEqual([])
})

it("does not count missing numbers or a game that is still being played", () => {
  expect(highs([row("2026-11-03", { PTS: 50 }, { WL: null }), row("2026-11-02", { PTS: null, REB: 3 }), row("2026-11-01", { PTS: 8, REB: null })]))
    .toEqual(["PTS 8 2026-11-01", "REB 3 2026-11-02"])
})

it("has no highs for a player with one game or none", () => {
  expect(highs([])).toEqual([])
  expect(highs([row("2026-11-01", { PTS: 20 })])).toEqual([])
  expect(highs([row("2026-11-02", { PTS: 20 }, { WL: null }), row("2026-11-01", { PTS: 20 })])).toEqual([])
})

const list = async () => within((await screen.findByRole("heading", { name: "Season highs" })).closest("section")!).getAllByRole("listitem")

it("shows each high with the opponent and the visitor's own day, also from before a trade, and leads to the game", async () => {
  const start = "2026-11-20T00:30:00Z" // the evening before in America
  fake.replies["/api/players/11/games"] = { rows: [row("2026-12-01", { PTS: 15, FGA: 10, FTA: 0 }, { START_UTC: "2026-12-01T17:00:00Z" }),
    row("2026-11-19", { PTS: 41 }, { GAME_ID: "old", START_UTC: start, MATCHUP: "T3 @ T4" })] }
  open("/players/11")
  const day = new Date(start).toLocaleDateString("en-US", { month: "short", day: "numeric" })
  const items = await list()
  expect(items.map((i) => i.textContent)).toEqual([`PTS41@T4${day}`, "TS%75.0vsT2Dec 1"])
  const link = within(items[0]).getByRole("link", { name: `41 points, @ T4, ${day}` })
  expect(link.getAttribute("href")).toBe("/games/old")
  fake.game = { ...fake.game!, id: "old" }
  await userEvent.click(link)
  expect(address).toBe("/games/old")
})

it("has season highs only where the page is about the whole season", async () => {
  fake.replies["/api/players/11/games"] = { rows: [row("2026-12-02", { PTS: 12 }), row("2026-12-01", { PTS: 9 })] }
  open("/players/11?season=last-10")
  await screen.findByRole("region", { name: "Game log" })
  expect(screen.queryByRole("heading", { name: "Season highs" })).toBeNull()
})

const bar = () => within(screen.getByRole("navigation", { name: "On this page" })).getAllByRole("button").map((b) => b.textContent)
const PLAYER = "/api/players/14", OLD = { id: 14, name: "Old Timer", team: "T1", team_id: 1, position: "F", season: "2026-27", teams_this_season: ["T1"], qualified: true, draft: { year: null, round: null, pick: null } }
const STATS = { GP: { value: 2, rank: 1, of: 30, percentile: 50 } }

it("has a bar with the parts of the page, and leaves out those that are not there", async () => {
  const zones = { stats: { MID_RANGE_FGA: { value: 3 } } }
  Object.assign(fake.replies, { [PLAYER]: { ...OLD, stats: STATS, seasons: ["2026-27", "2025-26"] }, [`${PLAYER}/stats/shot_zones`]: zones,
    [`${PLAYER}/games`]: { rows: [row("2026-12-01", { PTS: 9 })] } })
  open("/players/14")
  await screen.findByRole("region", { name: "Game log" })
  expect(bar()).toEqual(["Stats", "Games", "Shots", "Seasons", "Game log"])
  for (const name of ["stats", "games", "shots", "seasons", "game-log"]) expect(document.getElementById(name)).toBeTruthy()
})

it("has no buttons for the seasons of a rookie, or for shots when there were none", async () => {
  Object.assign(fake.replies, { [PLAYER]: { ...OLD, stats: STATS, seasons: ["2026-27"] }, [`${PLAYER}/stats/shot_zones`]: { stats: { MID_RANGE_FGA: { value: 0 } } },
    [`${PLAYER}/games`]: { rows: [row("2026-12-01", { PTS: 9 })] } })
  open("/players/14")
  await screen.findByRole("region", { name: "Game log" })
  await waitFor(() => expect(bar()).toEqual(["Stats", "Games", "Game log"]))
})

it("keeps the button for games when they could not be loaded, but not the one for the log", async () => {
  fake.broken = /players\/11\/games/
  open("/players/11")
  await screen.findByRole("heading", { name: "Games" })
  expect(bar()).toEqual(["Stats", "Games", "Shots"])
})

it("has no bar when there is only one part to go to", async () => {
  open("/players/14") // has not played this season
  await screen.findByText(/No 2026-27 stats for Old Timer/)
  expect(screen.queryByRole("navigation", { name: "On this page" })).toBeNull()
  await userEvent.click(screen.getByRole("link", { name: "See 2025-26" }))
  await screen.findByRole("region", { name: "2025-26" })
  expect(screen.queryByRole("navigation", { name: "On this page" })).toBeNull() // one season, with only its stats
})

it("has the details and the button to compare once, after the numbers on a phone", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("639px"), addEventListener() {}, removeEventListener() {} }))
  open("/players/11")
  const details = await screen.findByRole("region", { name: "Details" }), numbers = screen.getByRole("region", { name: "2026-27" })
  expect(numbers.compareDocumentPosition(details)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(details.textContent).toContain("Denmark")
  expect(screen.getAllByText("Denmark")).toHaveLength(1)
  expect(within(details).getByRole("link", { name: "Compare" }).getAttribute("href")).toBe("/compare/players?ids=11")
  expect(within(screen.getByRole("main")).getAllByRole("link", { name: "Compare" })).toHaveLength(1)
})

const stats = async () => within((await screen.findByRole("heading", { name: "Stats" })).closest("section")!)
const shown = async () => (await stats()).getAllByRole("listitem").map((li) => li.children[0].textContent)
const line = async (name: string) => { const li = (await stats()).getAllByRole("listitem").find((e) => e.children[0].textContent === name)!; return [...li.children].slice(2).map((e) => e.textContent) }
const width = async (name: string) => (await stats()).getAllByRole("listitem").find((e) => e.children[0].textContent === name)!.querySelector<HTMLElement>(".grow-bar")?.style
const DEFENSE = { group: "track_defense", stats: { DEF_RIM_FGA: { ...stat(6.5, 88), rank: 12 }, DEF_RIM_FG_PCT: stat(0.612, 35) } }
const HUSTLE = { group: "hustle", stats: { DEFLECTIONS: stat(2.2, 55), CHARGES_DRAWN: stat(0.25, 80), BLK_PG: stat(9, 1) } }

it("has every stat of the players table, in the same categories", async () => {
  open("/players/11")
  for (const category of CATEGORIES.players) {
    await userEvent.click(await (await stats()).findByRole("tab", { name: category.name }))
    expect(await shown(), category.name).toEqual(columnsOf(category).map((c) => c.label))
    expect((await stats()).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(category.sections.map((s) => s.name))
    for (const group of Object.keys(groupsNeeded(columnsOf(category), "game")).filter((g) => g !== "calculated")) expect(fake.asked).toContain(`/api/players/11/stats/${group}`)
  }
})

it("has the category in the address, which the back button knows, and loads only what it needs", async () => {
  Object.assign(fake.replies, { "/api/players/11/stats/track_defense": DEFENSE, "/api/players/11/stats/hustle": HUSTLE })
  open("/players/11")
  expect((await (await stats()).findByRole("tab", { selected: true })).textContent).toBe("Overview")
  expect(fake.asked.filter((u) => /stats\/(?!shot_zones)/.test(u))).toEqual([])
  await userEvent.click((await stats()).getByRole("tab", { name: "Defense" }))
  expect(address).toBe("/players/11?view=defense")
  await waitFor(async () => expect(await line("Rim FGA")).toEqual(["6.5", "Rank 12th", "88 percentile"]))
  expect([(await width("Rim FGA"))!.width, (await width("Rim FGA"))!.background]).toEqual(["88%", "var(--tier-a)"])
  expect((await width("Charges"))!.background).toBe("var(--bar)") // neither good nor bad
  expect(await line("Contests")).toEqual(["–", "–", "–"]) // not in the answer
  expect(await line("BLK")).toEqual(["1.0", "–", "–"]) // from the page, not from the group with the same name
  back()
  await waitFor(async () => expect((await stats()).getByRole("tab", { selected: true }).textContent).toBe("Overview"))
})

it("opens the first category for an unknown one", async () => {
  open("/players/11?view=nonsense")
  expect((await (await stats()).findByRole("tab", { selected: true })).textContent).toBe("Overview")
})

it("keeps the category with another season, also from the table of seasons, and leaves out stats that are not there", async () => {
  fake.replies["/api/players/11/seasons"] = { season: "2026-27", rows: ["2026-27", "2025-26"].map((season) => ({ season, teams: ["T1"], stats: { GP: 10 } })) }
  open("/players/11?view=defense")
  const season = within(await screen.findByRole("group", { name: "Season" }))
  await userEvent.click(await season.findByRole("button", { name: "Last 10 games" }))
  expect(address).toBe("/players/11?view=defense&season=last-10")
  await screen.findByRole("region", { name: "Last 10 games" })
  expect(await shown()).toEqual(["STL", "BLK", "PF", "STL%", "BLK%", "DBPM", "DWS"])
  await userEvent.selectOptions((await stats()).getByRole("combobox", { name: "Earlier seasons" }), "2025-26")
  expect(address).toBe("/players/11?view=defense&season=2025-26")
  await screen.findByRole("region", { name: "2025-26" })
  expect((await stats()).getByRole<HTMLSelectElement>("combobox", { name: "Earlier seasons" }).value).toBe("2025-26")
  expect((await stats()).queryAllByRole("button", { pressed: true })).toEqual([])
  await userEvent.click(await screen.findByRole("link", { name: "2026-27" }))
  expect(address).toBe("/players/11?view=defense")
  await screen.findByRole("region", { name: "2026-27" })
  expect((await stats()).getByRole("button", { pressed: true }).textContent).toBe("This season")
})

it("stays on the page while another season loads, so that the choice keeps its place and the keyboard", async () => {
  open("/players/11")
  const button = await (await stats()).findByRole("button", { name: "Last 10 games" })
  button.focus()
  await userEvent.keyboard("{Enter}")
  expect(screen.queryByText("Loading…")).toBeNull()
  await screen.findByRole("region", { name: "Last 10 games" })
  expect(document.activeElement).toBe(button)
})

it("gives the keyboard the choice again when it moves, from a season without stats to one with some", async () => {
  open("/players/14")
  await screen.findByText(/No 2026-27 stats for Old Timer/)
  await userEvent.selectOptions(await screen.findByRole("combobox", { name: "Earlier seasons" }), "2025-26")
  await screen.findByRole("region", { name: "2025-26" })
  await waitFor(() => expect((document.activeElement as HTMLSelectElement).value).toBe("2025-26"))
  expect((await stats()).getByRole("combobox")).toBe(document.activeElement)
})

it("says when some stats could not be loaded, and tries again", async () => {
  fake.broken = /stats\/hustle/
  Object.assign(fake.replies, { "/api/players/11/stats/track_defense": DEFENSE, "/api/players/11/stats/hustle": HUSTLE })
  open("/players/11?view=defense")
  expect((await (await stats()).findByRole("alert")).textContent).toContain("Some stats could not be loaded.")
  expect(await line("BLK")).toEqual(["1.0", "–", "–"])
  fake.broken = /^$/
  await userEvent.click((await stats()).getByRole("button", { name: "Try again" }))
  await waitFor(async () => expect(await line("Deflections")).toEqual(["2.2", "Rank 1st", "55 percentile"]))
  expect((await stats()).queryByRole("alert")).toBeNull()
})

it("shows the numbers of a player with too few minutes without bars, and says why", async () => {
  open("/players/13")
  expect(await (await stats()).findByText("Too few minutes to be ranked")).toBeTruthy()
  expect(await line("PTS")).toEqual(["33.3", "–", "–"])
  expect(await width("PTS")).toBeUndefined()
})

it.each([
  ["/players/11?season=last-10", "Last 10 games", {}, "10 games, 33.0 min per game"],
  ["/players/14", "2026-27", { GP: stat(1, null), MIN_PG: stat(3.84, null) }, "1 game, 3.8 min per game"],
])("has the games and minutes on top of the numbers of the season and not in the card: %s", async (path, name, stats, text) => {
  if (path === "/players/14") fake.replies[PLAYER] = { ...OLD, stats }
  open(path)
  const box = await screen.findByRole("region", { name })
  expect(within(box).getByRole("heading").nextSibling!.textContent).toBe(text)
  expect(screen.getAllByText(/min per game/)).toHaveLength(1)
})

it("does not ask for the shots of a season before it is known that the player played in it", async () => {
  const seasons = ["2026-27", "2025-26"].map((season) => ({ season, season_type: "Regular Season", complete: true, last_10: false }))
  fake.replies["/api/status"] = { seasons }
  open("/players/14?season=2025-26")
  await waitFor(() => expect(fake.asked).toContain(`${PLAYER}/stats/shot_zones?season=2025-26`))
  await userEvent.click(await screen.findByRole("button", { name: "This season" }))
  await screen.findByText(/No 2026-27 stats for Old Timer/)
  expect(fake.asked).toContain(PLAYER)
  expect(fake.asked.filter((u) => u.startsWith(`${PLAYER}/`) && !u.includes("season=") && !/\/(games|seasons)$/.test(u))).toEqual([])
})
