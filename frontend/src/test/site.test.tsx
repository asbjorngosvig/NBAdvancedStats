import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, useLocation } from "react-router"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import { App } from "../App"
import { glossary } from "../pages/GlossaryPage"
import { shortNames } from "../pages/ComparePage"
import { gameState } from "../components/GamesBar"
import { clearAnswers, type Game } from "../lib/api"
import { addDays, gameDay, localDay, showDay } from "../lib/dates"

const today = gameDay()
const side = (id: number, score: number | null = null) => ({ id, team: `T${id}`, name: `Team ${id}`, score, wins: 9, losses: 6 })
const game = (date: string, changes: Partial<Game> = {}): Game => ({
  id: `g-${date}`, type: "Regular Season", date, start: `${addDays(date, 1)}T00:00:00Z`, status: "scheduled", status_text: "7:00 pm ET",
  label: null, sub_label: null, series: null, if_necessary: false, arena: "Arena", city: "City", neutral: false, national_tv: null,
  home: side(1), away: side(2), ...changes,
})
const GAMES = [
  game(addDays(today, -1), { status: "final", status_text: "Final/OT", home: side(1, 101), away: side(2, 99) }),
  game(addDays(today, 2)),
]
const stat = (value: number, percentile: number | null) => ({ value, rank: percentile == null ? null : 1, of: 30, percentile })
const PLAYERS = [
  { id: 11, name: "Ann Čapek", team_id: 1, team: "T1", position: "G", PTS_PG: 20, PTS_PER36: 21, TOV_PG: 3, PTS: 917, BPM: 5, RATING: 91.6, GP: 30, FG3_PCT: 0.4, percentiles: { PTS_PG: 100, TOV_PG: 0, BPM: 98, GP: 60, FG3_PCT: 70 } },
  { id: 12, name: "Bo Berg", team_id: 2, team: "T2", position: "C", PTS_PG: 30, PTS_PER36: 19, TOV_PG: 1, BPM: null, FG3_PCT: 1, percentiles: { PTS_PG: 50, TOV_PG: 100 } },
]
const EXTRA = [{ id: 12, name: "Bo Berg", team_id: 2, team: "T2", PASSES_MADE: 50, percentiles: { PASSES_MADE: 90 } }] // 11 is not in it
let asked: string[] = []
let down = false
let extraGames: Game[] = []
let broken = /^$/ // addresses that fail

