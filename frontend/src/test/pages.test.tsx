import { teamName } from "../lib/teams"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"
import { facts } from "../components/PlayerCard"
import type { Player } from "../lib/api"
import { addDays, showDay } from "../lib/dates"
import { fake, address, game, gamesBar, label, open, cells, side, today } from "./site"

it("shows the best in several parts of the game on the front page, and the standings", async () => {
  open("/")
  const scorers = (await screen.findByRole("heading", { name: /Points per game/ })).closest("section")!
  await waitFor(() => expect(within(scorers).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["T2Bo Berg–30.0", "T1Ann ČapekS20.0"]))
  const cards = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent!.replace(" ›", ""))
  expect(cards).toEqual(["Rating", "Offensive rating", "Defensive rating", "Points per game", "Assists per game", "Rebounds per game", "Best teams", "Standings"])
  const links = ["Rating", "Offensive rating", "Defensive rating", "Points per game", "Assists per game", "Rebounds per game"]
    .map((name) => screen.getByRole("link", { name: new RegExp(`^${name}`) }).getAttribute("href")!.replace("/players?", ""))
  expect(links).toEqual(["view=overview&sort=RATING", "view=overview&sort=OFFENSE_RATING", "view=overview&sort=DEFENSE_RATING", "view=overview&sort=PTS", "view=overview&sort=AST", "view=overview&sort=REB"])
  const best = (name: string) => within(screen.getByRole("heading", { name: new RegExp(name) }).closest("section")!).getAllByRole("listitem").map((l) => l.textContent)
  expect(["^Rating", "Offensive rating", "Defensive rating"].map(best)).toEqual([["T1Ann ČapekS92"], ["T1Ann ČapekS95"], ["T1Ann ČapekS84"]]) // the badge is for both combined
  await waitFor(() => expect(screen.getAllByRole("listitem").some((l) => l.textContent === "1T1Team 19-6")).toBe(true))
  await userEvent.click(screen.getByRole("tab", { name: "West" }))
  expect(screen.getAllByRole("listitem").some((l) => l.textContent === "1T2Team 29-6")).toBeTruthy()
  expect(fake.asked.filter((u) => u.startsWith("/api/players"))).toEqual([expect.stringContaining("qualified=true")]) // one request for all
})

const best = { id: 11, name: "Ann Čapek", team_id: 1, team: "T1", game_id: "7", opponent: "T2", date: "2026-12-26", start: null as string | null, home: true, won: true, game_score: 27.9, PTS: 30, REB: 12, AST: 10, STL: 2, BLK: 3 }

it("has the best games of the visitor's own latest day, the same as in the games bar", async () => {
  // Late on the American day before, which is another day for many visitors. Here it is yesterday for the one who reads.
  const start = (day: string, hour: number) => new Date(`${day}T${String(hour).padStart(2, "0")}:30:00`).toISOString(), own = addDays(today, -1), before = addDays(today, -2)
  fake.replies["/api/best-games"] = { rows: [
    { ...best, name: "The day before", game_id: "1", date: before, start: start(before, 23) },
    ...Array.from({ length: 6 }, (_, i) => ({ ...best, id: 20 + i, name: `Late ${i}`, game_id: "2", date: before, start: start(own, 1) })),
  ] }
  fake.noGames = true
  fake.extraGames = [game(before, { id: "1", start: start(before, 23), status: "final" }), game(before, { id: "2", start: start(own, 1), status: "final" })]
  open("/")
  const list = await screen.findByRole("region", { name: "Best games" })
  await within(list).findByRole("heading", { name: label(own) })
  expect(within(list).getAllByRole("listitem").map((l) => within(l).getAllByRole("link")[0].textContent)).toEqual([0, 1, 2, 3, 4].map((i) => `Late ${i}`))
  await userEvent.click(gamesBar().getByRole("button", { name: "Day before" }))
  await waitFor(() => expect(gamesBar().getAllByRole("listitem")).toHaveLength(1))
  expect(within(gamesBar().getByRole("list", { name: label(own) })).getAllByRole("link")[0].getAttribute("href")).toBe("/games/2")
})

