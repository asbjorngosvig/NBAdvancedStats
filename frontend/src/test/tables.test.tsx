import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"
import { OTHER_STATS } from "../lib/names"
import { glossary } from "../pages/GlossaryPage"
import { fake, address, back, go, open, names, cells, gamesBar } from "./site"

it("sorts the player table, with the best first and missing values last", async () => {
  open("/players?sort=PTS")
  await waitFor(() => expect(names()).toEqual(["Bo Berg", "Ann Čapek"]))
  await userEvent.click(screen.getByRole("button", { name: /^TOV/ })) // few turnovers are good
  expect(names()).toEqual(["Bo Berg", "Ann Čapek"])
  expect(address).toContain("sort=TOV&order=asc")
  await userEvent.click(screen.getByRole("button", { name: /^TOV/ }))
  expect(names()).toEqual(["Ann Čapek", "Bo Berg"])
  await userEvent.click(screen.getByRole("button", { name: /^BPM/ }))
  expect(names()).toEqual(["Ann Čapek", "Bo Berg"])
  await userEvent.click(screen.getByRole("button", { name: /^BPM/ }))
  expect(names()).toEqual(["Ann Čapek", "Bo Berg"])
})

it("gives a tier only to players who have a rating, and shows whole totals", async () => {
  open("/players?mode=total&sort=BPM")
  await waitFor(() => expect(names()).toHaveLength(2))
  expect([cells(/Ann/)[0], cells(/Bo Berg/)[0]]).toEqual(["S", "–"])
  expect(cells(/Ann/).slice(1, 7)).toEqual(["92", "95", "84", "30", "–", "917"])
})

it("features the best in the chosen stat, or the last when sorted the other way", async () => {
  open("/players?sort=PTS")
  expect((await screen.findByText(/Best in PTS/)).parentElement!.textContent).toContain("Bo Berg30.0")
  await userEvent.click(screen.getByRole("button", { name: /^PTS/ }))
  expect(screen.getByText(/Last in PTS/).parentElement!.textContent).toContain("Ann Čapek20.0")
  await userEvent.click(screen.getByRole("button", { name: /^TOV/ }))
  expect(screen.getByText(/Best in TOV/).parentElement!.textContent).toContain("Bo Berg1.0")
})

it("puts players with too few shots last, and does not feature them", async () => {
  open("/players?view=shooting&sort=FG3_PCT")
  await waitFor(() => expect(names()).toEqual(["Ann Čapek", "Bo Berg"])) // Bo made 1 of 1, which is too few to be ranked
  expect(screen.getByText(/Best in 3P%/).parentElement!.textContent).toContain("Ann Čapek40.0%")
  expect(screen.getByTitle(/^3P% 100.0%, not ranked: too few minutes or shots/)).toBeTruthy()
  await userEvent.click(screen.getByRole("button", { name: /^3P%/ })) // worst first
  expect(names()).toEqual(["Ann Čapek", "Bo Berg"])
  cleanup()
  open("/players?sort=GP")
  expect((await screen.findByText(/Highest GP/)).parentElement!.textContent).toContain("Ann Čapek")
})

it("features a team in every percentage, since all teams take enough shots", async () => {
  open("/teams?view=defense&sort=DEF_RIM_FG_PCT")
  expect((await screen.findByText(/Best in Rim FG%/)).parentElement!.textContent).toContain("Team 160.0%")
})

it("lists the best defense first, although its number is the lowest", async () => {
  open("/teams?view=defense")
  await waitFor(() => expect(names()).toEqual(["Team 2", "Team 1"]))
})

it("opens a shared address with its category, mode, sorting and filters", async () => {
  open("/players?view=scoring&mode=36&sort=PTS&order=asc&position=G&all=1&team=1")
  await waitFor(() => expect(names()).toEqual(["Ann Čapek"]))
  expect(screen.getByRole("tab", { name: "Scoring" }).getAttribute("aria-selected")).toBe("true")
  expect(cells(/Ann/)[1]).toBe("21.0")
  const table = fake.asked.find((u) => u.startsWith("/api/players?group=calculated"))!
  expect(table).toContain("PTS_PER36")
  expect(table).toContain("team_id=1&position=G")
  expect(table).not.toContain("qualified")
})