function answer(url: string): unknown {
  const { pathname: path, searchParams: q } = new URL(url, "http://site")
  const season = { season: "2026-27", season_type: "Regular Season" }
  switch (path) {
    case "/api/schedule": {
      const rows = [...GAMES, ...extraGames].filter((g) => g.date >= q.get("start")! && g.date <= q.get("end")! && (!q.get("status") || g.status === q.get("status")))
        .sort((a, b) => a.start!.localeCompare(b.start!))
      return { season: "2026-27", total: rows.length, rows }
    }
    case "/api/status": return { seasons: [{ ...season, games: 452, updated_at: "2026-12-25T17:00:00Z" }] }
    case "/api/players": {
      const rows = q.get("group") && q.get("group") !== "calculated" ? EXTRA : PLAYERS
      return { ...season, rows: rows.filter((r) => !q.get("position") || ("position" in r && r.position === q.get("position"))) }
    }
    case "/api/teams": if (q.get("group") === "track_defense") return { ...season, rows: [1, 2].map((id) => ({ ...side(id), DEF_RIM_FG_PCT: 0.5 + id / 10, percentiles: { DEF_RIM_FG_PCT: 100 * (2 - id) } })) }
      return { ...season, rows: [{ ...side(1), NETRTG: 4.2, DRTG: 115, W: 9 }, { ...side(2), NETRTG: -3, DRTG: 105, W: 6 }] }
    case "/api/standings": return { rows: ["East", "West"].map((conference, i) => ({ ...side(i + 1), conference, division: "D",
      conference_rank: 1, record: "9-6", home: "5-2", road: "4-4", last_10: "6-4", streak: "W 2", games_back: 0 })) }
    case "/api/search": return { teams: [], players: PLAYERS.filter((p) => p.name.toLowerCase().includes(q.get("q")!)) }
    case "/api/players/11": return { ...PLAYERS[0], teams_this_season: ["T3", "T1"], age: 25, number: "7", height: "6-8", weight: "230",
      college: "None", country: "Denmark", qualified: true, draft: { year: 2020, round: 1, pick: 3 },
      stats: { GP: stat(30, 60), PTS_PG: stat(20, 97), TOV_PG: stat(3, 3), BPM: stat(5, null), RATING: stat(91.6, 98), FG3_PCT: stat(0.4, 70), BLK_PG: stat(1, null) } }
    case "/api/players/12": return { ...PLAYERS[1], teams_this_season: ["T2"], stats: { GP: stat(17, 20), PTS_PG: stat(30, 99), TOV_PG: stat(1, 100), BPM: stat(5, 60), FG3_PCT: stat(0.35, 40) } }
    case "/api/players/13": return { ...PLAYERS[1], id: 13, name: "Cy Dahl", teams_this_season: ["T2"], stats: { FG3_PCT: stat(1, null), BLK_PG: stat(2, null) } }
    case "/api/teams/2": return { ...side(2), standing: null, stats: { NETRTG: stat(-3, 20) } }
    case "/api/teams/1": return { ...side(1), standing: { conference: "East", conference_rank: 2, record: "9-6", home: "5-2", road: "4-4", last_10: "6-4", streak: "W 2" },
      stats: { NETRTG: stat(4.2, 80) } }
    case "/api/players/11/games": case "/api/teams/1/games": return { rows: [
      { GAME_ID: "2", GAME_DATE: "2026-12-23", MATCHUP: "T1 vs. T2", WL: "W", PTS: 31, MIN: 30, FGM: 10, FGA: 20, PLUS_MINUS: 12 },
      { GAME_ID: "1", GAME_DATE: "2026-12-21", MATCHUP: "T1 @ T3", WL: "L", PTS: 10, MIN: 30, FGM: 4, FGA: 20, PLUS_MINUS: -8 }] }
    case "/api/players/11/play-types": case "/api/teams/1/play-types": return { rows: [
      { PLAY_TYPE: "PRBallHandler", TYPE_GROUPING: "offensive", TEAM_ID: 1, PERCENTILE: 0.9, POSS: 5, POSS_PCT: 0.4, PPP: 1.02, EFG_PCT: 0.5 },
      { PLAY_TYPE: "Postup", TYPE_GROUPING: "defensive", TEAM_ID: 1, PERCENTILE: 0.1, POSS: 5, POSS_PCT: 0.4, PPP: 0.9, EFG_PCT: 0.5 }] }
    case "/api/players/11/on-off": case "/api/teams/1/on-off": return { rows: [{ team_id: 1, team: "T1", player_id: 11, name: "Ann Čapek",
      on: { MIN: 500, NET_RATING: 6 }, off: null, net_difference: null }] }
    case "/api/players/11/stats/shot_zones": case "/api/teams/1/stats/shot_zones": return { stats: {
      RESTRICTED_AREA_FGM: stat(30, 50), RESTRICTED_AREA_FGA: stat(60, 50), RESTRICTED_AREA_FG_PCT: stat(0.5, 50),
      MID_RANGE_FGM: stat(5, 50), MID_RANGE_FGA: stat(20, 50), MID_RANGE_FG_PCT: stat(0.25, 10) } }
    case "/api/teams/1/lineups": return { rows: [{ GROUP_ID: "a", GROUP_NAME: "A. Čapek - B. Berg", MIN: 44, OFF_RATING: 110, DEF_RATING: 100, NET_RATING: 10 }] }
  }
  return undefined
}

let address = ""
function Address() {
  const { pathname, search } = useLocation()
  address = pathname + search
  return null
}
const open = (path: string) => render(<MemoryRouter initialEntries={[path]}><App /><Address /></MemoryRouter>)
const names = () => within(screen.getByRole("region", { name: /stats$/ })).getAllByRole("rowheader").map((r) => within(r).getByRole("link").textContent)
const cells = (name: RegExp) => within(screen.getByRole("row", { name })).getAllByRole("cell").map((c) => c.textContent)

// The charts are slow to load the first time, which should not count as part of a test.
beforeAll(() => import("../pages/PlayerPage"), 60_000)