it("shows the best games of the latest day on the front page", async () => {
  fake.replies["/api/best-games"] = { rows: [best, { ...best, id: 12, name: "Bo Berg", team: "T2", opponent: "T1", home: false, won: false, game_score: 24, BLK: 0 }] }
  open("/")
  const list = await screen.findByRole("region", { name: "Best games" })
  await within(list).findByRole("heading", { name: "Best games, Saturday, December 26" })
  expect(within(list).getAllByRole("listitem").map((l) => l.textContent)).toEqual([
    "Ann Čapek27.930 pts, 12 reb, 10 ast, 3 blkW T1 vs. T2", "Bo Berg24.030 pts, 12 reb, 10 astL T2 at T1"])
  expect(within(list).getByText("27.9").title).toMatch(/^Game Score/)
  expect(within(list).getByRole("link", { name: "W T1 vs. T2" }).getAttribute("href")).toBe("/games/7")
  await userEvent.click(within(list).getByRole("link", { name: "Bo Berg" }))
  expect(address).toBe("/players/12")
})

it("has no best games before the first game", async () => {
  open("/")
  await waitFor(() => expect(fake.asked.some((u) => u.startsWith("/api/best-games"))).toBe(true))
  await waitFor(() => expect(screen.queryByRole("region", { name: "Best games" })).toBeNull())
})

it.each(["/teams/1", "/players/11", "/standings"])("explains every column of %s", async (path) => {
  open(path)
  await screen.findAllByRole("columnheader", { name: path === "/standings" ? "GB" : "Diff" })
  const silent = screen.getAllByRole("columnheader").filter((h) => !h.title && !h.querySelector("button[title]")).map((h) => h.textContent)
  expect([...new Set(silent)].filter((name) => !["Player", "Players", "Team", "Date", "Day"].includes(name!))).toEqual([])
})

it("finds a player with the search and the keyboard", async () => {
  open("/standings")
  await userEvent.keyboard("{Control>}k{/Control}")
  expect(document.activeElement).toBe(screen.getByRole("combobox"))
  ;(document.activeElement as HTMLElement).blur()
  await userEvent.keyboard("/")
  await userEvent.keyboard("ann")
  await screen.findByRole("option", { name: /Ann Čapek/ })
  await userEvent.keyboard("{Enter}")
  expect(await screen.findByRole("heading", { name: "Ann Čapek", level: 1 }, { timeout: 5000 })).toBeTruthy()
  expect(address).toBe("/players/11")
})

it("names the country of a player, and where they played before the NBA if that is known", () => {
  const player = { draft: {}, stats: {}, season: "2026-27", country: "Cameroon" }
  const shown = (college: string | null) => Object.fromEntries(facts({ ...player, college } as unknown as Player))
  expect(shown("Kansas")).toMatchObject({ Country: "Cameroon", "Pre-NBA": "Kansas", Draft: "Undrafted" })
  for (const unknown of [null, "None", "   "]) expect(shown(unknown)).not.toHaveProperty("Pre-NBA")
})

it("shows a player", async () => {
  open("/players/11")
  await screen.findByRole("heading", { name: "Ann Čapek" }, { timeout: 5000 })
  for (const text of ["6′8″, 230 lb", "25 years", "Denmark", "3rd pick in 2020", "Also played for T3 this season", /^30 games, /, "#7", "Guard"]) expect(screen.getByText(text)).toBeTruthy()
  expect(["Offense", "Defense"].map((name) => screen.getAllByRole("term").find((t) => t.textContent === name)!.nextSibling!.textContent)).toEqual(["95", "84"])
  expect(screen.getAllByText("Not ranked").length).toBeGreaterThan(0)
  expect(await screen.findByText("Season average 20.5")).toBeTruthy()
  await userEvent.selectOptions(screen.getByLabelText("Stat in the chart"), "PLUS_MINUS")
  expect(screen.getByText("Season average 2.0")).toBeTruthy()
  expect(await screen.findByText("Pick and roll, ball handler")).toBeTruthy()
  expect(screen.queryByText("Post up")).toBeNull() // that one is on defense
  expect(cells(/At the rim/)).toEqual(["75.0", "30", "60", "50.0", "1st/30"])
  expect(cells(/Corner three/)).toEqual(["0.0", "–", "0", "–", "–"])
  expect(cells(/^T1 500/)).toEqual(["500", "+6.0", "–", "–", "–"])
  expect(cells(/Dec 21/).slice(0, 4)).toEqual(["T1 @ T3", "L", "30", "10"])
})

