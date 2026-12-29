// The choice of a season, or of the last ten games.
import { cleanup, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"
import { withColumns } from "../lib/period"
import { CATEGORIES, columnsOf } from "../lib/stats"
import { address, back, cells, fake, names, open } from "./site"

const choice = () => screen.findByRole<HTMLSelectElement>("combobox", { name: "Season" })
/** On the page of a player it is in the open: buttons, and a menu with the earlier seasons. */
const buttons = async () => within(await screen.findByRole("group", { name: "Season" }))
const offered = async () => { const all = await buttons(); return [...all.getAllByRole("button"), ...all.getAllByRole("option")].map((e) => e.textContent) }
const options = async () => within(await choice()).getAllByRole("option").map((o) => o.textContent)
/** What was asked for stats, without the bar with games and the lists of seasons, which are the same for every choice. */
const asked = () => fake.asked.filter((u) => /^\/api\/(players|teams)/.test(u) && !u.endsWith("/seasons"))

it("chooses a season for the table of players, which the address and the back button know", async () => {
  open("/players?view=scoring")
  await waitFor(() => expect(names()).toEqual(["Bo Berg", "Ann Čapek"]))
  await waitFor(async () => expect(await options()).toEqual(["This season", "Last 10 games", "2025-26", "2003-04"]))
  await userEvent.selectOptions(await choice(), "2025-26")
  expect(address).toBe("/players?view=scoring&season=2025-26")
  await waitFor(() => expect(names()).toEqual(["Old Timer"]))
  expect(document.title).toContain("Player stats, 2025-26")
  expect(screen.getAllByRole("link", { name: "Old Timer" })[0].getAttribute("href")).toBe("/players/14?season=2025-26")
  expect(screen.getByRole("link", { name: "Leaders" }).getAttribute("href")).toBe("/leaders?season=2025-26")
  expect(screen.getByRole("link", { name: "Standings" }).getAttribute("href")).toBe("/standings") // has only this season
  back()
  await waitFor(() => expect(names()).toEqual(["Bo Berg", "Ann Čapek"]))
  expect((await choice()).value).toBe("")
})

it("shows only what exists for the last ten games", async () => {
  open("/players?season=last-10")
  await waitFor(() => expect(names()).toEqual(["Ann Čapek"]))
  expect(cells(/Ann Čapek/)).toContain("41.0")
  expect(screen.queryByRole("columnheader", { name: "Tier" })).toBeNull()
  expect(screen.getByRole("checkbox", { name: /Award eligible/ })).toBeTruthy()
  const urls = asked()
  expect(urls.filter((u) => !u.includes("last_10=true"))).toEqual([]) // never the numbers of the season
  expect(urls.filter((u) => u.includes("RATING") || /group=(?!calculated)/.test(u))).toEqual([])
})

it("has Real 3P% in this season and earlier ones, but not for ten games", async () => {
  const wanted = () => asked().filter((u) => u.includes("FG3A_RATE")).map((u) => u.includes("REAL_3P_PCT"))
  for (const [season, there] of [["", true], ["&season=2025-26", true], ["&season=last-10", false]] as const) {
    fake.asked.length = 0
    open(`/players?view=shooting${season}`)
    await waitFor(() => expect(wanted()).toContain(there))
    expect(wanted(), season).not.toContain(!there)
    cleanup()
  }
})

it("has teams with a rating in an earlier season, and no award filter for players", async () => {
  open("/teams?season=2025-26")
  await waitFor(() => expect(names()).toEqual(["Team 1"]))
  expect(screen.getByRole("columnheader", { name: "Tier" })).toBeTruthy()
  await userEvent.click(screen.getByRole("link", { name: "Players" }))
  await waitFor(() => expect(names()).toEqual(["Old Timer"]))
  expect(address).toBe("/players?season=2025-26")
  expect(screen.queryByRole("checkbox", { name: /Award eligible/ })).toBeNull()
})

it.each(["players", "teams"] as const)("has something in every category of %s for other games", (kind) => {
  for (const category of CATEGORIES[kind]) {
    const left = columnsOf(withColumns(category, (c) => c.group === "calculated"))
    expect(left.length, category.name).toBeGreaterThan(0)
  }
})

it.each([["/players?season=1901-02", "There are no stats for 1901-02. Choose another season."], ["/teams?season=nonsense", "There is no such season. Choose another one."],
  ["/leaders/teams?season=nonsense", "There is no such season. Choose another one."],
  ["/compare/players?ids=11,12&season=1901-02", "There are no stats for 1901-02. Choose another season."]])("says so when %s does not exist, and lets choose another", async (path, text) => {
  open(path)
  expect(await screen.findByText(text)).toBeTruthy()
  await waitFor(async () => expect(await options()).toContain("2025-26"))
  await userEvent.selectOptions(await choice(), "")
  await waitFor(() => expect(screen.queryByText(text)).toBeNull())
  expect(address).not.toContain("season")
})

it("lets choose another season when a player has none in this one", async () => {
  open("/players/11?season=1901-02")
  expect(await screen.findByText("There are no stats for 1901-02. Choose another season.")).toBeTruthy()
  await waitFor(async () => expect(await offered()).toEqual(["This season", "Last 10 games", "1901-02", "2025-26", "2003-04"]))
  await userEvent.click((await buttons()).getByRole("button", { name: "This season" }))
  expect(await screen.findByRole("region", { name: "2026-27" })).toBeTruthy()
  expect(address).toBe("/players/11")
})

it("shows the last ten games of a player, without the parts that are about the whole season", async () => {
  open("/players/11?season=last-10")
  const bar = await screen.findByRole("region", { name: "Last 10 games" })
  expect(bar.textContent).toContain("41.0")
  expect(screen.getByRole("region", { name: "Career" })).toBeTruthy()
  expect(await screen.findByRole("region", { name: "Game log" })).toBeTruthy()
  expect(screen.getByRole("region", { name: "Recent games" }).textContent).toContain("120-111") // of the last ten, the latest five
  expect(screen.queryByRole("region", { name: "Shot zones" })).toBeNull()
  expect(asked().filter((u) => !u.includes("last_10=true"))).toEqual([])
  expect(await offered()).toEqual(["This season", "Last 10 games", "2025-26"]) // not in 2003-04
})

it("shows a player in an earlier season, and says when there was nothing", async () => {
  open("/players/11?season=2025-26")
  expect((await screen.findByRole("region", { name: "2025-26" })).textContent).toContain("41.0")
  expect(screen.getByRole("region", { name: "Career through 2025-26" })).toBeTruthy()
  expect(screen.queryByRole("region", { name: "Next game" })).toBeNull()
  expect(screen.queryByRole("region", { name: "Recent games" })).toBeNull()
  expect(asked().filter((u) => u.includes("/games") || !u.includes("season=2025-26"))).toEqual([])
})

it("leads from a season without games to the last one with some", async () => {
  open("/players/11?season=2003-04")
  expect(await screen.findByText(/did not play in 2003-04/)).toBeTruthy()
  expect(screen.queryByRole("heading", { name: "Stats" })).toBeNull()
  await userEvent.click(screen.getByRole("link", { name: "See 2026-27" }))
  expect(await screen.findByRole("region", { name: "2026-27" })).toBeTruthy()
})

it("knows a player who has left the league", async () => {
  open("/players/14")
  await screen.findByRole("heading", { level: 1, name: /Old Timer/ })
  expect(screen.queryByText(/Old Timer has not played this season/)).toBeNull()
  expect(screen.getByRole("link", { name: "See 2025-26" }).getAttribute("href")).toBe("/players/14?season=2025-26")
})

it("shows a team for the last ten games and for an earlier season", async () => {
  open("/teams/1?season=last-10")
  await screen.findByRole("heading", { level: 1 })
  const bar = () => within(screen.getByRole("navigation", { name: "On this page" })).getAllByRole("button").map((b) => b.textContent)
  expect(screen.getByText("Last 10 games", { selector: "span" })).toBeTruthy()
  expect(screen.getByText("8-2")).toBeTruthy()
  const recent = await screen.findByRole("region", { name: "Recent games" })
  expect(within(recent).getAllByRole("link").map((l) => l.getAttribute("href"))).toContain("/games/2") // a game has its own season
  expect(bar()).toEqual(["Stats", "Schedule", "Injuries", "Roster", "Game log"])
  expect(screen.queryByRole("region", { name: "Lineups" })).toBeNull()
  await userEvent.selectOptions(await choice(), "2025-26")
  await waitFor(() => expect(bar()).toEqual(["Stats", "Roster"]))
  expect(await screen.findByRole("link", { name: "Old Timer" })).toBeTruthy()
  for (const name of ["Schedule", "Injuries", "Next game", "Recent games", "Game log"]) expect(screen.queryByRole("region", { name })).toBeNull()
  expect(asked().filter((u) => !/last_10=true|season=2025-26/.test(u))).toEqual([])
})

it("says when a team did not play in a season", async () => {
  open("/teams/2?season=2025-26")
  expect(await screen.findByText("This team did not play in 2025-26.")).toBeTruthy()
})

it("keeps the season while players are compared", async () => {
  open("/compare/players?ids=11&season=2025-26")
  await screen.findByRole("region", { name: "Ann Čapek" })
  await userEvent.type(screen.getByRole("combobox", { name: "Add a player" }), "zzz")
  expect(await screen.findByText(/No player called “zzz” in 2025-26/)).toBeTruthy()
  await userEvent.clear(screen.getByRole("combobox", { name: "Add a player" }))
  await userEvent.type(screen.getByRole("combobox", { name: "Add a player" }), "old")
  await userEvent.click(await screen.findByRole("option", { name: /Old Timer/ }))
  await screen.findByRole("table", { name: "Comparison" })
  expect(new URLSearchParams(address.split("?")[1]).get("season")).toBe("2025-26")
  await userEvent.selectOptions(await choice(), "last-10")
  expect(await screen.findByText("Has not played this season: Old Timer.")).toBeTruthy()
})

it("searches in the chosen season first, and then in this one", async () => {
  open("/players?season=2025-26")
  await waitFor(() => expect(names()).toEqual(["Old Timer"]))
  const search = screen.getByRole("combobox", { name: "Search for a player or team" })
  await userEvent.type(search, "berg")
  await screen.findByRole("option", { name: /Bo Berg/ })
  await userEvent.clear(search)
  await userEvent.type(search, "old")
  await userEvent.click(await screen.findByRole("option", { name: /Old Timer/ }))
  expect(address).toBe("/players/14?season=2025-26")
})

it.each(["leaders", "compare"])("keeps the season on the way to %s", async (page) => {
  open(`/${page}?season=2025-26`)
  await choice()
  expect(address).toBe(`/${page}/players?season=2025-26`)
})

it("has leaders of the last ten games, with links that keep them", async () => {
  open("/leaders/players?season=last-10")
  const points = (await screen.findByRole("heading", { name: "Points" })).closest("section")!
  await waitFor(() => expect(points.textContent).toContain("41.0"))
  expect(within(points).getByRole("link", { name: /Full list/ }).getAttribute("href")).toContain("season=last-10")
  expect(screen.queryByRole("heading", { name: "Rating" })).toBeNull()
})
