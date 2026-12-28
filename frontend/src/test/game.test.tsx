import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"
import type { GameDetails, GameSide } from "../lib/api"
import { addDays } from "../lib/dates"
import { address, fake, gamesBar, open, PLAYED, today } from "./site"

const page = `/games/${PLAYED.id}`
const texts = (row: HTMLElement) => [...row.children].map((c) => c.textContent)
const rows = async (name: string) => within(await screen.findByRole("table", { name })).getAllByRole("row").map(texts)
const without = (side: GameSide): GameSide => ({ ...side, stats: null, players: [], periods: [] })
const unplayed = (changes: Partial<GameDetails> = {}): GameDetails =>
  ({ ...PLAYED, status: "scheduled", start: null, home: { ...without(PLAYED.home), score: null }, away: { ...without(PLAYED.away), score: null }, ...changes })

it("shows the score, the records and the points of every period, with the visiting team first", async () => {
  open(page)
  const card = (await screen.findByRole("heading", { level: 1, name: "Team 2 at Team 1" })).closest("header")!
  for (const part of ["Final/OT", "9-6, 4-2 away", "9-6, 4-1 home", "101 (won)", "Arena, City"]) expect(card.textContent).toContain(part)
  expect(await rows("Points per quarter")).toEqual([["", "1", "2", "3", "4", "OT", "T"], ["T2", "20", "20", "25", "25", "9", "99"], ["T1", "30", "20", "20", "20", "11", "101"]])
  expect(document.title).toMatch(/^Team 2 at Team 1/)
})

it("shows the players of each team, with the team in the last row", async () => {
  open(page)
  const box = within(await screen.findByRole("region", { name: "Box score of Team 1" })).getAllByRole("row").map(texts)
  expect(box[0].slice(0, 3)).toEqual(["Player", "MIN▼", "PTS"])
  expect(box.slice(1)).toEqual([["Ann Čapek", "30", "31", "9", "4", "1", "0", "3", "10-20", "3-8", "0-0", "2", "7", "2", "55.0", "25.5", "+6"],
    ["Team", "", "101", "9", "4", "1", "0", "9", "10-20", "3-8", "0-0", "2", "7", "2", "55.0", "–", "+2"]])
  expect(screen.getByRole("link", { name: "Bo Berg" }).getAttribute("href")).toBe("/players/12")
})

it("sorts the players of one team by the stat that is pressed, with the team still last", async () => {
  const player = (id: number, name: string, REB: number, TS_PCT: number | null, FG3M: number) => ({ id, name, stats: { ...PLAYED.home.players[0].stats, REB, TS_PCT, FG3M, FG3A: 9 - FG3M } })
  fake.game = { ...PLAYED, home: { ...PLAYED.home, players: [player(1, "Ann", 5, null, 0), player(2, "Bo", 11, 0.4, 4), player(3, "Cy", 5, 0.7, 2)] } }
  open(page)
  const box = within(await screen.findByRole("region", { name: "Box score of Team 1" }))
  const names = () => box.getAllByRole("rowheader").map((r) => r.textContent)
  const press = (name: string) => userEvent.click(box.getByRole("button", { name }))
  const direction = (name: string) => box.getByRole("columnheader", { name }).getAttribute("aria-sort")
  expect([names(), direction("MIN")]).toEqual([["Ann", "Bo", "Cy", "Team"], "descending"])
  await press("REB")
  expect([names(), direction("REB"), direction("MIN")]).toEqual([["Bo", "Ann", "Cy", "Team"], "descending", null])
  await press("REB")
  expect([names(), direction("REB")]).toEqual([["Ann", "Cy", "Bo", "Team"], "ascending"])
  await press("TS%")
  expect(names()).toEqual(["Cy", "Bo", "Ann", "Team"])
  await press("TS%")
  expect(names()).toEqual(["Bo", "Cy", "Ann", "Team"]) // without a percentage still last
  await press("3P")
  expect(names()).toEqual(["Bo", "Cy", "Ann", "Team"]) // by those made, not by those taken
  expect(within(screen.getByRole("region", { name: "Box score of Team 2" })).getByRole("columnheader", { name: "MIN" }).getAttribute("aria-sort")).toBe("descending")
})