/** The numbers of a bar at the top of the page: name, value and what is below. */
const bar = (title: string) => within(screen.getByRole("region", { name: title })).getAllByRole("term").map((t) => [...t.parentElement!.children].map((c) => c.textContent))

it("shows the season with ranks and the career with totals", async () => {
  open("/players/11")
  await screen.findByRole("heading", { name: "Career" }, { timeout: 5000 })
  expect(bar("2026-27").map(([name]) => name)).toEqual(["PTS", "AST", "REB", "STOCKS", "FG%", "3P%", "FT%", "TS%", "BPM"])
  expect(bar("2026-27").filter(([name]) => ["PTS", "STOCKS", "BPM"].includes(name!))).toEqual([["PTS", "20.0", "102nd of 303"], ["STOCKS", "2.5", "1st of 30"], ["BPM", "+5.0", "Not ranked"]])
  expect(bar("Career")).toEqual([["PTS", "22.0", "33,000 total"], ["AST", "–", "– total"], ["REB", "–", "– total"], ["STOCKS", "2.0", "3,000 total"],
    ["FG%", "50.0", "12,000 made"], ["3P%", "–", "0 made"], ["FT%", "–", "– made"], ["TS%", "60.0"], ["BPM", "−1.3"]])
  expect(screen.getByText("7 seasons, 1,500 games")).toBeTruthy()
  const stocks = screen.getAllByTitle("Steals plus blocks")
  expect(stocks.length).toBe(2)
})

it("shows only the season when the career is not known", async () => {
  open("/players/12")
  expect(await screen.findByRole("heading", { name: "2026-27" }, { timeout: 5000 })).toBeTruthy()
  expect(screen.queryByText("Career")).toBeNull()
  expect(bar("2026-27")).toHaveLength(9)
})

it("counts one season and one game", async () => {
  open("/players/13")
  expect(await screen.findByText("1 season, 1 game", {}, { timeout: 5000 })).toBeTruthy()
})

it("gives the bars the colour of their tier", async () => {
  open("/players/11")
  await screen.findByRole("heading", { name: "Ann Čapek" }, { timeout: 5000 })
  const line = (title: RegExp) => screen.getAllByTitle(title).find((e) => e.tagName === "LI")!.querySelector<HTMLElement>(".grow-bar")!.style
  expect([line(/^Points scored/).width, line(/^Points scored/).background]).toEqual(["97%", "var(--tier-top)"])
  expect([line(/^Times the ball was lost/).width, line(/^Times the ball was lost/).background]).toEqual(["3%", "var(--tier-f)"])
})

it.each([["/players/11", /^Points scored/, "102nd"], ["/teams/1", /^Point differential/, "1st"]] as const)("shows the rank next to the percentile on %s", async (path, title, rank) => {
  open(path)
  await screen.findByRole("heading", { name: "Stats" }, { timeout: 5000 })
  const row = (stat: RegExp) => screen.getAllByTitle(stat).find((e) => e.tagName === "LI")!
  const numbers = (stat: RegExp) => [...row(stat).children].slice(3).map((e) => e.textContent)
  expect(numbers(title)).toEqual([`Rank ${rank}`, `${path === "/teams/1" ? 80 : 97} percentile`])
  expect(row(title).title).toContain(path === "/teams/1" ? "1st of 30" : "102nd of 303")
  if (path === "/players/11") expect(numbers(/^Box score impact per 100/)).toEqual(["–", "–"]) // BPM, not ranked
  expect(screen.getAllByTitle(/^League rank/)).toHaveLength(screen.getAllByText("Pctl").length)
})

