import { cleanup, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"
import { shortNames } from "../pages/ComparePage"
import { fake, address, back, open } from "./site"

const compared = (label: string) => within(screen.getByRole("rowheader", { name: label }).parentElement!).getAllByRole("cell").map((c) => c.textContent)

it("compares players and points out the best, also when low is good", async () => {
  open("/compare/players?ids=11,12")
  await screen.findByRole("table", { name: "Comparison" })
  expect(compared("PTS")).toEqual(["20.0", "30.0 best"])
  expect(compared("TOV")).toEqual(["3.0", "1.0 best"])
  expect(compared("BPM")).toEqual(["+5.0", "+5.0"]) // equal, so nobody is best
  expect(compared("AST")).toEqual(["–", "–"])
  await userEvent.click(screen.getByRole("button", { name: "Remove Ann Čapek" }))
  expect(address).toBe("/compare/players?ids=12")
  expect((await screen.findByText(/^Add another player to compare/)).textContent).toBe("Add another player to compare with Bo Berg.")
})

it("has the stats between two players, and before three", async () => {
  const roles = (label: string) => [...screen.getByRole("rowheader", { name: label }).parentElement!.children].map((c) => c.getAttribute("role"))
  const head = () => screen.getAllByRole("row")[0].textContent
  open("/compare/players?ids=11,12")
  await screen.findByRole("table", { name: "Comparison" })
  expect([roles("PTS"), head()]).toEqual([["cell", "rowheader", "cell"], "ČapekPer gameBerg"])
  cleanup()
  open("/compare/players?ids=11,12,13")
  await screen.findByRole("table", { name: "Comparison" })
  expect([roles("PTS"), head()]).toEqual([["rowheader", "cell", "cell", "cell"], "Per gameČapekBergDahl"])
})

it("adds a player to the comparison with the search, without leaving the page", async () => {
  open("/compare")
  expect(await screen.findByText("Add two players to start.")).toBeTruthy()
  await userEvent.type(screen.getByRole("combobox", { name: "Add a player" }), "ann")
  await userEvent.click(await screen.findByRole("option", { name: /Ann Čapek/ }))
  expect(await screen.findByRole("region", { name: "Ann Čapek" })).toBeTruthy()
  expect(address).toBe("/compare/players?ids=11")
})

it("does not call a player with too few shots the best", async () => {
  open("/compare/players?ids=11,12,13")
  await screen.findByRole("table", { name: "Comparison" })
  expect(compared("3P%")).toEqual(["40.0% best", "35.0%", "100.0%"])
  expect(compared("BLK")).toEqual(["1.0", "–", "2.0 best"]) // nobody is ranked, so the highest is
})

it("adds a player once, and leaves the shortcuts to the main search", async () => {
  open("/compare?ids=11")
  await screen.findByRole("region", { name: "Ann Čapek" })
  await userEvent.keyboard("{Control>}k{/Control}")
  expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Search for a player or team" }))
  await userEvent.type(screen.getByRole("combobox", { name: "Add a player" }), "ann")
  expect(await screen.findByText("Already added")).toBeTruthy()
  expect(address).toBe("/compare/players?ids=11")
})

it("says so when a comparison cannot be loaded, and can try again", async () => {
  fake.broken = /players\/12/
  open("/compare/players?ids=11,12")
  await screen.findByRole("alert")
  fake.broken = /^$/
  await userEvent.click(screen.getByRole("button", { name: "Try again" }))
  expect(await screen.findByRole("table", { name: "Comparison" })).toBeTruthy()
})

it("compares teams", async () => {
  open("/compare/teams?ids=1,2")
  await screen.findByRole("table", { name: "Comparison" })
  expect(compared("NET")).toEqual(["+4.2 best", "−3.0"])
  const bars = (label: string) => screen.getByRole("rowheader", { name: label }).parentElement!.querySelectorAll(".rounded-full").length
  expect([bars("NET") > 0, bars("W")]).toEqual([true, 0])
  expect(compared("W")).toEqual(["9", "6"]) // a record is there to show how much to trust the rest
})

it("ignores nonsense, repeats, unknown players and too many in a comparison", async () => {
  open("/compare/players?ids=11,abc,11,,12")
  await screen.findByRole("table", { name: "Comparison" })
  expect(screen.getAllByRole("button", { name: /^Remove/ })).toHaveLength(2)
  cleanup()
  fake.asked = []
  open("/compare/players?ids=11,12,96,97,98") // the last is one too many, and the two before it do not exist
  expect(await screen.findByText("One of the players or teams could not be found.")).toBeTruthy()
  expect(fake.asked.some((u) => u.endsWith("/98"))).toBe(false)
  expect(compared("PTS")).toEqual(["20.0", "30.0 best"])
  await userEvent.click(screen.getByRole("button", { name: "Remove Ann Čapek" }))
  expect(screen.queryByRole("region", { name: "Ann Čapek" })).toBeNull()
  expect(screen.getByRole("region", { name: "Bo Berg" })).toBeTruthy()
})

it("opens a comparison, and the explanation of the rating, from a player's page", async () => {
  open("/players/11")
  const rating = await screen.findByRole("link", { name: "S 92 Rating, 1st of 30" })
  expect(rating.getAttribute("href")).toBe("/ratings")
  expect(screen.getAllByRole("link", { name: "Compare" }).map((l) => l.getAttribute("href"))).toContain("/compare/players?ids=11")
})

it("uses whole names where several share a last name", () => {
  expect(shortNames(["LeBron James", "Stephen Curry", "Sion James", "Nenê"])).toEqual(["LeBron James", "Curry", "Sion James", "Nenê"])
})

it("shows how much the compared have played, without calling more playing time best", async () => {
  open("/compare/players?ids=11,12")
  const row = (await screen.findByRole("rowheader", { name: "GP" })).closest<HTMLElement>("[role=row]")!
  expect(within(row).getAllByRole("cell").map((c) => c.textContent)).toEqual(["30", "17"])
})

it("undoes the last added with the back button", async () => {
  open("/compare/players?ids=11")
  await screen.findByRole("region", { name: "Ann Čapek" })
  await userEvent.type(screen.getByRole("combobox", { name: "Add a player" }), "bo")
  await userEvent.click(await screen.findByRole("option", { name: /Bo Berg/ }))
  expect(address).toBe("/compare/players?ids=11%2C12")
  back()
  expect(address).toBe("/compare/players?ids=11")
})

it("shows where a player with too few minutes would be, only in the comparison", async () => {
  open("/compare/players?ids=12,13")
  await screen.findByRole("table", { name: "Comparison" })
  const cell = (label: string) => within(screen.getByRole("rowheader", { name: label }).parentElement!).getAllByRole("cell")[1]
  const width = (label: string) => cell(label).querySelector<HTMLElement>(".grow-bar")?.style.width
  expect(width("PTS")).toBe("98.7%")
  expect(cell("PTS").title).toBe("Cy Dahl: better than 98% of ranked players, but has too few minutes to be ranked")
  expect(width("3P%")).toBeUndefined() // too few shots
  expect(cell("3P%").title).toBe("Cy Dahl: not ranked")
  expect(cell("MPG").title).toBe("Cy Dahl: not ranked") // more minutes is not better
  cleanup()
  open("/players/13")
  await screen.findByText("Too few minutes to be ranked")
  expect(document.querySelector(".grow-bar")).toBeNull()
  expect(document.body.textContent).not.toContain("98")
})

it("leads to a graphic of the same two players and season, and only for two players", async () => {
  open("/compare/players?ids=11,12&season=last-10")
  const link = () => screen.queryByRole("link", { name: "Make a graphic" })?.getAttribute("href")
  await screen.findByRole("region", { name: "Ann Čapek" })
  expect(link()).toBeUndefined() // the other one has no last ten games
  cleanup()
  open("/compare/players?ids=12,11")
  await screen.findByRole("table", { name: "Comparison" })
  expect(link()).toBe("/diagrams?type=duel&ids=12,11")
  cleanup()
  open("/compare/players?ids=11,14&season=2025-26")
  await screen.findByRole("region", { name: "Old Timer" })
  expect(link()).toBe("/diagrams?type=duel&ids=11,14&season=2025-26")
  cleanup()
  open("/compare/players?ids=11,12,13")
  await screen.findByRole("table", { name: "Comparison" })
  expect(link()).toBeUndefined()
  cleanup()
  open("/compare/teams?ids=1,2")
  await screen.findByRole("table", { name: "Comparison" })
  expect(link()).toBeUndefined()
})