beforeEach(() => {
  clearAnswers()
  asked = []
  down = false
  extraGames = []
  broken = /^$/
  window.scrollTo = () => {}
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url)
    if (url.endsWith("abc")) return new Response("{}", { status: 422 })
    const fails = down || broken.test(url)
    const body = fails ? undefined : answer(url)
    return new Response(JSON.stringify(body ?? {}), { status: fails ? 503 : body ? 200 : 404 })
  })
})
afterEach(cleanup)

it("sorts the player table, with the best first and missing values last", async () => {
  open("/players")
  await waitFor(() => expect(names()).toEqual(["Bo Berg", "Ann Čapek"])) // points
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

it("shows the best in several parts of the game on the front page, and the standings", async () => {
  open("/")
  const scorers = (await screen.findByRole("heading", { name: /Top scorers/ })).closest("section")!
  await waitFor(() => expect(within(scorers).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["T2Bo Berg–30.0", "T1Ann ČapekS+20.0"]))
  const cards = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent!.replace(" ›", ""))
  expect(cards).toEqual(["Best on offense", "Best on defense", "Top scorers", "Top playmakers", "Top rebounders", "Most efficient scorers", "Best teams", "Standings"])
  const links = ["Best on offense", "Best on defense", "Top scorers", "Top playmakers", "Top rebounders", "Most efficient scorers"]
    .map((name) => screen.getByRole("link", { name }).getAttribute("href")!.replace("/players?", ""))
  expect(links).toEqual(["view=impact&sort=OBPM", "view=impact&sort=DBPM", "view=overview&sort=PTS", "view=playmaking&sort=AST", "view=rebounding&sort=REB", "view=shooting&sort=TS_PCT"])
  expect(screen.getByTitle("Points saved on defense per 100 possessions compared to an average player").textContent).toBe("DBPM")
  expect(await screen.findByRole("link", { name: /1 T1 Team 1 9-6/ })).toBeTruthy()
  await userEvent.click(screen.getByRole("tab", { name: "West" }))
  expect(screen.getByRole("link", { name: /1 T2 Team 2 9-6/ })).toBeTruthy()
  expect(asked.filter((u) => u.startsWith("/api/players"))).toEqual([expect.stringContaining("qualified=true")]) // one request for all
})

it("gives a tier only to players who have a rating, and shows whole totals", async () => {
  open("/players?mode=total&sort=BPM")
  await waitFor(() => expect(names()).toHaveLength(2))
  expect([cells(/Ann/)[0], cells(/Bo Berg/)[0]]).toEqual(["S+", "–"])
  expect(cells(/Ann/).slice(1, 5)).toEqual(["92", "30", "–", "917"])
})

it("features the best in the chosen stat, or the last when sorted the other way", async () => {
  open("/players")
  expect((await screen.findByRole("link", { name: /Best in PTS/ })).textContent).toContain("Bo Berg30.0")
  await userEvent.click(screen.getByRole("button", { name: /^PTS/ }))
  expect(screen.getByRole("link", { name: /Last in PTS/ }).textContent).toContain("Ann Čapek20.0")
  await userEvent.click(screen.getByRole("button", { name: /^TOV/ }))
  expect(screen.getByRole("link", { name: /Best in TOV/ }).textContent).toContain("Bo Berg1.0")
})

it("puts players with too few shots last, and does not feature them", async () => {
  open("/players?view=shooting&sort=FG3_PCT")
  await waitFor(() => expect(names()).toEqual(["Ann Čapek", "Bo Berg"])) // Bo made 1 of 1, which is too few to be ranked
  expect(screen.getByRole("link", { name: /Best in 3P%/ }).textContent).toContain("Ann Čapek40.0%")
  expect(screen.getByTitle(/^3P% 100.0%, not ranked: too few minutes or shots/)).toBeTruthy()
  await userEvent.click(screen.getByRole("button", { name: /^3P%/ })) // worst first
  expect(names()).toEqual(["Ann Čapek", "Bo Berg"])
  cleanup()
  open("/players?sort=GP")
  expect((await screen.findByRole("link", { name: /Highest GP/ })).textContent).toContain("Ann Čapek")
})

it.each(["/teams/1", "/players/11", "/standings"])("explains every column of %s", async (path) => {
  open(path)
  await screen.findAllByRole("columnheader", { name: path === "/standings" ? "GB" : "Diff" })
  const silent = screen.getAllByRole("columnheader").filter((h) => !h.title).map((h) => h.textContent)
  expect([...new Set(silent)].filter((name) => !["Player", "Players", "Team", "Date", "Day"].includes(name!))).toEqual([])
})

it("features a team in every percentage, since all teams take enough shots", async () => {
  open("/teams?view=defense&sort=DEF_RIM_FG_PCT")
  expect((await screen.findByRole("link", { name: /Best in Rim FG%/ })).textContent).toContain("Team 160.0%")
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
  const table = asked.find((u) => u.startsWith("/api/players?group=calculated"))!
  expect(table).toContain("PTS_PER36")
  expect(table).toContain("team_id=1&position=G")
  expect(table).not.toContain("qualified")
})

it("ignores nonsense in the address", async () => {
  open("/players?view=nope&mode=nope&sort=nope&position=X&team=abc")
  await waitFor(() => expect(names()).toHaveLength(2))
  expect(asked.some((u) => u.includes("nope") || u.includes("abc") || u.includes("position"))).toBe(false)
})

it("joins groups of stats, and keeps players who are missing from one", async () => {
  open("/players?view=playmaking&sort=PASSES_MADE")
  await waitFor(() => expect(names()).toEqual(["Bo Berg", "Ann Čapek"]))
  const passes = screen.getAllByTitle(/Passes made to teammates/).filter((c) => c.tagName === "TD").map((c) => c.title)
  expect(passes).toEqual(["Passes 50.0, 90th percentile\nPasses made to teammates", "Passes –\nPasses made to teammates"])
})

it("filters by name without accents, and shows percentiles on request", async () => {
  open("/players")
  await waitFor(() => expect(names()).toHaveLength(2))
  await userEvent.click(screen.getByLabelText("Show percentiles"))
  expect(cells(/Ann/)[4]).toBe("20.0100")
  await userEvent.type(screen.getByLabelText("Filter by name"), "capek")
  expect(names()).toEqual(["Ann Čapek"])
  await userEvent.type(screen.getByLabelText("Filter by name"), "zzz")
  expect(screen.getByText(/Nobody matches/)).toBeTruthy()
})

it("says so when the stats cannot be loaded, and can try again", async () => {
  down = true
  open("/players")
  const again = await screen.findByRole("button", { name: "Try again" })
  await userEvent.click(gamesBar().getByRole("button", { name: label(today) }))
  expect(screen.getByText("The schedule is not available right now")).toBeTruthy()
  down = false
  await userEvent.click(gamesBar().getByRole("button", { name: "Try again" }))
  await waitFor(() => expect(document.activeElement?.getAttribute("data-day")).toBe(today)) // the button is gone
  expect(await gamesBar().findByText("No games on this day")).toBeTruthy()
  await userEvent.click(again)
  await waitFor(() => expect(names()).toHaveLength(2))
})

const label = (day: string) => new RegExp(new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }))
const gamesBar = () => within(screen.getByRole("region", { name: "Games by day" }))