it.each(["/players/11", "/teams/1"])("says which parts of %s could not be loaded, and tries them again", async (path) => {
  fake.broken = /\/(games|play-types|on-off|lineups|stats\/shot_zones)|team_id=1/
  open(path)
  const parts = path === "/teams/1" ? 7 : 5
  await waitFor(() => expect(screen.getAllByText(/This part could not be loaded/)).toHaveLength(parts), { timeout: 5000 })
  fake.broken = /^$/
  for (const button of screen.getAllByRole("button", { name: "Try again" })) await userEvent.click(button)
  await waitFor(() => expect(screen.queryByText(/This part could not be loaded/)).toBeNull())
  expect(screen.getByRole("region", { name: "Game log" })).toBeTruthy()
})

it("shows a team", async () => {
  open("/teams/1")
  await screen.findByRole("heading", { name: "Team 1" })
  expect(screen.getByText("2nd in the East")).toBeTruthy()
  expect((await screen.findByRole("link", { name: "B. Berg" })).parentElement!.textContent).toBe("A. ČapekB. Berg")
  expect(await screen.findByRole("region", { name: "Schedule" })).toBeTruthy()
  expect(await screen.findByRole("region", { name: "Roster" })).toBeTruthy()
})

it("shows the leaders, with a link to the full list", async () => {
  open("/leaders?mode=total")
  const points = () => screen.getByRole("region", { name: "Points" }) // asked for again each time, since it is drawn anew
  await waitFor(points)
  expect(address).toMatch(/^\/leaders\/players/)
  await userEvent.click(screen.getByRole("button", { name: "Per game" }))
  await waitFor(() => expect(points().textContent).toContain("Bo Berg30.0"))
  expect(within(points()).getAllByRole("listitem")[0].textContent).toContain("2T1Ann Čapek20.0")
  expect(within(points()).getByRole("link", { name: /Full list/ }).getAttribute("href")).toBe("/players?view=overview&sort=PTS")
  expect(within(screen.getByRole("region", { name: "Blocks" })).getByText("Nobody has played enough yet.")).toBeTruthy()
  expect(fake.asked.filter((u) => u.startsWith("/api/players")).every((u) => u.includes("qualified=true"))).toBe(true)
  await userEvent.click(screen.getByRole("button", { name: "Guards" }))
  await waitFor(() => expect(screen.getByRole("region", { name: "Points" }).textContent).toContain("Ann Čapek"))
  expect(address).toContain("position=G")
  expect(within(screen.getByRole("region", { name: "Points" })).getByRole("link", { name: /Full list/ }).getAttribute("href")).toBe("/players?view=overview&sort=PTS&position=G")
})

it("has the leaders in every stat of a category, and asks only for the open one", async () => {
  open("/leaders/players")
  const board = (name: string) => screen.getByRole("region", { name })
  await waitFor(() => expect(board("Points").textContent).toContain("Bo Berg"))
  expect(screen.getByRole("tab", { name: "Highlights", selected: true })).toBeTruthy()
  expect(fake.asked.some((u) => u.includes("PASSES_MADE"))).toBe(false)
  await userEvent.click(screen.getByRole("button", { name: "Centers" }))
  await userEvent.click(screen.getByRole("tab", { name: "Playmaking" }))
  expect(address).toBe("/leaders/players?position=C&view=playmaking")
  await waitFor(() => expect(board("Passes").textContent).toContain("Bo Berg50.0"))
  expect(screen.getByRole("heading", { level: 2, name: "Touches, per game" })).toBeTruthy()
  expect(within(board("TOV")).getByRole("link", { name: /Full list/ }).getAttribute("href")).toBe("/players?view=playmaking&sort=TOV&position=C")
  await userEvent.click(screen.getByRole("button", { name: "All" }))
  await waitFor(() => expect(board("TOV").textContent).toMatch(/Bo Berg1\.0.*Ann Čapek3\.0/)) // the fewest lead
  await userEvent.click(screen.getByRole("tab", { name: "Highlights" }))
  expect(address).toBe("/leaders/players")
})

it("keeps the category from players to teams when both have it", async () => {
  open("/leaders/players?view=defense")
  const teams = () => within(screen.getByRole("navigation", { name: "Leaders of" })).getByRole("link", { name: "Teams" })
  await waitFor(() => expect(teams().getAttribute("href")).toBe("/leaders/teams?view=defense"))
  await userEvent.click(teams())
  await waitFor(() => expect(screen.getByRole("region", { name: "Rim FG%" }).textContent).toMatch(/Team 1.*60\.0%.*Team 2.*70\.0%/))
  await userEvent.click(screen.getByRole("tab", { name: "Strength" }))
  expect(within(screen.getByRole("navigation", { name: "Leaders of" })).getByRole("link", { name: "Players" }).getAttribute("href")).toBe("/leaders/players")
})

