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

it("compares the teams, where the better number is bold and fewer turnovers are better", async () => {
  open(page)
  const table = within(await screen.findByRole("table", { name: "Team stats" }))
  const bold = (name: string) => table.getByRole("rowheader", { name }).closest("tr")!.querySelectorAll("td .font-bold")
  expect(texts(table.getByRole("rowheader", { name: "Field goals" }).closest("tr")!)).toEqual(["45.0%10-20", "Field goals", "50.0%10-20"])
  expect([...bold("Turnovers")].map((e) => e.textContent)).toEqual(["9"])
  expect(bold("Assists")).toHaveLength(0) // as many
  expect(texts(table.getByRole("rowheader", { name: "Free throws" }).closest("tr")!)[0]).toBe("–0-0")
})

it.each([[{}, "The stats will be here after the game."], [{ status: "postponed" }, "This game is postponed."],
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