it("unfolds the scores of a day in the bar", async () => {
  open("/players")
  const bar = gamesBar()
  const yesterday = await bar.findByRole("button", { name: new RegExp(`${label(addDays(today, -1)).source}, 1 game$`) })
  expect(bar.queryByRole("group", { name: "Scores" })).toBeNull() // folded until asked for
  await userEvent.click(yesterday)
  expect(bar.getByRole("link", { name: /T2 99 Final\/OT 101 T1/ }).getAttribute("href")).toBe(`/games?day=${addDays(today, -1)}`)
  await userEvent.click(yesterday)
  expect(bar.queryByRole("group", { name: "Scores" })).toBeNull()
  await userEvent.click(bar.getByRole("button", { name: label(today) }))
  expect(bar.getByText("No games on this day")).toBeTruthy()
  await userEvent.keyboard("{Escape}")
  expect(bar.queryByRole("group", { name: "Scores" })).toBeNull()
  await userEvent.click(yesterday)
  await userEvent.click(screen.getByRole("link", { name: "Standings" }))
  expect(bar.queryByRole("group", { name: "Scores" })).toBeNull()
})

it("closes the scores on a click elsewhere, and when another page opens", async () => {
  open("/players")
  const bar = gamesBar(), scores = () => bar.queryByRole("group", { name: "Scores" })
  await userEvent.click(bar.getByRole("button", { name: label(today) }))
  await userEvent.click(bar.getByText("No games on this day"))
  expect(scores()).toBeTruthy()
  await userEvent.click(await screen.findByRole("heading", { level: 1 }))
  expect(scores()).toBeNull()
  await userEvent.click(bar.getByRole("button", { name: label(today) }))
  screen.getByRole("link", { name: "Standings" }).focus()
  await userEvent.keyboard("{Enter}")
  expect(address).toBe("/standings")
  expect(scores()).toBeNull()
})