it("shows the highlights when the address has a category that does not exist", async () => {
  open("/leaders/players?view=nonsense")
  await waitFor(() => expect(screen.getByRole("region", { name: "Points" })).toBeTruthy())
  expect(screen.getByRole("tab", { name: "Highlights", selected: true })).toBeTruthy()
})

it("keeps the numbers chosen among the leaders in the link to the full list", async () => {
  open("/leaders?mode=36")
  const points = await screen.findByRole("region", { name: "Points" })
  expect(within(points).getByRole("link", { name: /Full list/ }).getAttribute("href")).toBe("/players?view=overview&sort=PTS&mode=36")
})

it("hides players who can't win awards among the leaders, also in the full list", async () => {
  open("/leaders/players")
  const points = () => screen.getByRole("region", { name: "Points" })
  await waitFor(() => expect(points().textContent).toContain("Bo Berg"))
  await userEvent.click(screen.getByLabelText("Award eligible only"))
  await waitFor(() => expect(points().textContent).toContain("Ann Čapek"))
  expect(address).toBe("/leaders/players?awards=1")
  expect(within(points()).getByRole("link", { name: /Full list/ }).getAttribute("href")).toBe("/players?view=overview&sort=PTS&awards=1")
})

it("shows both conferences", async () => {
  open("/standings")
  const east = await screen.findByRole("region", { name: "Eastern Conference standings" })
  expect(within(east).getAllByRole("rowheader")).toHaveLength(1)
  await waitFor(() => expect(cells(/Team 1/)).toEqual(["9", "6", ".600", "–", "5-2", "4-4", "6-4", "W 2", "+4.2"]))
})

it.each([["/players/999", "This player has not played this season."], ["/players/abc", "This player has not played this season."], ["/teams/999", "There is no team here."], ["/nope", "Page not found"]])(
  "explains that %s does not exist", async (path, text) => {
    open(path)
    expect(await screen.findByText(text, {}, { timeout: 5000 })).toBeTruthy()
  })

it("remembers the theme", async () => {
  document.documentElement.dataset.theme = "dark"
  open("/standings")
  await userEvent.click(screen.getByRole("button", { name: "Light theme" }))
  expect([document.documentElement.dataset.theme, localStorage.getItem("theme")]).toEqual(["light", "light"])
  const button = screen.getByRole("button", { name: "Dark theme" }) // an icon and a word
  expect([button.querySelectorAll("svg").length, button.textContent]).toEqual([1, "Dark theme"])
})

it("shows the share of games won in the standings", async () => {
  open("/standings")
  const row = (await screen.findAllByRole("row", { name: /T1/ }))[0]
  expect(within(row).getAllByRole("cell")[2].textContent).toBe(".600")
})

it("opens what is searched for when Enter is pressed before the answer is there", async () => {
  open("/standings")
  await userEvent.type(screen.getByRole("combobox"), "ann{Enter}")
  await waitFor(() => expect(address).toBe("/players/11"))
})

it("does not open anything when the text was changed after Enter", async () => {
  open("/standings")
  const search = screen.getByRole("combobox")
  await userEvent.click(search)
  // All at once, because an answer that arrives before the change does open the player.
  fireEvent.change(search, { target: { value: "ann" } })
  fireEvent.keyDown(search, { key: "Enter" })
  fireEvent.change(search, { target: { value: "bo" } })
  await screen.findByRole("option", { name: /Bo Berg/ })
  await new Promise((done) => setTimeout(done, 100)) // it would open right after it is shown
  expect(address).toBe("/standings")
  expect(screen.getByRole("option", { name: /Bo Berg/ })).toBeTruthy()
})