it("ignores nonsense in the address", async () => {
  open("/players?view=nope&mode=nope&sort=nope&position=X&team=abc")
  await waitFor(() => expect(names()).toHaveLength(2))
  expect(fake.asked.some((u) => u.includes("nope") || u.includes("abc") || u.includes("position"))).toBe(false)
})

it("joins groups of stats, and keeps players who are missing from one", async () => {
  open("/players?view=playmaking&sort=PASSES_MADE")
  await waitFor(() => expect(names()).toEqual(["Bo Berg", "Ann Čapek"]))
  const passes = screen.getAllByTitle(/Passes made/).filter((c) => c.tagName === "TD").map((c) => c.title)
  expect(passes).toEqual(["Passes 50.0, 90th percentile\nPasses made", "Passes –\nPasses made"])
})

it("filters by name without accents, and shows percentiles on request", async () => {
  open("/players")
  await waitFor(() => expect(names()).toHaveLength(2))
  await userEvent.click(screen.getByLabelText("Show percentiles"))
  expect(cells(/Ann/)[6]).toBe("20.0100")
  await userEvent.type(screen.getByLabelText("Search player"), "capek")
  expect(names()).toEqual(["Ann Čapek"])
  await userEvent.type(screen.getByLabelText("Search player"), "zzz")
  expect(screen.getByText("No players match “capekzzz” with these filters.")).toBeTruthy()
})

it("keeps the percentiles in the address, also after a reload and with other choices", async () => {
  open("/players?view=scoring&percentiles=1")
  await waitFor(() => expect(names()).toHaveLength(2))
  const box = () => screen.getByLabelText<HTMLInputElement>("Show percentiles")
  expect(box().checked).toBe(true)
  await userEvent.click(screen.getByRole("tab", { name: "Overview" }))
  expect(address).toBe("/players?view=overview&percentiles=1")
  expect(cells(/Ann/)[6]).toBe("20.0100")
  await userEvent.click(within(screen.getByRole("row", { name: /Ann/ })).getByRole("link", { name: "Ann Čapek" }))
  await screen.findByRole("heading", { level: 1, name: /Čapek/ })
  back()
  await waitFor(() => expect(names()).toHaveLength(2))
  expect(box().checked).toBe(true)
  await userEvent.click(box())
  expect(address).toBe("/players?view=overview")
})

it("clears every filter that can hide the player who is searched for, and keeps the name", async () => {
  open("/players?conference=East&q=berg")
  await screen.findByText("No players match “berg” with these filters.")
  await userEvent.click(within(screen.getByRole("region", { name: "Overview stats" })).getByRole("button", { name: "Clear filters" }))
  await waitFor(() => expect(names()).toEqual(["Bo Berg"]))
  expect(address).toBe("/players?q=berg&all=1") // Regulars only is off too
  await userEvent.clear(screen.getByLabelText("Search player"))
  await userEvent.type(screen.getByLabelText("Search player"), "zzzz")
  expect((await screen.findByText("No players match “zzzz”.")).parentElement!.querySelector("button")).toBeNull() // nothing hides anybody
})

it("does not speak of filters where there are none", async () => {
  open("/teams?q=zzzz")
  expect((await screen.findByText("No teams match “zzzz”.")).parentElement!.querySelector("button")).toBeNull()
})

it("says so when the stats cannot be loaded, and can try again", async () => {
  fake.down = true
  open("/players")
  const again = await within(screen.getByRole("main")).findByRole("button", { name: "Try again" })
  expect(screen.getByText("The schedule is not available right now")).toBeTruthy()
  fake.down = false
  await userEvent.click(gamesBar().getByRole("button", { name: "Try again" }))
  expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Calendar/) // the button is gone
  expect(await gamesBar().findByText("No games on this day")).toBeTruthy()
  await userEvent.click(again)
  await waitFor(() => expect(names()).toHaveLength(2))
})

it("sorts the team overview by share of games won", async () => {
  open("/teams")
  await waitFor(() => expect(names()).toHaveLength(2))
  expect(screen.getByRole("columnheader", { name: /^W%/ }).getAttribute("aria-sort")).toBe("descending")
})

it("keeps both choices when two are made right after each other", async () => {
  open("/players")
  await screen.findAllByRole("link", { name: "Ann Čapek" })
  act(() => {
    fireEvent.click(screen.getByRole("button", { name: "Totals" }))
    fireEvent.click(within(screen.getByRole("group", { name: "Position" })).getByRole("button", { name: "C" }))
    fireEvent.click(screen.getByRole("tab", { name: "Impact" }))
  })
  await waitFor(() => expect(address).toBe("/players?mode=total&position=C&view=impact"))
})