it("can be used with the keyboard", async () => {
  open("/players")
  const bar = gamesBar(), yesterday = addDays(today, -1)
  const button = await bar.findByRole("button", { name: new RegExp(`${label(yesterday).source}, 1 game$`) })
  button.focus()
  await userEvent.keyboard("{Enter}")
  await userEvent.tab()
  expect(document.activeElement?.getAttribute("href")).toBe(`/games?day=${yesterday}`) // the scores come right after the day
  await userEvent.keyboard("{Escape}")
  expect(document.activeElement).toBe(button)

  const month = bar.getByRole("button", { name: /^Calendar/ })
  month.focus()
  await userEvent.keyboard("{Enter}")
  await userEvent.tab()
  await userEvent.keyboard("{Escape}")
  expect(document.activeElement).toBe(month)
  await userEvent.keyboard("{Enter}")
  within(bar.getByRole("dialog")).getByRole("button", { name: "Today" }).focus()
  await userEvent.keyboard("{Enter}")
  expect(document.activeElement).toBe(bar.getByRole("button", { name: label(today) }))
})

it("opens the calendar on the month in view", async () => {
  open("/players")
  const bar = gamesBar()
  for (let i = 0; i < 8; i++) await userEvent.click(bar.getByRole("button", { name: "Later days" }))
  const month = bar.getByRole("button", { name: /^Calendar, now/ })
  await userEvent.click(month)
  expect(within(bar.getByRole("dialog")).getByText(month.getAttribute("aria-label")!.replace("Calendar, now ", ""))).toBeTruthy()
})

it("marks postponed games as neither played nor coming", async () => {
  extraGames = [game(today, { id: "p", status: "postponed" }), game(today, { id: "s" })]
  open("/players")
  const day = await gamesBar().findByRole("button", { name: new RegExp(`${label(today).source}, 2 games$`) })
  expect([...day.querySelectorAll<HTMLElement>("[style]")].map((m) => m.style.background)).toEqual(["var(--soft)", "var(--accent)"])
})

it("moves the bar through the season, and chooses a day in the calendar", async () => {
  open("/players")
  const bar = gamesBar()
  await userEvent.click(bar.getByRole("button", { name: "Later days" }))
  expect(bar.getByRole("button", { name: label(addDays(today, 8)) })).toBeTruthy()
  expect(bar.queryByRole("button", { name: label(today) })).toBeNull()
  await userEvent.click(bar.getByRole("button", { name: "Earlier days" }))
  expect(bar.getByRole("button", { name: label(today) })).toBeTruthy()
  await userEvent.click(bar.getByRole("button", { name: "Later days" }))

  await userEvent.click(bar.getByRole("button", { name: /^Calendar/ }))
  const calendar = within(bar.getByRole("dialog"))
  await userEvent.click(calendar.getByRole("button", { name: "Next month" }))
  await userEvent.click(calendar.getByRole("button", { name: "Previous month" }))
  await userEvent.click(calendar.getByRole("button", { name: "Today" }))
  expect(bar.queryByRole("dialog")).toBeNull()
  expect(await bar.findByText("No games on this day")).toBeTruthy()
  expect(bar.getByRole("button", { name: label(today) }).getAttribute("aria-pressed")).toBe("true")
})

it("says in the bar what is played now, or else what is next", async () => {
  const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString()
  const shown = async (name: RegExp) => {
    cleanup()
    clearAnswers()
    open("/players")
    return (await gamesBar().findByRole("link", { name })).textContent
  }
  extraGames = [game(today, { id: "later", start: inHours(2), home: side(5) }), game(today, { id: "soon", start: inHours(1), home: side(4) })]
  expect(await shown(/^Next game/)).toContain("T2 at T4")
  extraGames.push(game(today, { id: "now", start: inHours(-1) }))
  expect(await shown(/^In progress/)).toBe("In progressT2 at T1")
  extraGames.push(game(today, { id: "also now", start: inHours(-1) }))
  expect(await shown(/^In progress/)).toBe("In progress2 games")
})