it.each(["steals", "Win Shares", "usage", "true shooting", "tier", "net rating", "blocks", "PPP", "games behind", "+/−"])("finds %s in the glossary", async (text) => {
  open("/glossary")
  await userEvent.type(screen.getByLabelText("Find a stat"), text)
  expect(screen.queryByText(/No stat matches/)).toBeNull()
  expect(screen.getAllByRole("term").length).toBeLessThan(30)
})

it("shows the plain stat when its everyday name is searched for, and which way is good", async () => {
  open("/glossary")
  await userEvent.type(screen.getByLabelText("Find a stat"), "STEALS")
  expect(screen.getAllByRole("term").map((t) => t.textContent)).toContain("STL")
  await userEvent.clear(screen.getByLabelText("Find a stat"))
  await userEvent.type(screen.getByLabelText("Find a stat"), "turnovers per")
  expect(screen.getAllByText(/Lower is better/).length).toBeGreaterThan(0)
})

it("opens what is typed now, not what was found before", async () => {
  open("/standings")
  const search = screen.getByRole("combobox")
  await userEvent.type(search, "ann")
  await screen.findByRole("option", { name: /Ann Čapek/ })
  fireEvent.change(search, { target: { value: "bo" } })
  fireEvent.keyDown(search, { key: "Enter" })
  await waitFor(() => expect(address).toBe("/players/12"))
  await screen.findByRole("heading", { level: 1, name: "Bo Berg" })
  await screen.findByText("40th pick in 2022")
})

it("opens the player from the badge on the front page too", async () => {
  open("/")
  const scorers = (await screen.findByRole("heading", { name: /Points per game/ })).closest("section")!
  await userEvent.click(await within(scorers).findByTitle(/^S tier/))
  expect(address).toBe("/players/11")
})

it("shows a game whose American date is after the week, but which is on its last day here", async () => {
  fake.extraGames = [game(addDays(today, 7), { start: `${addDays(today, 6)}T12:00:00Z`, home: side(8) })]
  open("/schedule")
  expect(await screen.findByRole("link", { name: "Team 8" })).toBeTruthy()
})

it("puts a player called exactly this before a team that only starts with it", async () => {
  open("/standings")
  await userEvent.type(screen.getByRole("combobox"), "king{Enter}")
  await waitFor(() => expect(address).toBe("/players/11"))
})

it("says why a player has no rating, and that some have not played", async () => {
  open("/players/13")
  expect(await screen.findByText("Too few minutes to be ranked")).toBeTruthy()
  expect(screen.getByText("No games this season")).toBeTruthy()
})

it.each([["plus minus", "+/−"], ["box plus minus", "BPM"], ["last 10", "L10"]])("finds %s in the glossary as %s", async (text, stat) => {
  open("/glossary")
  await userEvent.type(screen.getByLabelText("Find a stat"), text)
  expect(screen.getAllByRole("term").map((t) => t.textContent)).toContain(stat)
})

/** The links with this text, and where they lead. */
const leadsTo = async (name: string) => [...new Set((await screen.findAllByRole("link", { name })).map((l) => l.getAttribute("href")))]

it.each([
  ["/", ["Ann Čapek", "/players/11"], ["Team 2", "/teams/2"]], ["/players", ["Ann Čapek", "/players/11"], ["T1", "/teams/1"]],
  ["/teams", ["Team 1", "/teams/1"], ["T1", "/teams/1"]], ["/leaders/players", ["Bo Berg", "/players/12"], ["T2", "/teams/2"]],
  ["/compare/players?ids=11", ["Ann Čapek", "/players/11"], ["T1", "/teams/1"]], ["/compare/teams?ids=1,2", ["Team 2", "/teams/2"], ["T2", "/teams/2"]],
  ["/standings", ["Team 1", "/teams/1"], ["T1", "/teams/1"]], [`/schedule?day=${today}`, ["Team 1", "/teams/1"], ["T2", "/teams/2"]],
  ["/players/11", ["T1", "/teams/1"], ["T2", "/teams/2"]], ["/teams/1", ["Ann Čapek", "/players/11"], ["B. Berg", "/players/12"], ["T2", "/teams/2"]],
] as [string, ...[string, string][]][])("leads from every name on %s to the player or team", async (page, ...links) => {
  open(page)
  for (const [name, to] of links) expect(await leadsTo(name)).toEqual([to])
})