it("filters by the full team name, keeps the filter in the address, and finds nobody for only signs", async () => {
  open("/players?q=team+2")
  await waitFor(() => expect(names()).toEqual(["Bo Berg"]))
  const filter = screen.getByLabelText("Search player")
  await userEvent.clear(filter)
  expect(names()).toHaveLength(2)
  await userEvent.type(filter, "🏀")
  expect(screen.getByText("No players match “🏀” with these filters.")).toBeTruthy()
  await waitFor(() => expect(address).toBe(`/players?q=${encodeURIComponent("🏀")}`))
  await userEvent.click(screen.getByLabelText("Regulars only"))
  expect(screen.getByText("No players match “🏀”.")).toBeTruthy() // nothing else hides anybody
})

it("hides players who can't win awards, and keeps that in the address", async () => {
  open("/players?view=impact")
  await waitFor(() => expect(names()).toHaveLength(2))
  const toggle = screen.getByLabelText("Award eligible only") as HTMLInputElement
  expect(toggle.checked).toBe(false)
  await userEvent.click(toggle)
  await waitFor(() => expect(names()).toEqual(["Ann Čapek"]))
  expect(address).toBe("/players?view=impact&awards=1")
  await userEvent.type(screen.getByLabelText("Search player"), "berg")
  await screen.findByText("No players match “berg” with these filters.")
  await userEvent.clear(screen.getByLabelText("Search player"))
  await userEvent.click(toggle)
  await waitFor(() => expect(names()).toHaveLength(2))
  expect(address).toBe("/players?view=impact")
})

it("has no awards toggle for teams", async () => {
  open("/teams?awards=1")
  await waitFor(() => expect(names()).toHaveLength(2))
  expect(screen.queryByLabelText("Award eligible only")).toBeNull()
  expect(fake.asked.join()).not.toContain("award_eligible_only")
})