it("shows today on the games page when no day is asked for, also after another day was chosen elsewhere", async () => {
  open("/players")
  await userEvent.click(gamesBar().getByRole("button", { name: label(addDays(today, -1)) }))
  await userEvent.click(screen.getByRole("link", { name: "Games" }))
  expect(address).toBe("/games")
  expect(gamesBar().getByRole("button", { name: label(today) }).getAttribute("aria-pressed")).toBe("true")
})

it("keeps the games page and the bar on the same day", async () => {
  const yesterday = addDays(today, -1)
  open(`/games?day=${yesterday}`)
  await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(2)) // the whole week
  expect(screen.getByRole("button", { name: label(yesterday) }).getAttribute("aria-pressed")).toBe("true")
  await userEvent.click(screen.getByRole("button", { name: label(today) }))
  expect(address).toBe(`/games?day=${today}`)
  expect(screen.queryByRole("group", { name: "Scores" })).toBeNull() // the page shows them
  await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(1))
})

it("does not call a game live long after it started", () => {
  const start = Date.parse("2026-12-25T17:00:00Z"), at = (hours: number) => start + hours * 3_600_000
  const g = game("2026-12-25", { start: "2026-12-25T17:00:00Z" })
  expect(gameState(g, at(-1))).toMatch(/\d/)
  expect(gameState(g, at(1))).toBe("In progress")
  expect(gameState({ ...g, status: "live" }, at(5))).toBe("Result to come")
  expect(gameState({ ...g, status: "final", status_text: "Final" }, at(5))).toBe("Final")
  expect(gameState({ ...g, status: "postponed" }, at(5))).toBe("Postponed")
  expect(gameState({ ...g, start: null }, at(5))).toBe("Time TBD")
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

it("shows a player", async () => {
  open("/players/11")
  await screen.findByRole("heading", { name: "Ann Čapek" }, { timeout: 5000 })
  for (const text of ["6′8″", "230 lb", "Denmark", "3rd pick in 2020", "Also played for T3 this season"]) expect(screen.getByText(text)).toBeTruthy()
  expect(screen.getAllByText("Not ranked").length).toBeGreaterThan(0)
  expect(await screen.findByText("Season average 20.5")).toBeTruthy()
  await userEvent.selectOptions(screen.getByLabelText("Stat in the chart"), "PLUS_MINUS")
  expect(screen.getByText("Season average 2.0")).toBeTruthy()
  expect(await screen.findByText("Pick and roll, ball handler")).toBeTruthy()
  expect(screen.queryByText("Post up")).toBeNull() // that one is on defense
  expect(cells(/At the rim/)).toEqual(["75.0", "30", "60", "50.0"])
  expect(cells(/Corner three/)).toEqual(["0.0", "–", "0", "–"])
  expect(cells(/^T1 500/)).toEqual(["500", "+6.0", "–", "–"])
  expect(cells(/Dec 21/).slice(0, 4)).toEqual(["T1 @ T3", "L", "30", "10"])
})

it("gives the bars the colour of their tier", async () => {
  open("/players/11")
  await screen.findByRole("heading", { name: "Ann Čapek" }, { timeout: 5000 })
  const bar = (title: RegExp) => screen.getAllByTitle(title).find((e) => e.tagName === "LI")!.querySelector<HTMLElement>(".grow-bar")!.style
  expect([bar(/^Points scored/).width, bar(/^Points scored/).background]).toEqual(["97%", "var(--tier-sp)"])
  expect([bar(/^Times the ball was lost/).width, bar(/^Times the ball was lost/).background]).toEqual(["3%", "var(--tier-d)"])
})

it.each(["/players/11", "/teams/1"])("says which parts of %s could not be loaded, and tries them again", async (path) => {
  broken = /\/(games|play-types|on-off|lineups|stats\/shot_zones)|team_id=1/
  open(path)
  const parts = path === "/teams/1" ? 7 : 4
  await waitFor(() => expect(screen.getAllByText(/This part could not be loaded/)).toHaveLength(parts), { timeout: 5000 })
  broken = /^$/
  for (const button of screen.getAllByRole("button", { name: "Try again" })) await userEvent.click(button)
  await waitFor(() => expect(screen.queryByText(/This part could not be loaded/)).toBeNull())
  expect(screen.getByRole("region", { name: "Game log" })).toBeTruthy()
})

it("shows a team", async () => {
  open("/teams/1")
  await screen.findByRole("heading", { name: "Team 1" })
  expect(screen.getByText("2nd in the East")).toBeTruthy()
  expect(await screen.findByText("A. Čapek, B. Berg")).toBeTruthy()
  expect(await screen.findByRole("region", { name: "Next games" })).toBeTruthy()
  expect(await screen.findByRole("region", { name: "Players" })).toBeTruthy()
})

it("shows the leaders, with a link to the full list", async () => {
  open("/leaders?mode=total")
  const points = () => screen.getByRole("region", { name: "Points" }) // asked for again each time, since it is drawn anew
  await waitFor(points)
  expect(address).toMatch(/^\/leaders\/players/)
  await userEvent.click(screen.getByRole("button", { name: "Per game" }))
  await waitFor(() => expect(within(points()).getAllByRole("link")[0].textContent).toContain("Bo Berg30.0"))
  expect(within(points()).getAllByRole("link")[1].textContent).toContain("2T1Ann Čapek20.0")
  expect(within(points()).getByRole("link", { name: /Full list/ }).getAttribute("href")).toBe("/players?view=overview&sort=PTS")
  expect(within(screen.getByRole("region", { name: "Blocks" })).getByText("Nobody has played enough yet.")).toBeTruthy()
  expect(asked.filter((u) => u.startsWith("/api/players")).every((u) => u.includes("qualified=true"))).toBe(true)
  await userEvent.click(screen.getByRole("button", { name: "Guards" }))
  await waitFor(() => expect(within(screen.getByRole("region", { name: "Points" })).getAllByRole("link")[0].textContent).toContain("Ann Čapek"))
  expect(address).toContain("position=G")
  expect(within(screen.getByRole("region", { name: "Points" })).getByRole("link", { name: /Full list/ }).getAttribute("href")).toBe("/players?view=overview&sort=PTS&position=G")
})

it("keeps the numbers chosen among the leaders in the link to the full list", async () => {
  open("/leaders?mode=36")
  const points = await screen.findByRole("region", { name: "Points" })
  expect(within(points).getByRole("link", { name: /Full list/ }).getAttribute("href")).toBe("/players?view=overview&sort=PTS&mode=36")
})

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
  expect(await screen.findByText("Add another player to compare with Bo Berg.")).toBeTruthy()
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
  await userEvent.click(await screen.findByRole("option", { name: /Ann Čapek/ }))
  expect(address).toBe("/compare/players?ids=11")
})