it.each(["/", "/players", "/leaders/players", "/compare/players?ids=11,12", "/teams/1", `/schedule?day=${addDays(today, -1)}`, `/games/g-${addDays(today, -1)}`])("writes the names of players in bold on %s", async (page) => {
  open(page)
  await screen.findAllByRole("link", { name: /Čapek/ })
  const players = screen.getAllByRole("link").filter((l) => /^\/players\/\d+$/.test(l.getAttribute("href")!) && /[a-z]{2}/.test(l.textContent!))
  expect(players.length).toBeGreaterThan(0)
  for (const link of players) expect(link.className.split(" "), link.textContent!).toContain("font-bold")
  expect(players.filter((l) => /font-(medium|normal|semibold)/.test(l.className))).toEqual([])
})

it("shows two weeks of a team's schedule, and two more for every click", async () => {
  fake.noGames = true
  fake.extraGames = [1, 14, 15, 40, 53, 54].map((n) => game(addDays(today, n)))
  open("/teams/1")
  const schedule = within(await screen.findByRole("region", { name: "Schedule" }))
  const days = () => schedule.getAllByRole("row").slice(1).map((r) => r.querySelector("a")!.getAttribute("href")!.replace("/games/g-", ""))
  const more = () => userEvent.click(screen.getByRole("button", { name: "Show more games" }))
  const after = (...n: number[]) => n.map((d) => addDays(today, d))
  expect(days()).toEqual(after(1, 14))
  await more()
  expect(days()).toEqual(after(1, 14, 15))
  await more() // a break without games is skipped
  expect(days()).toEqual(after(1, 14, 15, 40, 53))
  await more()
  expect(days()).toEqual(after(1, 14, 15, 40, 53, 54))
  expect(screen.queryByRole("button", { name: "Show more games" })).toBeNull()
})

it("shows a team that is not known as plain text", async () => {
  open("/players/11")
  const log = within(await screen.findByRole("region", { name: "Game log" }))
  await log.findAllByRole("link", { name: "T1" })
  expect(log.getByRole("row", { name: /T1 @ T3/ })).toBeTruthy()
  expect(screen.queryByRole("link", { name: "T3" })).toBeNull()
})

it("says on the lines in the standings where the play-in starts and ends", async () => {
  fake.ranks = [5, 6, 7, 10, 11, 12]
  open("/standings")
  const east = await screen.findByRole("region", { name: "Eastern Conference standings" })
  const rows = within(east).getAllByRole("row").slice(1).map((r) => r.textContent!)
  expect(rows.map((r) => r.match(/^\d+(?=T)/)?.[0] ?? r)).toEqual(["5", "6", "Play-in", "7", "10", "Out of the playoffs", "11", "12"])
  expect(screen.queryByText(/top six/)).toBeNull()
})

it.each(["/players/11", "/teams/1"])("shows the place in the league in the tables of %s", async (path) => {
  open(path)
  const places = async (table: string) => within(await screen.findByRole("region", { name: table })).getAllByRole("row").slice(1)
    .map((r) => within(r).getAllByRole("cell").map((c) => c.textContent).find((t) => /\/\d+$/.test(t!)))
  expect(await places("Shot zones")).toEqual(["1st/30", undefined, "1st/30", undefined, undefined]) // no shots, no place
  expect(await places("Play types")).toEqual(["21st/213"])
  expect(await places("On and off court")).toEqual([undefined])
})

it("colors wins green and losses red in the game log", async () => {
  open("/players/11")
  const log = within(await screen.findByRole("region", { name: "Game log" }))
  for (const text of ["W", "+12"]) expect(log.getByText(text).className).toContain("text-good")
  for (const text of ["L", "−8"]) expect(log.getByText(text).className).toContain("text-bad")
})