it("empties the name filter when the menu is used", async () => {
  open("/players?q=berg&mode=36")
  await waitFor(() => expect(names()).toEqual(["Bo Berg"]))
  await userEvent.click(within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", { name: "Players" }))
  await waitFor(() => expect(names()).toHaveLength(2))
  expect(screen.getByLabelText<HTMLInputElement>("Search player").value).toBe("")
  expect(address).toBe("/players")
})

it("gives no place in the table to players who are not ranked", async () => {
  open("/players?view=impact&sort=BPM")
  await waitFor(() => expect(names()).toHaveLength(2))
  expect(screen.getAllByRole("rowheader").map((h) => h.textContent!.charAt(0))).toEqual(["1", "–"])
})

it("explains every stat of the tables, and finds one", async () => {
  open("/glossary")
  const all = (await screen.findAllByRole("term")).length
  expect(all).toBe(glossary("players").concat(glossary("teams")).flatMap((c) => c.stats).length + OTHER_STATS.length)
  await userEvent.type(screen.getByLabelText("Find a stat"), "vorp")
  expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual(["VORP"])
  await userEvent.type(screen.getByLabelText("Find a stat"), "x")
  expect(screen.getByText(/No stat matches/)).toBeTruthy()
})

it("finds nicknames and typing mistakes in the name filter too", async () => {
  open("/players")
  await waitFor(() => expect(names()).toHaveLength(2))
  await userEvent.type(screen.getByLabelText("Search player"), "annie")
  await waitFor(() => expect(names()).toEqual(["Ann Čapek"]))
  await userEvent.type(screen.getByLabelText("Search player"), "zz")
  expect(await screen.findByText(/^No players match/)).toBeTruthy()
})

it("shows a team's players when the filter is the nickname of a team", async () => {
  open("/players")
  await waitFor(() => expect(names()).toHaveLength(2))
  await userEvent.type(screen.getByLabelText("Search player"), "twos")
  await waitFor(() => expect(names()).toEqual(["Bo Berg"]))
})

it("sorts the player overview by the overall rating, next to offense and defense", async () => {
  open("/players?all=1")
  await waitFor(() => expect(names()).toHaveLength(2))
  expect(names()[0]).toBe("Ann Čapek")
  expect(screen.getByRole("button", { name: /^RTG/ }).closest("th")!.getAttribute("aria-sort")).toBe("descending")
  expect(cells(/Ann/).slice(1, 4)).toEqual(["92", "95", "84"])
})

it("colours the numbers by how good they are, and says once where to read more", async () => {
  open("/players?sort=PTS")
  await waitFor(() => expect(names()).toHaveLength(2))
  const color = (player: RegExp, stat: RegExp) => within(screen.getByRole("row", { name: player })).getByTitle(stat).querySelector("span")!.style.color
  expect([color(/Ann/, /^PTS /), color(/Bo Berg/, /^PTS /), color(/Ann/, /^TOV /)]).toEqual(["var(--text-top)", "var(--text-b)", "var(--text-f)"])
  for (const [name, href] of [["How the ratings work", "/ratings"], ["What the stats mean", "/glossary"]])
    expect(screen.getAllByRole("link", { name }).map((l) => l.getAttribute("href"))).toEqual([href])
  expect(document.body.textContent).not.toContain("top 3%")
})

it("shows how well players shoot in the overview, next to true shooting", async () => {
  open("/players")
  await waitFor(() => expect(names()).toHaveLength(2))
  const labels = screen.getAllByRole("columnheader").map((h) => h.textContent!)
  const first = labels.findIndex((l) => l.startsWith("FG%"))
  expect(labels.slice(first, first + 5)).toEqual(["FG%", "3P%", "FT%", "TS%", "USG%"])
  expect(cells(/Ann/)).toContain("40.0") // threes
})

it.each([["/players", "Search player"], ["/teams", "Search team"]])("has a field on %s that says %s", async (page, text) => {
  open(page)
  expect((await screen.findByLabelText<HTMLInputElement>(text)).placeholder).toBe(text)
})

const conference = (name: string) => within(screen.getByRole("group", { name: "Conference" })).getByRole("button", { name })
const teams = () => within(screen.getByRole("combobox", { name: "Team" })).getAllByRole("option").map((o) => o.textContent)

it("filters by conference and age, keeps both in the address, and clears them", async () => {
  open("/players")
  await waitFor(() => expect(names()).toHaveLength(2))
  await userEvent.click(conference("East"))
  await waitFor(() => expect(names()).toEqual(["Ann Čapek"]))
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Youngest" }), "26")
  await screen.findByText("No players match these filters.")
  expect(address).toBe("/players?conference=East&youngest=26")
  await userEvent.click(screen.getByRole("tab", { name: "Scoring" }))
  expect(address).toBe("/players?conference=East&youngest=26&view=scoring")
  await userEvent.click(conference("West"))
  await waitFor(() => expect(names()).toEqual(["Bo Berg"]))
  await userEvent.click(screen.getByRole("button", { name: "Clear filters" }))
  await waitFor(() => expect(names()).toHaveLength(2))
  expect(address).toBe("/players?view=scoring")
  expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull()
})

it("offers only ages that fit together", async () => {
  open("/players?youngest=30")
  await waitFor(() => expect(names()).toEqual(["Bo Berg"]))
  const oldest = within(screen.getByRole("combobox", { name: "Oldest" }))
  expect(oldest.getByRole<HTMLOptionElement>("option", { name: "29" }).disabled).toBe(true)
  expect(oldest.getByRole<HTMLOptionElement>("option", { name: "30" }).disabled).toBe(false)
})

it("lists the teams of the chosen conference, and lets go of a team from the other", async () => {
  open("/players?team=1")
  await waitFor(() => expect(teams()).toEqual(["All teams", "Team 1", "Team 2"]))
  await userEvent.click(conference("East"))
  await waitFor(() => expect(teams()).toEqual(["All teams", "Team 1"]))
  expect(address).toBe("/players?team=1&conference=East")
  await userEvent.click(conference("West"))
  expect(address).toBe("/players?conference=West")
  await waitFor(() => expect(names()).toEqual(["Bo Berg"]))
})

it("follows the team when an address has a team and the other conference", async () => {
  open("/players?team=1&conference=West")
  await waitFor(() => expect(names()).toEqual(["Ann Čapek"]))
  expect(conference("All").getAttribute("aria-pressed")).toBe("true")
})

it("has conferences and ages only where they are known", async () => {
  open("/players?season=2025-26&conference=East&youngest=30")
  await waitFor(() => expect(names()).toEqual(["Old Timer"]))
  expect(screen.queryByRole("group", { name: "Conference" }) ?? screen.queryByRole("group", { name: "Age" })).toBeNull()
  expect(fake.asked.filter((u) => /conference=|min_age/.test(u))).toEqual([])
})

it("has them for the last ten games too, but not for teams", async () => {
  open("/players?season=last-10&oldest=30")
  await waitFor(() => expect(names()).toEqual(["Ann Čapek"]))
  expect(conference("East")).toBeTruthy()
  expect(fake.asked.some((u) => u.includes("last_10=true") && u.includes("max_age=30"))).toBe(true)
  await userEvent.click(screen.getByRole("link", { name: "Teams" }))
  await waitFor(() => expect(names()).toEqual(["Team 1"]))
  expect(screen.queryByRole("group", { name: "Age" })).toBeNull()
})

const tab = (name: string) => screen.getByRole("tab", { name })
const chosenTab = () => screen.getAllByRole("tab").find((t) => t.getAttribute("aria-selected") === "true")!.textContent
const mainMenu = (name: string) => within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", { name })

it("goes back through the tabs of a table one at a time, and not through filters and sorting", async () => {
  open("/standings")
  await userEvent.click(mainMenu("Players"))
  await waitFor(() => expect(names()).toHaveLength(2))
  await userEvent.click(tab("Shooting"))
  await userEvent.click(screen.getByRole("button", { name: "Totals" }))
  await userEvent.click(within(screen.getByRole("group", { name: "Position" })).getByRole("button", { name: "C" }))
  await userEvent.click(tab("Shooting")) // the open one is no step
  await userEvent.click(tab("Defense"))
  expect(address).toBe("/players?view=defense&mode=total&position=C")
  back()
  expect([address, chosenTab()]).toEqual(["/players?view=shooting&mode=total&position=C", "Shooting"])
  back()
  expect([address, chosenTab()]).toEqual(["/players", "Overview"])
  back()
  expect(address).toBe("/standings")
})

it("keeps the search with the tab it was typed in, also when the next tab is opened at once", async () => {
  open("/players")
  await waitFor(() => expect(names()).toHaveLength(2))
  await userEvent.type(screen.getByLabelText("Search player"), "berg")
  fireEvent.click(tab("Scoring"))
  expect(address).toBe("/players?q=berg&view=scoring")
  await userEvent.clear(screen.getByLabelText("Search player"))
  await waitFor(() => expect(address).toBe("/players?view=scoring"))
  back()
  await waitFor(() => expect(names()).toEqual(["Bo Berg"]))
  expect([address, screen.getByLabelText<HTMLInputElement>("Search player").value]).toEqual(["/players?q=berg", "berg"])
})

it("opens a shared link to a tab, and the first tab is no step when it is open already", async () => {
  open("/standings")
  await userEvent.click(mainMenu("Teams"))
  await screen.findByRole("tab", { name: "Overview" })
  await userEvent.click(tab("Overview"))
  back()
  expect(address).toBe("/standings")
  cleanup()
  open("/teams?view=shooting&sort=FG3_PCT")
  await waitFor(() => expect(chosenTab()).toBe("Shooting"))
  expect(address).toBe("/teams?view=shooting&sort=FG3_PCT")
})

it.each([["Leaders", "Shooting", "Defense", "/leaders/players?view=shooting", "/leaders/players"], ["Diagrams", "Bars", "Radar", "/diagrams?type=bars", "/diagrams"]])("goes back through the tabs of %s", async (page, first, second, address1, address0) => {
  open("/standings")
  await userEvent.click(mainMenu(page))
  await userEvent.click(await screen.findByRole("tab", { name: first }))
  await userEvent.click(tab(first))
  await userEvent.click(tab(second))
  back()
  expect([address, chosenTab()]).toEqual([address1, first])
  back()
  expect(address).toBe(address0)
  back()
  expect(address).toBe("/standings")
})

it("needs one press to leave a page whose first tab has its name in the address", async () => {
  for (const [path, name] of [["/diagrams?type=scatter", "Scatter plot"], ["/leaders/teams?view=nothing", "Highlights"]]) {
    open("/standings")
    act(() => go(path))
    await userEvent.click(await screen.findByRole("tab", { name }))
    back()
    expect(address).toBe("/standings")
    cleanup()
  }
})