it("says so when a comparison cannot be loaded, and can try again", async () => {
  broken = /players\/12/
  open("/compare/players?ids=11,12")
  await screen.findByRole("alert")
  broken = /^$/
  await userEvent.click(screen.getByRole("button", { name: "Try again" }))
  expect(await screen.findByRole("table", { name: "Comparison" })).toBeTruthy()
})

it("compares teams", async () => {
  open("/compare/teams?ids=1,2")
  await screen.findByRole("table", { name: "Comparison" })
  expect(compared("NET")).toEqual(["+4.2 best", "−3.0"])
})

it("ignores nonsense, repeats, unknown players and too many in a comparison", async () => {
  open("/compare/players?ids=11,abc,11,,12")
  await screen.findByRole("table", { name: "Comparison" })
  expect(screen.getAllByRole("button", { name: /^Remove/ })).toHaveLength(2)
  cleanup()
  asked = []
  open("/compare/players?ids=11,12,96,97,98") // the last is one too many, and the two before it do not exist
  expect(await screen.findByText("Someone in this address could not be found, and is left out.")).toBeTruthy()
  expect(asked.some((u) => u.endsWith("/98"))).toBe(false)
  expect(compared("PTS")).toEqual(["20.0", "30.0 best"])
  await userEvent.click(screen.getByRole("button", { name: "Remove Ann Čapek" }))
  expect(screen.queryByRole("region", { name: "Ann Čapek" })).toBeNull()
  expect(screen.getByRole("region", { name: "Bo Berg" })).toBeTruthy()
})