it("shows a finished game on one line with who scored the most for both teams", async () => {
  open(`/schedule?day=${addDays(today, -1)}`)
  const [finished, next] = await screen.findAllByRole("article")
  expect(finished.textContent).toMatch(/^Final\/OTT2Team 299–101T1Team 1/)
  const tops = within(finished).getAllByTitle(/^Most points/).map((e) => e.parentElement!.textContent)
  expect(tops).toEqual(["T2Bo Berg, Cy Young24 pts", "T1Ann Čapek31 pts"])
  expect(within(finished).getAllByTitle(/^Most points/)[0].title).toMatch(/: Bo Berg, Cy Young$/) // when there is no room for both
  expect(within(finished).getByRole("link", { name: "Ann Čapek" }).getAttribute("href")).toBe("/players/11")
  expect(within(next).queryAllByTitle(/^Most points/)).toEqual([])
  expect(next.textContent).toContain("@")
  expect(next.textContent).toContain("Arena, City")
})

it("still finds the schedule at its old address, on the same day", async () => {
  open(`/games?day=${today}`)
  expect(await screen.findByRole("heading", { level: 1, name: "Schedule" })).toBeTruthy()
  expect(address).toBe(`/schedule?day=${today}`)
})

it("shows who a team is, how good, and its record at the top of its page", async () => {
  open("/teams/1")
  const card = (await screen.findByRole("heading", { level: 1, name: "Team 1" })).closest("header")!
  expect(card.textContent).toContain("9-6•2nd in the East")
  expect([...card.querySelectorAll("dl:last-child dt")].map((e) => `${e.textContent} ${e.nextElementSibling!.textContent}`))
    .toEqual(["Division Atlantic", "Home 5-2", "Road 4-4", "Last ten 6-4", "Streak W 2"])
  expect(within(card).getByRole("link", { name: "Compare" }).getAttribute("href")).toBe("/compare/teams?ids=1")
})

it("splits the name of a team in city and nickname", () => {
  expect(["Portland Trail Blazers", "Golden State Warriors", "Heat", null].map(teamName))
    .toEqual([["Portland", "Trail Blazers"], ["Golden State", "Warriors"], ["", "Heat"], ["", ""]])
})

it.each(["/teams/1", "/players/11"])("shows the last games in short on %s, with the winner's points first", async (page) => {
  open(page)
  const lines = within(await screen.findByRole("region", { name: "Recent games" })).getAllByRole("listitem")
  expect(lines.map((l) => [...l.children].map((c) => c.textContent).join(" "))).toEqual(["vs T2 W 113-104", "@ T3 L 98-90"])
  await waitFor(() => expect(within(lines[0]).getByRole("link", { name: "T2" }).getAttribute("href")).toBe("/teams/2"))
})

it.each(["/teams/1", "/players/11"])("gives the numbers on %s the whole width while no score is known", async (page) => {
  fake.noScores = true
  open(page)
  await screen.findByRole("region", { name: "Game log" })
  expect(screen.queryByRole("region", { name: "Recent games" })).toBeNull()
  expect(document.querySelector('[class*="232px"]')).toBeNull()
})

it("shows more of the schedule with a button, skips days without games, and stops at the last game", async () => {
  fake.extraGames = [game(addDays(today, 20), { id: "a" }), game(addDays(today, 27), { id: "b" })]
  open(`/schedule?day=${today}`)
  const day = (n: number) => screen.queryByRole("heading", { level: 2, name: new RegExp(showDay(addDays(today, n), { weekday: "long", month: "long", day: "numeric" })) })
  const button = await screen.findByRole("button", { name: "Show more games" })
  await waitFor(() => expect(day(2)).toBeTruthy())
  expect([day(20), day(27)]).toEqual([null, null])
  await userEvent.click(button)
  await waitFor(() => expect(day(20)).toBeTruthy())
  expect([!!day(2), day(27)]).toEqual([true, null]) // what was there stays
  await userEvent.click(button)
  await waitFor(() => expect(day(27)).toBeTruthy())
  await waitFor(() => expect(screen.queryByRole("button", { name: "Show more games" })).toBeNull())
})

it("has an address to write to at the bottom of the page", async () => {
  open("/ratings")
  const footer = within(await screen.findByRole("contentinfo"))
  expect(footer.getByRole("link", { name: "thestatsmerchant.contact@gmail.com" }).getAttribute("href")).toBe("mailto:thestatsmerchant.contact@gmail.com")
  expect(footer.queryByText(/Statistics come from/)).toBeNull()
})