it("puts the leaders of both teams beside each other, with those who have as many", async () => {
  const player = (id: number, name: string, stats: Record<string, number>) => ({ id, name, stats: { ...PLAYED.home.players[0].stats, ...stats } })
  fake.game = { ...PLAYED,
    away: { ...PLAYED.away, players: [player(203999, "Ann Ek", { PTS: 20, REB: 3, AST: 7, STOCKS: 0 }), player(2, "Bo van Berg", { PTS: 28, FGM: 12, FGA: 21, FTM: 3, FTA: 6, REB: 9, OREB: 2, DREB: 7, AST: 1, STOCKS: 0 })] },
    home: { ...PLAYED.home, players: [player(3, "Cy", { MIN: 38, PTS: 27, REB: 9, AST: 6, TOV: 2, STOCKS: 3, STL: 1, BLK: 2 }), player(4, "Di Roy", { PTS: 27, REB: 1, AST: 2, STOCKS: 1 })] } }
  open(page)
  const card = within(await screen.findByRole("list", { name: "Game leaders" }))
  expect(card.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Points", "Assists", "Rebounds", "Stocks"])
  const sides = (name: string) => texts(within(card.getByRole("listitem", { name })).getByRole("heading").parentElement!.nextElementSibling as HTMLElement)
  expect(sides("Points")).toEqual(["BV28B. van Berg12-21 FG, 3-6 FT", "C27Cy+110-20 FG, 0-0 FT"])
  expect(sides("Assists")).toEqual(["AE7A. Ek3 TOV, 30 MIN", "C6Cy2 TOV, 38 MIN"])
  expect(sides("Rebounds")[0]).toBe("BV9B. van Berg7 DREB, 2 OREB")
  expect(sides("Stocks")).toEqual(["–", "C3Cy1 STL, 2 BLK"]) // nobody leads with none
  expect(document.querySelector("main img, img[src^='/photos']")).toBeNull() // initials, also for 203999, who has a photo
  expect(card.getByTitle("As many: Di Roy")).toBeTruthy()
  expect(card.getAllByRole("link", { name: "B. van Berg" })[0].getAttribute("href")).toBe("/players/2")
  const strong = (name: string) => [...card.getByRole("listitem", { name }).querySelectorAll("strong")].map((e) => e.className.includes("font-extrabold"))
  expect([strong("Points"), strong("Rebounds")]).toEqual([[true, false], [true, true]]) // the higher one, or both
})

it("shows the latest games between the two teams, which lead to their pages", async () => {
  open(page)
  const card = within(await screen.findByRole("list", { name: "Recent matchups" }))
  expect(card.getAllByRole("listitem").map(texts)).toEqual([["Nov 2, 2026", "T1", "110", "at", "90", "T2"], ["May 1, 2026Playoffs", "T2", "80", "at", "88", "T1"]])
  expect(screen.getByText("T1 won 2 of 2")).toBeTruthy()
  await userEvent.click(card.getByRole("link", { name: "T1 110, T2 90, November 2, 2026" }))
  expect(address).toBe("/games/g-2026-11-02")
})

it("shows recent matchups before a game too, and says when there are none", async () => {
  const [last, before] = PLAYED.meetings
  fake.game = unplayed({ meetings: [last, { ...before, home: { ...before.home, score: 70 } }] })
  const { unmount } = open(page)
  expect(await screen.findByText("1 win each")).toBeTruthy()
  expect(screen.queryByRole("list", { name: "Game leaders" })).toBeNull()
  unmount()
  fake.game = unplayed({ id: "g-none", meetings: [] })
  open("/games/g-none")
  expect(await screen.findByText("No earlier games between these two teams.")).toBeTruthy()
})

it("compares the teams, where the better number is bold and fewer turnovers are better", async () => {
  open(page)
  const table = within(await screen.findByRole("table", { name: "Team stats" }))
  const bold = (name: string) => table.getByRole("rowheader", { name }).closest("tr")!.querySelectorAll("td .font-bold")
  expect(texts(table.getByRole("rowheader", { name: "Field goals" }).closest("tr")!)).toEqual(["45.0%10-20", "Field goals", "50.0%10-20"])
  expect([...bold("Turnovers")].map((e) => e.textContent)).toEqual(["9"])
  expect(bold("Assists")).toHaveLength(0) // as many
  expect(texts(table.getByRole("rowheader", { name: "Free throws" }).closest("tr")!)[0]).toBe("–0-0")
})

const stat = (value: number, rank: number) => ({ value, rank, of: 30, percentile: 50 })
const strengths = { rows: [{ id: 1, stats: { ORTG: stat(118, 3), DRTG: stat(110, 5), PACE: stat(99, 9) } }, { id: 2, stats: { ORTG: stat(112, 21), DRTG: stat(108, 2), PACE: stat(101, 4) } }] }

it("has a preview before the game: the chances, the teams and the injured", async () => {
  fake.replies = { "/api/compare/teams": strengths, "/api/teams/2/injuries": { updated: null, rows: [] } }
  fake.game = unplayed({ home_chance: 0.61 })
  open(page)
  const preview = within((await screen.findByRole("heading", { name: "Preview" })).closest("section")!)
  expect(preview.getByRole("group", { name: "Chance of winning" }).textContent).toBe("Chance of winningT239%T161%")
  const table = within(await preview.findByRole("table"))
  const row = (name: string) => table.getByRole("rowheader", { name }).closest("tr")!
  const bold = (name: string) => [...row(name).querySelectorAll("td.font-bold")].map((c) => c.textContent)
  expect(texts(row("Points per 100"))).toEqual(["112.021st", "Points per 100", "118.03rd"])
  expect([bold("Points per 100"), bold("Allowed per 100"), bold("Pace")]).toEqual([["118.03rd"], ["108.02nd"], []])
  const hurt = screen.getByRole("heading", { name: "Injuries" }).closest("section")!
  await waitFor(() => expect(hurt.textContent).toBe("InjuriesT2No injury report yetT1Ann ČapekOutNew ManQuestionable"))
  expect(preview.getByRole("link", { name: "Compare the teams" }).getAttribute("href")).toBe("/compare/teams?ids=2,1")
  expect(screen.queryByText(/The stats will be here/)).toBeNull()
})

it("colors the numbers of the preview by their place in the league, but not the pace", async () => {
  const of = (percentile: number | null) => ({ value: 100, rank: 9, of: 30, percentile })
  fake.replies = { "/api/compare/teams": { rows: [{ id: 1, stats: { ORTG: of(99), DRTG: of(5), PACE: of(99) } }, { id: 2, stats: { ORTG: of(75), DRTG: of(null), PACE: of(1) } }] } }
  fake.game = unplayed()
  open(page)
  const table = within(await screen.findByRole("table", { name: "The teams this season" }))
  const colors = (name: string) => [...table.getByRole("rowheader", { name }).closest("tr")!.querySelectorAll("td")].map((c) => c.querySelector<HTMLElement>("[style]")?.style.color)
  expect(colors("Points per 100")).toEqual(["var(--text-a)", "var(--text-top)"])
  expect(colors("Allowed per 100")).toEqual([undefined, "var(--text-f)"])
  expect(colors("Pace")).toEqual([undefined, undefined])
})

it("has no chances for a game that has begun, also when there is no live score", async () => {
  fake.replies = { "/api/compare/teams": strengths }
  fake.game = unplayed({ home_chance: 0.61, start: new Date(Date.now() - 3_600_000).toISOString() })
  open(page)
  expect(await screen.findByRole("table", { name: "The teams this season" })).toBeTruthy()
  expect(screen.queryByRole("group", { name: "Chance of winning" })).toBeNull()
})

it("keeps the chances when the teams cannot be loaded, and says what is missing", async () => {
  fake.broken = /compare|injuries/
  fake.game = unplayed({ home_chance: 0.61 })
  open(page)
  expect((await screen.findByRole("group", { name: "Chance of winning" })).textContent).toContain("61%")
  expect(await screen.findByText(/The stats of the teams could not be loaded/)).toBeTruthy()
  expect(await screen.findAllByText(/^Could not be loaded/)).toHaveLength(2) // the injuries of both
  fake.broken = /^$/
  fake.replies = { "/api/compare/teams": strengths }
  await userEvent.click(within((await screen.findByRole("heading", { name: "Preview" })).closest("section")!).getByRole("button", { name: "Try again" }))
  expect(await screen.findByRole("table", { name: "The teams this season" })).toBeTruthy()
})

it("has a preview without chances for a preseason game", async () => {
  fake.replies = { "/api/compare/teams": strengths }
  fake.game = unplayed({ type: "Preseason", home_chance: null })
  open(page)
  expect(await screen.findByRole("table", { name: "The teams this season" })).toBeTruthy()
  expect(screen.queryByRole("group", { name: "Chance of winning" })).toBeNull()
})

it.each([[{ status: "postponed" }, "This game is postponed."],
  [{ status: "final", type: "Preseason", home: without(PLAYED.home), away: without(PLAYED.away) }, "There are no player and team stats for this game."]] as [Partial<GameDetails>, string][],
)("says why there are no stats, and leads to a comparison of the teams (%#)", async (changes, text) => {
  fake.game = unplayed(changes)
  open(page)
  expect(await screen.findByText(text)).toBeTruthy()
  expect(screen.getByRole("link", { name: "Compare the teams" }).getAttribute("href")).toBe("/compare/teams?ids=2,1")
  expect(screen.queryByRole("table")).toBeNull()
  expect(screen.queryByRole("navigation", { name: "On this page" })).toBeNull()
})

it("shows a playoff game whose teams are not known yet", async () => {
  const nobody = { ...without(PLAYED.home), id: null, team: null, name: null, score: null, wins: null, losses: null, record: { wins: 0, losses: 0 } }
  fake.game = unplayed({ home: nobody, away: nobody, type: "Playoffs" })
  open(page)
  expect(await screen.findAllByText("To be decided")).toHaveLength(2)
  expect(screen.queryByRole("link", { name: "Compare the teams" })).toBeNull()
})

it("says so when the game does not exist, and offers to try again when it cannot be loaded", async () => {
  open("/games/nope")
  expect(await screen.findByText("There is no game here.")).toBeTruthy()
})

it("can be tried again", async () => {
  fake.broken = /\/games\//
  open(page)
  const again = await screen.findByRole("button", { name: "Try again" })
  fake.broken = /^$/
  await userEvent.click(again)
  expect(await screen.findByRole("heading", { level: 1, name: "Team 2 at Team 1" })).toBeTruthy()
})

it("is opened from the bar with games, which stays on its day", async () => {
  const yesterday = addDays(today, -1)
  open(`/schedule?day=${yesterday}`)
  await userEvent.click(await gamesBar().findByRole("link", { name: "T2 99 Final/OT 101 T1" }))
  expect(address).toBe(page)
  await waitFor(() => expect(gamesBar().getByRole("link", { name: "T2 99 Final/OT 101 T1" })).toBeTruthy())
})

it.each([
  [`/schedule?day=${addDays(today, -1)}`, () => within(screen.getAllByRole("article")[0]).getByRole("link", { name: "T2 99 Final/OT 101 T1" }), PLAYED.id],
  ["/players/11", () => within(screen.getByRole("region", { name: "Game log" })).getByRole("link", { name: "Dec 23" }), "2"],
  ["/teams/1", () => within(screen.getByRole("region", { name: "Game log" })).getByRole("link", { name: "Dec 21" }), "1"],
  ["/teams/1", () => within(screen.getByRole("region", { name: "Recent games" })).getByRole("link", { name: /^vs T2 W/ }), "2"],
  ["/teams/1", () => within(screen.getByRole("region", { name: "Next game" })).getAllByRole("link").find((l) => l.getAttribute("href")!.startsWith("/games"))!, `g-${addDays(today, 2)}`],
  ["/teams/1", () => within(screen.getByRole("region", { name: "Schedule" })).getAllByRole("link")[0], `g-${addDays(today, 2)}`],
] as [string, () => HTMLElement, string][])("leads to the game from %s (%#)", async (from, link, id) => {
  open(from)
  await waitFor(() => expect(link().getAttribute("href")).toBe(`/games/${id}`))
})