it("opens a comparison, and the explanation of the rating, from a player's page", async () => {
  open("/players/11")
  const rating = await screen.findByRole("link", { name: "S+ 92 Rating, 1st of 30" })
  expect(rating.getAttribute("href")).toBe("/ratings")
  expect(screen.getAllByRole("link", { name: "Compare" }).map((l) => l.getAttribute("href"))).toContain("/compare/players?ids=11")
})

it("sorts the team overview by share of games won", async () => {
  open("/teams")
  await waitFor(() => expect(names()).toHaveLength(2))
  expect(screen.getByRole("columnheader", { name: /^W%/ }).getAttribute("aria-sort")).toBe("descending")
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
})

it("keeps both choices when two are made right after each other", async () => {
  open("/players")
  await screen.findByRole("link", { name: "Ann Čapek" })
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
  const filter = screen.getByLabelText("Filter by name")
  await userEvent.clear(filter)
  expect(names()).toHaveLength(2)
  await userEvent.type(filter, "🏀")
  expect(screen.getByText(/Nobody matches/).textContent).toContain("Regulars only")
  await waitFor(() => expect(address).toBe(`/players?q=${encodeURIComponent("🏀")}`))
  await userEvent.click(screen.getByLabelText("Regulars only"))
  expect(screen.getByText(/Nobody matches/).textContent).not.toContain("Regulars only") // it is already off
})

it("gives no place in the table to players who are not ranked", async () => {
  open("/players?view=impact&sort=BPM")
  await waitFor(() => expect(names()).toHaveLength(2))
  expect(screen.getAllByRole("rowheader").map((h) => h.textContent!.charAt(0))).toEqual(["1", "–"])
})

it("shows the next games of a team on the visitor's own day, and says when one is being played", async () => {
  const start = new Date(Date.now() + 40 * 3_600_000).toISOString()
  extraGames = [game(today, { id: "now", start: new Date(Date.now() - 3_600_000).toISOString() }), game(addDays(today, 1), { id: "late", start })]
  open("/teams/1")
  const rows = within(within(await screen.findByRole("region", { name: "Next games" })).getByRole("table")).getAllByRole("row").slice(1)
  expect(rows[0].textContent).toContain("In progress")
  expect(rows[1].textContent).toContain(showDay(localDay(start, today), { weekday: "short", month: "short", day: "numeric" }))
  expect(rows.some((r) => r.textContent!.includes("Final"))).toBe(false)
})

it("says when the chosen day has no games", async () => {
  open(`/games?day=${today}`)
  expect((await screen.findByText(/^No games on/)).textContent).toContain(showDay(today, { weekday: "long", month: "long", day: "numeric" }))
  expect(screen.getAllByRole("article")).toHaveLength(1)
})

it("uses whole names where several share a last name", () => {
  expect(shortNames(["LeBron James", "Stephen Curry", "Sion James", "Nenê"])).toEqual(["LeBron James", "Curry", "Sion James", "Nenê"])
})

it("explains every stat of the tables, and finds one", async () => {
  open("/glossary")
  const all = (await screen.findAllByRole("term")).length
  expect(all).toBe(glossary("players").concat(glossary("teams")).flatMap((c) => c.stats).length)
  await userEvent.type(screen.getByLabelText("Find a stat"), "vorp")
  expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual(["VORP"])
  await userEvent.type(screen.getByLabelText("Find a stat"), "x")
  expect(screen.getByText(/No stat matches/)).toBeTruthy()
})

it("shows how much the compared have played, without calling more playing time best", async () => {
  open("/compare/players?ids=11,12")
  const row = (await screen.findByRole("rowheader", { name: "GP" })).closest<HTMLElement>("[role=row]")!
  expect(within(row).getAllByRole("cell").map((c) => c.textContent)).toEqual(["30", "17"])
})

it("shows the share of games won in the standings", async () => {
  open("/standings")
  const row = (await screen.findAllByRole("row", { name: /T1/ }))[0]
  expect(within(row).getAllByRole("cell")[2].textContent).toBe(".600")
})
