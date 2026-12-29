import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router"
import { beforeAll, beforeEach, expect, it, vi } from "vitest"
import { DiagramView } from "../components/DiagramView"
import { bars, careers, course, duel, PictureSvg, radar, scatter, type Drawn } from "../components/Diagrams"
import type { GameRow } from "../components/Sections"
import { clearAnswers, type Careers, type Row, type SeasonRow } from "../lib/api"
import { aheadIn, around, careerLine, choices, dayTicks, DUELS, examples, fitNames, LOG_STATS, nameOf, ordered, overlap, parseIds, percentileOf, placeLabels, rolling, START, textWidth, ticks, tickTexts, wrap, type LogStat } from "../lib/diagram"
import { addDays, localDay, visitorDay } from "../lib/dates"
import { downloadPicture, fileName } from "../lib/picture"
import { share } from "../lib/share"
import { columnFor } from "../lib/leaders"
import { address, back, fake, open } from "./site"

vi.mock("../lib/picture", async (original) => ({ ...(await original<object>()), downloadPicture: vi.fn(async () => {}) }))
beforeAll(() => import("../pages/DiagramsPage"), 60_000)
beforeEach(() => { vi.mocked(downloadPicture).mockReset().mockResolvedValue(undefined) })

const stat = (kind: "players" | "teams", name: string) => choices(kind, () => true).flatMap((c) => c.columns).find((c) => c.stat === name)!
const log = (id: string, kind: "players" | "teams" = "players") => LOG_STATS[kind].find((s) => s.id === id)!
const PTS = stat("players", "PTS"), TOV = stat("players", "TOV")
const row = (id: number, stats: object, percentiles: object = {}): Row => ({ id, name: `Player ${id}`, team_id: 1, team: "BOS", percentiles, ...stats }) as Row
const played = (day: string, stats: object) => ({ GAME_ID: day, GAME_DATE: day, START_UTC: null, MATCHUP: "BOS vs. NYK", WL: "W", ...stats }) as GameRow

// The numbers

it("has every stat once, also those that each type starts with", () => {
  for (const kind of ["players", "teams"] as const) {
    const all = choices(kind, () => true).flatMap((c) => c.columns.map((s) => s.stat)), start = START[kind]
    expect(new Set(all).size).toBe(all.length)
    expect(all).toEqual(expect.arrayContaining([start.x, start.y, start.stat, ...start.stats]))
    expect(LOG_STATS[kind].map((s) => s.id)).toContain(start.log)
  }
  expect(choices("players", (c) => c.stat === "DRIVES").map((c) => c.name)).toEqual(["Scoring"])
  expect([nameOf(PTS, "game"), nameOf(PTS, "36"), nameOf(PTS, "total"), nameOf(columnFor("players", "overview", "RATING"), "game")])
    .toEqual(["Points per game", "Points per 36 minutes", "Points", "Overall rating"])
})

it("reads the players in an address, whatever it says", () => {
  expect([parseIds(null, 3), parseIds("", 3), parseIds("none", 3), parseIds("5,5,x,7,-1,8,9", 3)]).toEqual([null, null, [], [7, 8, 9]])
})

it("turns a low number that is good the right way, and places those who are not ranked beside those who are", () => {
  const rows = [row(1, { TOV_PG: 1 }, { TOV_PG: 100 }), row(2, { TOV_PG: 2 }, { TOV_PG: 50 }), row(3, { TOV_PG: 4 }, { TOV_PG: 0 }),
    row(4, { TOV_PG: 3 }, { TOV_PG: null }), row(5, { TOV_PG: 0.1 }, { TOV_PG: null }), row(6, { TOV_PG: null })]
  expect(rows.map((r) => percentileOf("players", rows, r, TOV, "game"))).toEqual([100, 50, 0, 100 / 3, 100, null])
  // Teams are all ranked, so without percentiles from the API they come from the 29 others.
  const teams = [1, 2, 3].map((n) => row(n, { DRTG: 100 + n }, undefined))
  expect(teams.map((r) => percentileOf("teams", teams, r, stat("teams", "DRTG"), "game"))).toEqual([100, 50, 0])
  expect(percentileOf("players", [rows[3]], rows[3], TOV, "game")).toBeNull() // nobody to compare with
  expect(ordered(rows, TOV, "game", true).map((o) => o.row.id)).toEqual([5, 1, 2, 4, 3])
  expect(examples([row(1, { VORP: 3 }, { VORP: 80 }), row(2, { VORP: 9 }, { VORP: null }), row(3, { VORP: 4 }, { VORP: 90 }), row(4, {})], "VORP", 2)).toEqual([3, 1])
})

it("adds up shots for the average of some games, instead of the percentages", () => {
  const games = [played("2026-12-05", { FG3M: null, FG3A: null }), played("2026-12-03", { FG3M: 0, FG3A: 0 }), played("2026-12-01", { FG3M: 1, FG3A: 1 }), played("2026-12-02", { FG3M: 1, FG3A: 9 })]
  const threes = rolling(games, log("FG3_PCT"), 2) // comes the latest first
  expect(threes.map((p) => p.game.GAME_ID.slice(-1))).toEqual(["1", "2", "3", "5"])
  expect(threes.map((p) => p.value)).toEqual([1, 1 / 9, null, null])
  expect(threes.map((p) => p.average)).toEqual([null, 0.2, 1 / 9, null]) // (1+1)/(1+9), not (100%+11%)/2
  const points = rolling([10, 20, 60].map((PTS, i) => played(`2026-12-0${i + 1}`, { PTS })), log("PTS"), 2)
  expect(points.map((p) => p.average)).toEqual([null, 15, 40])
  expect(rolling([played("2026-12-01", { PTS: 30, FGA: 20, FTA: 10 })], log("TS_PCT"), 1)[0].average).toBeCloseTo(30 / 48.8)
  expect(rolling([played("2026-12-01", { FGM: 8, FG3M: 4, FGA: 20 })], log("EFG_PCT"), 1)[0].average).toBe(0.5)
  expect(rolling([], log("PTS"), 5)).toEqual([])
})

it("has round numbers beside the axes", () => {
  expect(ticks(103, 122, 5)).toEqual([105, 110, 115, 120])
  expect(ticks(-0.3, 0.31, 6)).toEqual([-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3])
  expect(ticks(5, 5, 4)).toEqual([5])
  expect(tickTexts([105, 110], "one")).toEqual(["105", "110"])
  expect(tickTexts([0.525, 0.55], "share")).toEqual(["52.5%", "55.0%"])
  expect(tickTexts([-5, 0, 5], "signed")).toEqual(["−5", "0", "+5"])
  expect(around([4, 4])).toEqual([3.6, 4.4])
  const at = (d: string) => Date.parse(d), day = (t: { at: number }) => visitorDay(new Date(t.at)).slice(5)
  expect(dayTicks(at("2026-10-20"), at("2027-01-15"), 8).map(day)).toEqual(["11-01", "12-01", "01-01"])
  expect(dayTicks(at("2026-12-01T20:00"), at("2026-12-09T20:00"), 4).map(day)).toEqual(["12-02", "12-04", "12-06", "12-08"])
  expect(wrap("one two three", 10, textWidth("one two", 10))).toEqual(["one two", "three"])
})

it.each(["America/Los_Angeles", "Europe/Copenhagen", "Pacific/Auckland"])("has the days of the visitor under a trend, in %s", (zone) => {
  const before = new Intl.DateTimeFormat().resolvedOptions().timeZone
  process.env.TZ = zone
  try {
    expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone)
    // Late evening in New York, and a game without a time.
    const points = rolling([played("2026-12-01", { PTS: 1, START_UTC: "2026-12-02T03:00:00Z" }), played("2026-12-02", { PTS: 2, START_UTC: "2026-12-03T03:00:00Z" }),
      played("2026-12-06", { PTS: 3, START_UTC: null })], log("PTS"), 1)
    const marks = dayTicks(points[0].at - 86_400_000, points[2].at, 8)
    for (const p of points) {
      const day = localDay(p.game.START_UTC, p.game.GAME_DATE), last = marks.findLast((m) => m.at <= p.at)!
      expect(visitorDay(new Date(last.at))).toBe(day) // so the dot is between its own day and the next one
    }
    // The clocks change in this time, and every mark is still at midnight.
    const change = zone === "Pacific/Auckland" ? "2026-09-25" : "2026-10-23"
    const across = dayTicks(Date.parse(`${change}T12:00`), Date.parse(`${addDays(change, 12)}T12:00`), 20)
    expect(across.map((m) => visitorDay(new Date(m.at)))).toEqual(Array.from({ length: 12 }, (_, i) => addDays(change, i + 1)))
    expect(across.every((m) => new Date(m.at).getHours() === 0)).toBe(true)
  } finally {
    process.env.TZ = before
  }
})

it("never lets a label cover another, and leaves out those without room", () => {
  const area = { x: 0, y: 0, w: 400, h: 300 }, crowd = Array.from({ length: 12 }, (_, i) => ({ x: 200 + (i % 4) * 9, y: 150 + Math.floor(i / 4) * 9, r: 5, text: `Somebody ${i}`, size: 12 }))
  const boxes = placeLabels(crowd, area, [{ x: 0, y: 140, w: 400, h: 10 }], [], [4, 20, 40, 60, 80])
  const found = boxes.filter((b) => b !== null)
  expect(found.length).toBeGreaterThan(8)
  found.forEach((a, i) => {
    expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= 400 && a.y + a.h <= 300 && !overlap(a, { x: 0, y: 140, w: 400, h: 10 })).toBe(true)
    found.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBe(0))
  })
  expect(placeLabels([crowd[0]], { x: 190, y: 140, w: 30, h: 30 }, [], [], [4])).toEqual([null])
})

// The drawings

const svg = (drawn: Drawn) => render(<svg>{drawn.body}</svg>).container
const words = (e: Element) => [...e.querySelectorAll("text")].map((t) => t.textContent)

it("puts the good end of a scatter plot up and to the right, also when a low number is good", () => {
  const ORTG = stat("teams", "ORTG"), DRTG = stat("teams", "DRTG")
  const point = (id: number, team: string, x: number, y: number) => ({ id, name: `Team ${team}`, short: team, team, x, y })
  const points = [point(1, "BOS", 120, 105), point(2, "NYK", 110, 115), point(3, "SEA", 115, 110)]
  const drawn = scatter({ points, marked: [], x: ORTG, y: DRTG, mode: "game", teams: true })(800)
  const [worst, , best] = drawn.spots // from left to right
  expect(best.x).toBeGreaterThan(worst.x)
  expect(best.y).toBeLessThan(worst.y) // y goes down
  expect(best.text).toEqual(["120.0 offensive rating", "105.0 defensive rating"])
  const e = svg(drawn)
  expect([...e.querySelectorAll("image")].map((i) => i.getAttribute("href"))).toEqual(["/logos/BOS.svg?v=2", "/logos/NYK.svg?v=2"])
  expect(e.querySelectorAll("circle")).toHaveLength(1) // Seattle has no logo
  expect(words(e)).toEqual(expect.arrayContaining(["Average 115.0", "Average 110.0", "Team BOS", "Defensive rating (low is good)"]))
  const marked = svg(scatter({ points, marked: [2], x: ORTG, y: stat("teams", "PACE"), mode: "game", teams: true })(340))
  expect(words(marked)).toContain("NYK")
  expect(words(marked)).not.toContain("BOS")
})

it("draws bars from zero, to the left for negative numbers", () => {
  const net = stat("teams", "NETRTG"), rows = [10, -5].map((value, i) => ({ id: i, name: `Team ${i}`, short: "T", team: "BOS", value }))
  const e = svg(bars({ rows, column: net, mode: "game", average: 0, averageName: "League average", teams: true })(800))
  const [up, down] = [...e.querySelectorAll("path")].map((p) => p.getAttribute("d")!.match(/^M([\d.]+) .*?H([\d.]+)Q([\d.]+)/)!.slice(1).map(Number))
  expect(up[0]).toBe(down[0]) // the same zero
  expect(up[2] - up[0]).toBeCloseTo(2 * (down[0] - down[2]))
  expect(words(e)).toEqual(expect.arrayContaining(["+10.0", "−5.0", "League average 0.0"]))
  expect(bars({ rows: [{ ...rows[0], value: 0 }], column: net, mode: "game", average: null, averageName: "", teams: true })(300).spots[0].x).not.toBeNaN()
})

it("draws a radar with 100 at the edge, and nothing where a number is missing", () => {
  const drawn = radar({ columns: [PTS, TOV, stat("players", "FT_PCT")], mode: "game", shapes: [{ name: "Ann", values: [30, 1, null], percentiles: [100, 50, null] }] })(800)
  const e = svg(drawn), dots = [...e.querySelectorAll("circle")]
  expect(dots).toHaveLength(2)
  expect(Number(dots[0].getAttribute("cy"))).toBeCloseTo(drawn.spots[0].y)
  expect(words(e)).toEqual(expect.arrayContaining(["PTS", "TOV*", "30.0", "–"]))
  expect(drawn.spots.map((s) => s.text[0])).toEqual(["30.0, better than 100%", "1.0, better than 50%", "–"])
})

it("breaks the line of a season where there is no average, and also draws a single game", () => {
  const points = rolling([1, 0, 4].map((FG3A, i) => played(`2026-12-0${i + 1}`, { FG3M: 1, FG3A })), log("FG3_PCT"), 1)
  const draw = (some: typeof points, s: LogStat = log("FG3_PCT")) => svg(course({ courses: [{ id: 1, name: "Ann", points: some }], stat: s, size: 1 })(800))
  expect(draw(points).querySelector("path")!.getAttribute("d")!.match(/[ML]/g)).toEqual(["M", "M"])
  expect(draw(points.slice(0, 1)).innerHTML).not.toContain("NaN")
})

it("has the title, the season and the site in the image, at any length", () => {
  const picture = { title: "Usage rate and a very long name of another stat that needs more than a single line to fit", subtitle: "2026-27 · 30 teams", notes: ["A low number is good."], draw: () => ({ height: 100, body: <circle r={3} />, spots: [] }) }
  const e = render(<PictureSvg picture={picture} width={800} scale={2} colors={{ "--ink": "#123456" }} />).container.querySelector("svg")!
  expect(Number(e.getAttribute("width"))).toBe(1600)
  const texts = words(e)
  expect(texts.slice(0, 2).join(" ")).toBe(picture.title)
  expect(texts.slice(2)).toEqual(["2026-27 · 30 teams", "A low number is good.", "TheStatsMerchant"])
  expect(e.style.getPropertyValue("--ink")).toBe("#123456")
  expect(fileName("Nikola Jokić: 3P%")).toBe("thestatsmerchant-nikola-jokic-3p.png")
})

// The page

const SOME = [["Ann Čapek", 11, 30, 0.6, 3, 60], ["Bo Berg", 12, 20, 0.55, 1, 40], ["Cy Young", 13, 10, 0.5, 2, 20], ["Di Few", 14, 40, 0.9, 0, null]].map(([name, id, use, ts, tov, percentile]) => ({
  id, name, team_id: 1, team: "BOS", USG_PCT: use, TS_PCT: ts, PTS_PG: use, TOV_PG: tov, RATING: percentile,
  percentiles: Object.fromEntries(["USG_PCT", "TS_PCT", "PTS_PG", "TOV_PG", "RATING"].map((s) => [s, percentile])) }))
const players = () => { fake.replies["/api/players"] = { season: "2026-27", rows: SOME } }
const title = (name: string | RegExp) => screen.findByRole("heading", { level: 2, name })
const drawing = () => screen.getByRole("img", { name: /numbers are in the table/ })
const numbers = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Show the numbers" }))
  return within(screen.getByRole("region", { name: "The numbers in the diagram" })).getAllByRole("row").slice(1).map((r) => [...r.children].map((c) => c.textContent))
}

it("opens with players, and has offense against defense for all teams", async () => {
  players()
  fake.replies["/api/teams"] = { season: "2026-27", rows: [["BOS", 118, 107], ["NYK", 114, 111]].map(([team, ORTG, DRTG], i) => ({ id: i + 1, name: `City ${team}`, team, team_id: i + 1, ORTG, DRTG })) }
  open("/diagrams?of=teams")
  await title("Offensive rating and defensive rating")
  expect(screen.getByText("2026-27")).toBeTruthy()
  expect(words(drawing())).toEqual(expect.arrayContaining(["City BOS", "City NYK"]))
  expect(await numbers()).toEqual([["City BOS", "118.0", "107.0"], ["City NYK", "114.0", "111.0"]])
  expect(screen.getAllByRole("link", { name: "Diagrams" })[0].getAttribute("href")).toBe("/diagrams")
  await userEvent.click(screen.getByRole("button", { name: "Players" }))
  expect(address).toBe("/diagrams")
  await title("Usage rate and true shooting percentage")
})

it("leaves out players with few minutes, unless they are asked for or chosen", async () => {
  players()
  open("/diagrams?ids=11")
  await title("Usage rate and true shooting percentage")
  expect((await numbers()).map((r) => r[0])).toEqual(["Ann Čapek", "Bo Berg", "Cy Young"])
  expect(words(drawing())).toContain("Ann Čapek")
  expect(words(drawing())).not.toContain("Bo Berg")
  await userEvent.click(screen.getByRole("checkbox", { name: "Regulars only" }))
  expect(address).toBe("/diagrams?ids=11&all=1")
  expect(within(screen.getByRole("region", { name: "The numbers in the diagram" })).getAllByRole("row")).toHaveLength(1 + 4)
  await userEvent.click(screen.getByRole("checkbox", { name: "Regulars only" }))
  await userEvent.type(screen.getByRole("combobox", { name: "Add the name of a player" }), "berg")
  await userEvent.click(await screen.findByRole("option", { name: /Bo Berg/ }))
  expect(address).toBe("/diagrams?ids=11%2C12")
  expect(words(drawing())).toContain("Bo Berg")
})

it("shows the best in a stat as bars, with the lowest first when low is good", async () => {
  players()
  open("/diagrams?type=bars")
  await title("Points per game: 3 highest")
  expect(await numbers()).toEqual([["Ann Čapek", "30.0"], ["Bo Berg", "20.0"], ["Cy Young", "10.0"]])
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Stat" }), "TOV")
  await title("Turnovers per game: 3 lowest")
  expect(words(drawing()).filter((t) => /^\d/.test(t!))).toEqual(["1.0", "2.0", "3.0"])
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Order" }), "highest")
  await title("Turnovers per game: 3 highest")
  expect(address).toBe("/diagrams?type=bars&stat=TOV&order=highest")
})

it("points out the chosen ones among the best, and has the others after them with their place", async () => {
  players()
  open("/diagrams?type=bars&top=5&ids=11,14")
  await title("Points per game: 3 highest")
  expect(await numbers()).toEqual([["Ann Čapek", "30.0"], ["Bo Berg", "20.0"], ["Cy Young", "10.0"], ["Di Few", "40.0"]])
  expect(screen.getByText("Di Few has too few minutes or shots to be ranked.")).toBeTruthy()
  expect(words(drawing())).toEqual(expect.arrayContaining(["1. Ann Čapek", "2. Bo Berg", "Di Few"]))
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "How many" }), "Only my players")
  await title("Points per game")
  expect(address).toBe("/diagrams?type=bars&top=chosen&ids=11%2C14")
  await userEvent.click(screen.getByRole("button", { name: "Remove Ann Čapek" }))
  await userEvent.click(screen.getByRole("button", { name: "Remove Di Few" }))
  expect(address).toBe("/diagrams?type=bars")
})

it("has the place of someone further down, and other colours for those who are not chosen", () => {
  const rows = [30, 20, 5].map((value, i) => ({ id: i + 1, name: `P${i + 1}`, short: "P", team: "BOS", value, rank: [1, 2, 9][i] }))
  const drawn = bars({ rows, column: PTS, mode: "game", average: null, averageName: "", teams: false, marked: [3], extra: 1 })(800), e = svg(drawn)
  expect([...e.querySelectorAll("path")].map((p) => p.getAttribute("fill"))).toEqual(["var(--bar)", "var(--bar)", "var(--accent)"])
  expect(words(e)).toEqual(expect.arrayContaining(["1. P1", "9. P3"]))
  expect(drawn.spots[2].y - drawn.spots[1].y).toBeGreaterThan(drawn.spots[1].y - drawn.spots[0].y)
})

it("replaces the examples with the first one who is chosen, who is still there in another type", async () => {
  players()
  open("/diagrams")
  await title("Usage rate and true shooting percentage")
  expect(words(drawing())).toContain("Bo Berg")
  const box = screen.getByRole("combobox", { name: "Add the name of a player" })
  await userEvent.type(box, "berg")
  await userEvent.click(await screen.findByRole("option", { name: /Bo Berg/ }))
  expect(address).toBe("/diagrams?ids=12")
  expect(document.activeElement).toBe(box) // the next name can be typed at once
  await userEvent.click(screen.getByRole("tab", { name: "Radar" }))
  await title("Bo Berg")
})

it("shares the address", async () => {
  players()
  const user = userEvent.setup() // has a clipboard
  open("/diagrams?type=bars")
  await title("Points per game: 3 highest")
  await user.click(screen.getByRole("button", { name: "Share" }))
  expect(await screen.findByRole("button", { name: "Link copied" })).toBeTruthy()
  expect(await navigator.clipboard.readText()).toBe(window.location.href)
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(new Error("no"))
  await user.click(screen.getByRole("button", { name: "Link copied" }))
  expect((await screen.findByRole("alert")).textContent).toContain("could not be copied")
})

it("uses the share menu of a phone, and does nothing when it is closed", async () => {
  const menu = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new DOMException("closed", "AbortError"))
  vi.stubGlobal("navigator", { share: menu }) // without a clipboard
  vi.stubGlobal("matchMedia", () => ({ matches: true }))
  try {
    expect([await share("Points"), await share("Points")]).toEqual(["", ""])
    expect(menu).toHaveBeenCalledWith({ title: "Points", url: window.location.href })
    menu.mockRejectedValueOnce(new Error("no"))
    expect(await share("Points")).toBe("failed")
  } finally { vi.unstubAllGlobals() }
})

it("shows only the chosen ones as bars, and says who has no number", async () => {
  fake.replies["/api/players"] = { season: "2026-27", rows: [...SOME, { id: 15, name: "El None", team: "BOS", team_id: 1, PTS_PG: null }] }
  open("/diagrams?type=bars&top=chosen&ids=14,12,15,999")
  await title("Points per game")
  expect(await numbers()).toEqual([["Di Few", "40.0"], ["Bo Berg", "20.0"]])
  expect(screen.getByText("No number for El None.")).toBeTruthy()
  expect(screen.getByText(/^Someone in this address has no stats/)).toBeTruthy()
  await userEvent.click(screen.getByRole("button", { name: "Remove all" }))
  expect(await title(/highest$/)).toBeTruthy()
})

it("starts a radar with the two best, and says who has too few minutes", async () => {
  players()
  open("/diagrams?type=radar&stats=PTS,TS_PCT,TOV")
  await title("Ann Čapek and Bo Berg")
  expect(await numbers()).toEqual([["Points per game", "30.0", "60", "20.0", "40"], ["True shooting percentage", "60.0%", "60", "55.0%", "40"], ["Turnovers per game", "3.0", "60", "1.0", "40"]])
  expect((screen.getByRole("button", { name: "Remove PTS" }) as HTMLButtonElement).disabled).toBe(true) // three are needed
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Add a stat" }), "USG_PCT")
  expect(address).toBe("/diagrams?type=radar&stats=PTS%2CTS_PCT%2CTOV%2CUSG_PCT")
  await userEvent.click(screen.getByRole("button", { name: "Remove Ann Čapek" }))
  await title("Bo Berg")
  await userEvent.click(screen.getByRole("button", { name: "Remove Bo Berg" }))
  expect(await screen.findByText("Add a player to start.")).toBeTruthy()
  back()
  await title("Bo Berg")
})

it("shows where the numbers of someone with few minutes would be in a radar", async () => {
  players()
  open("/diagrams?type=radar&stats=PTS,TS_PCT,TOV&ids=13,14,11,12")
  await title("Di Few, Ann Čapek and Bo Berg") // the latest three
  expect(screen.getByText(/^Di Few has too few minutes or shots to be ranked/)).toBeTruthy()
  expect(screen.getByText("3 is the most here.")).toBeTruthy()
  expect((await numbers())[0].slice(0, 3)).toEqual(["Points per game", "40.0", "100"])
})

it("follows a stat through the season with the average of some games", async () => {
  players()
  open("/diagrams?type=line&ids=11")
  await title("Ann Čapek")
  expect(screen.getByText(/^Ann Čapek has not played 5 games/)).toBeTruthy()
  expect(words(drawing())).toContain("Points per game, 5-game average")
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Average of" }), "1")
  await waitFor(() => expect(words(drawing())).toContain("Points per game"))
  expect(await numbers()).toEqual([["Dec 23", "T1 vs. T2", "Ann Čapek", "31"], ["Dec 21", "T1 @ T3", "Ann Čapek", "10"]])
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Stat" }), "FG_PCT")
  await waitFor(() => expect(words(drawing())).toContain("Field goal percentage"))
  expect(address).toBe("/diagrams?type=line&ids=11&games=1&stat=FG_PCT")
})

it("has the average of every one of the last ten games, with the games before them", async () => {
  players()
  fake.replies["/api/players/11/games"] = { rows: Array.from({ length: 16 }, (_, i) => played(`2026-12-${i + 1}`.replace(/-(\d)$/, "-0$1"), { PTS: i, WL: i === 15 ? null : "W" })).reverse() }
  open("/diagrams?type=line&ids=11&season=last-10")
  await title("Ann Čapek")
  const rows = await numbers()
  expect(rows).toHaveLength(10) // the game that is being played is not one of them
  expect(rows[9].slice(3)).toEqual(["5", "3.0"]) // 1 to 5
  expect(rows[0].slice(3)).toEqual(["14", "12.0"])
})

it("finds a game at its dot and on the line, and keeps it open after a click", () => {
  const points = rolling([10, 47].map((PTS, i) => played(`2026-12-0${i + 1}`, { PTS })), log("PTS"), 2)
  const draw = course({ courses: [{ id: 7, name: "Ann", points }], stat: log("PTS"), size: 2 }), game = draw(800).spots[1]
  const marked = () => { const c = [...document.querySelectorAll("svg[role=img] > circle")].at(-1)!; return [c.getAttribute("cx"), c.getAttribute("cy")].map(Number) }
  render(<MemoryRouter><DiagramView draw={draw} label="" /><p>Outside</p></MemoryRouter>)
  const place = screen.getByRole("group")
  const move = (clientX: number, clientY: number) => fireEvent(place, new MouseEvent("pointermove", { bubbles: true, clientX, clientY }))
  for (const at of [game, game.also!]) {
    move(at.x, at.y)
    expect(screen.getByRole("status").textContent).toMatch(/^Ann47 PTS, .*28\.5 in the last 2 games$/)
    expect(marked()).toEqual([at.x, at.y])
  }
  expect(screen.queryByRole("link")).toBeNull()
  fireEvent.click(place, { clientX: game.x, clientY: game.y })
  move(0, 0)
  expect(screen.getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/players/7", "/games/2026-12-02"])
  fireEvent.pointerDown(screen.getByText("Outside"))
  expect(screen.queryByRole("link")).toBeNull()
})

it("opens a bar anywhere in its row or with Enter, and points out who it is", () => {
  const draw = () => ({ height: 60, body: null, spots: [1, 2].map((id) => ({ id, name: `P${id}`, text: [], x: 700, y: id * 30 - 15, area: { x: 0, y: id * 30 - 30, w: 800, h: 30 } })) })
  const mark = vi.fn()
  render(<MemoryRouter><DiagramView draw={draw} label="" marked={[1]} onMark={mark} /></MemoryRouter>)
  const place = screen.getByRole("group")
  fireEvent.click(place, { clientX: 5, clientY: 10 })
  expect(screen.getByRole("link", { name: "P1" })).toBeTruthy()
  expect(screen.queryByRole("button")).toBeNull() // already pointed out
  fireEvent.keyDown(place, { key: "ArrowDown" })
  expect(screen.queryByRole("link")).toBeNull()
  fireEvent.keyDown(place, { key: "Enter" })
  fireEvent.click(screen.getByRole("button", { name: "Point out" }))
  expect(mark).toHaveBeenCalledWith(2)
  fireEvent.keyDown(screen.getByRole("link", { name: "P2" }), { key: "Escape" })
  expect(screen.queryByRole("link")).toBeNull()
  expect(document.activeElement).toBe(place)
})

it("only offers what an earlier season has", async () => {
  open("/diagrams?type=line&season=2025-26")
  expect(await screen.findByText("Single games are only there for this season.")).toBeTruthy()
  await userEvent.click(screen.getByRole("tab", { name: "Bars" }))
  expect((await numbers())[0]).toEqual(["Old Timer", "28.0"])
  expect(screen.queryByRole("option", { name: "Drives" })).toBeNull()
  expect(address).toBe("/diagrams?type=bars&season=2025-26")
})

it("says when a stat in the address is not there for the season", async () => {
  open("/diagrams?type=bars&season=2025-26&stat=DRIVES")
  expect(await screen.findByText("Drives can only be shown for this season.")).toBeTruthy()
  await title(/^Points per game/)
})

it("keeps the type and season when it goes from teams to players, and back undoes it", async () => {
  players()
  open("/diagrams?type=bars&of=teams&stat=DRTG&ids=1,2")
  await title(/^Defensive rating/)
  await userEvent.click(screen.getByRole("button", { name: "Players" }))
  expect(address).toBe("/diagrams?type=bars")
  await title(/^Points per game/)
  back()
  await title(/^Defensive rating/)
})

it("has something to say when there are no numbers, or they can't be loaded", async () => {
  fake.replies["/api/players"] = { season: "2026-27", rows: [] }
  open("/diagrams?x=nonsense&type=nonsense")
  expect(await screen.findByText("There are not enough numbers for this diagram yet.")).toBeTruthy()
  fake.broken = /\/api\/teams/
  await userEvent.click(screen.getByRole("button", { name: "Teams" }))
  expect(await screen.findByRole("alert")).toBeTruthy()
  fake.broken = /^$/
  await userEvent.click(screen.getByRole("button", { name: "Try again" }))
  expect(await screen.findByText("There are not enough numbers for this diagram yet.")).toBeTruthy()
})

it("tries the games again after they could not be loaded", async () => {
  players()
  fake.broken = /\/games/
  open("/diagrams?type=line&ids=11&games=1")
  await screen.findByRole("alert")
  fake.broken = /^$/
  await userEvent.click(screen.getByRole("button", { name: "Try again" }))
  await title("Ann Čapek")
})

it("downloads what is shown, and says when that fails", async () => {
  players()
  open("/diagrams?type=bars")
  await title("Points per game: 3 highest")
  await userEvent.click(screen.getByRole("button", { name: "Download image" }))
  expect(vi.mocked(downloadPicture).mock.calls[0][0]).toMatchObject({ title: "Points per game: 3 highest", subtitle: "2026-27" })
  vi.mocked(downloadPicture).mockRejectedValueOnce(new Error("no"))
  await userEvent.click(screen.getByRole("button", { name: "Download image" }))
  expect((await screen.findByRole("alert")).textContent).toContain("The image could not be made")
  await userEvent.click(screen.getByRole("button", { name: "Download image" }))
  expect(screen.queryByRole("alert")).toBeNull()
})

it("keeps the mark of a key that is pressed at once, and drops it for a new drawing", () => {
  const drawing = (name: string) => () => ({ height: 100, body: null, spots: [{ x: 1, y: 1, name, text: [] }] })
  const first = drawing("First"), { rerender } = render(<DiagramView draw={first} label="One" />), said = () => screen.getByRole("status").textContent
  fireEvent.keyDown(screen.getByRole("group"), { key: "ArrowDown" })
  rerender(<DiagramView draw={first} label="Same" />)
  expect(said()).toBe("First")
  rerender(<DiagramView draw={drawing("Second")} label="Two" />)
  expect(said()).toBe("")
  fireEvent.keyDown(screen.getByRole("group"), { key: "ArrowDown" })
  expect(said()).toBe("Second")
})

it("goes through the numbers with the arrow keys", async () => {
  players()
  open("/diagrams?type=bars")
  await title("Points per game: 3 highest")
  const diagram = screen.getByRole("group", { name: /^Diagram\./ }), said = () => within(diagram).getByRole("status").textContent
  fireEvent.keyDown(diagram, { key: "ArrowDown" })
  expect(said()).toBe("Ann Čapek30.0 points per game")
  fireEvent.keyDown(diagram, { key: "ArrowUp" })
  expect(said()).toContain("Cy Young")
  fireEvent.keyDown(diagram, { key: "Escape" })
  expect(said()).toBe("")
})

// Careers

const season = (from: number, stats: object, teams = ["BOS"]): SeasonRow => ({ season: `${from}-${String(from + 1).slice(-2)}`, teams, stats: { GP: 50, ...stats } })
const person = (id: number, name: string, rows: SeasonRow[], changes: object = {}) => ({ id, name, began: rows[0]?.season ?? null, complete: true, rows, ...changes })
const reply = (...players: Careers["players"]) => { fake.replies["/api/careers"] = { season: "2026-27", unfinished: "2026-27", players } }

it("numbers the seasons of a career from the first one, also after one that was missed", () => {
  const rows = [season(2020, { PTS_PG: 10, PTS: 500 }), season(2021, { PTS_PG: 20, PTS: 1000 }), season(2023, { PTS_PG: null, PTS: null }), season(2024, { PTS_PG: 30, PTS: 300 }), season(2025, { PTS_PG: 31, PTS: 310 })]
  expect(careerLine(rows, "PTS_PG").map((p) => [p.number, p.value, p.joined])).toEqual([[1, 10, false], [2, 20, true], [4, null, false], [5, 30, false], [6, 31, true]])
  expect(careerLine(rows, "PTS", true).map((p) => [p.number, p.value, p.joined])).toEqual([[1, 500, false], [2, 1500, true], [4, 1500, true], [5, 1800, true], [6, 2110, true]])
  expect(careerLine([season(1999, { PTS_PG: 1 }), season(2000, { PTS_PG: 2 })], "PTS_PG").map((p) => p.number)).toEqual([1, 2])
  expect(careerLine([], "PTS")).toEqual([])
})

it("draws careers beside each other, with a gap for a missed season and dashes to the one that is not over", () => {
  const lines = [{ id: 1, name: "Old", points: careerLine([2010, 2011, 2013, 2014].map((y) => season(y, { PTS_PG: y - 2000 })), "PTS_PG") },
    { id: 2, name: "New", points: careerLine([2025, 2026].map((y) => season(y, { PTS_PG: 20 }, ["BOS", "NYK"])), "PTS_PG") }, { id: 3, name: "Rookie", points: careerLine([season(2026, { PTS_PG: 5, GP: 1 })], "PTS_PG") }]
  for (const width of [340, 960]) {
    const { spots, body } = careers({ lines, column: PTS, mode: "game", title: "Points per game", unfinished: "2026-27" })(width)
    const { container } = render(<svg>{body}</svg>)
    expect([...container.querySelectorAll("path")].map((p) => [p.getAttribute("d")!.replace(/[\d. ]/g, ""), !!p.getAttribute("stroke-dasharray")])).toEqual([["MLML", false], ["M", false], ["ML", true], ["", false]])
    const at = (name: string) => spots.filter((s) => s.name === name).map((s) => s.x)
    expect(at("New")).toEqual(at("Old").slice(0, 2)) // the second season is above the second season
    expect(at("Rookie")[0]).toBe(at("Old")[0])
    expect(spots.every((s) => s.x > 0 && s.x < width)).toBe(true)
    expect(spots.find((s) => s.name === "New" && s.x > at("New")[0])!.text).toEqual(["20.0 points per game", "Season 2: 2026-27 so far, BOS and NYK", "50 games"])
    expect(spots.find((s) => s.name === "Rookie")!.text[2]).toBe("1 game")
  }
})

it("opens with examples, which make room for the first one who is chosen", async () => {
  players()
  reply(person(2544, "LeBron James", [season(2003, { PTS_PG: 21 }), season(2004, { PTS_PG: 27 })]), person(1629029, "Luka Dončić", [season(2018, { PTS_PG: 21.2 })]))
  open("/diagrams?type=radar&season=last-10")
  await userEvent.click(await screen.findByRole("tab", { name: "Careers" }))
  expect(address).toBe("/diagrams?type=career")
  await title("Points per game, season by season")
  expect(fake.asked).toContain("/api/careers?ids=2544,201142,201939,1629029&columns=PTS_PG,GP")
  expect(await numbers()).toEqual([["1", "21.0", "21.2"], ["2", "27.0", "–"]])
  expect(screen.queryByRole("combobox", { name: "Season" })).toBeNull()
  reply(person(11, "Ann Čapek", [season(2025, { PTS_PG: 9 }), season(2026, { PTS_PG: 11 })]))
  await userEvent.type(screen.getByRole("combobox", { name: "Add a player" }), "ann{Enter}")
  await waitFor(() => expect(address).toBe("/diagrams?type=career&ids=11"))
  await waitFor(() => expect(words(drawing())).toContain("Ann Čapek"))
  expect(words(drawing())).not.toContain("LeBron James")
  expect(screen.queryByText(/not over yet|Regular seasons/)).toBeNull() // hovering tells it
  await userEvent.click(screen.getByRole("button", { name: "Remove Ann Čapek" }))
  expect(await screen.findByText("Add a player to start.")).toBeTruthy()
  expect(address).toBe("/diagrams?type=career&ids=none")
})

it("adds up a career, and only offers stats that every season has", async () => {
  reply(person(11, "Ann Čapek", [season(2020, { PTS_PG: 10, PTS: 500, TS_PCT: 0.5 }), season(2021, { PTS_PG: 20, PTS: 1000, TS_PCT: 0.61 })]))
  open("/diagrams?type=career&ids=11&stat=DRIVES&mode=36")
  await title("Points per game, season by season")
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Box score numbers" }), "total")
  await title("Career points, season by season")
  expect(address).toContain("mode=total")
  expect(await numbers()).toEqual([["1", "500"], ["2", "1,500"]])
  const stats = screen.getByRole("combobox", { name: "Stat" })
  expect(within(stats).queryByRole("option", { name: /Drives|Overall rating|Defense rating|Real three-point/ })).toBeNull()
  await userEvent.selectOptions(stats, "TS_PCT")
  await title("True shooting percentage, season by season")
  expect(screen.queryByRole("combobox", { name: "Box score numbers" })).toBeNull()
})

it("draws no line for someone whose first seasons are missing or not known", async () => {
  reply(person(1, "Early Bird", [season(2003, { PTS_PG: 24 })], { began: "1996-97", complete: false }), person(2, "Unknown Man", [season(2005, { PTS_PG: 4 })], { began: null, complete: false }), person(11, "Ann Čapek", [season(2020, { PTS_PG: 10 })]))
  open("/diagrams?type=career&ids=1,2,11,99")
  await title("Points per game, season by season")
  expect(screen.getByText("Early Bird began in 1996-97, and not every season since then is here, so there is no line.")).toBeTruthy()
  expect(screen.getByText("It is not known when Unknown Man began, so there is no line.")).toBeTruthy()
  expect(screen.getByText(/Someone in this address has not played/)).toBeTruthy()
  expect(words(drawing()).join(" ")).not.toMatch(/Early|Unknown/)
  expect(await numbers()).toEqual([["1", "10.0"]])
  expect(screen.getByRole("button", { name: "Remove Early Bird" })).toBeTruthy()
})

it("has careers for players only", async () => {
  open("/diagrams?type=career&of=teams")
  await screen.findByRole("tab", { name: "Scatter plot", selected: true })
  expect(screen.queryByRole("tab", { name: "Careers" })).toBeNull()
  reply(...[1, 2, 3, 4].map((id) => person(id, `First${id} Last${id}`, [season(2020, { PTS_PG: id })])))
  await userEvent.click(screen.getByRole("button", { name: "Players" }))
  await userEvent.click(await screen.findByRole("tab", { name: "Careers" }))
  await userEvent.click(screen.getByRole("button", { name: "Teams" }))
  expect(address).toBe("/diagrams?of=teams")
  back()
  await waitFor(() => expect(address).toBe("/diagrams?type=career"))
})

it("says when four are chosen, when there are no careers, and tries again", async () => {
  fake.broken = /careers/
  reply(...[1, 2, 3, 4].map((id) => person(id, `First${id} Last${id}`, [season(2020, { PTS_PG: id })])))
  open("/diagrams?type=career&ids=1,2,3,4")
  await screen.findByRole("alert")
  fake.broken = /^$/
  await userEvent.click(screen.getByRole("button", { name: "Try again" }))
  await title("Points per game, season by season")
  expect(screen.getByText("4 is the most here.")).toBeTruthy()
  expect(new Set([...drawing().querySelectorAll("circle[r='5.5']")].map((c) => c.getAttribute("fill"))).size).toBe(4)
})

it("has no season in the title of careers, which show them all", async () => {
  players()
  reply(person(2544, "LeBron James", [season(2003, { PTS_PG: 21 })]))
  open("/diagrams?type=career&season=2015-16")
  await title("Points per game, season by season")
  expect(document.title).toBe("Diagrams · TheStatsMerchant")
})

it("leaves no room for a subtitle that is not there", () => {
  const draw = () => ({ height: 100, body: null, spots: [] })
  const height = (subtitle: string) => {
    const { container, unmount } = render(<PictureSvg picture={{ title: "A", subtitle, notes: [], draw }} width={600} scale={1} colors={{}} />)
    const tall = Number(container.querySelector("svg")!.getAttribute("height"))
    unmount()
    return tall
  }
  expect(height("One line") - height("")).toBe(19)
})

// Head to head

it("says who of two is ahead by what is shown, and not with a missing number or against someone who is not ranked", () => {
  const pair = (a: object, b: object, ranked = [50, 50]) => [row(1, a, { PTS_PG: ranked[0], TOV_PG: ranked[0] }), row(2, b, { PTS_PG: ranked[1], TOV_PG: ranked[1] })] as [Row, Row]
  const ahead = (c: typeof PTS, ...of: Parameters<typeof pair>) => aheadIn("players", pair(...of), c, "game")
  expect([ahead(PTS, { PTS_PG: 30 }, { PTS_PG: 20 }), ahead(PTS, { PTS_PG: 20 }, { PTS_PG: 30 }), ahead(PTS, { PTS_PG: -1 }, { PTS_PG: 0 })]).toEqual([0, 1, 1])
  expect([ahead(TOV, { TOV_PG: 3 }, { TOV_PG: 2 }), ahead(TOV, { TOV_PG: 0 }, { TOV_PG: 2 })]).toEqual([1, 0]) // low is good
  expect([ahead(PTS, { PTS_PG: 20.01 }, { PTS_PG: 20.04 }), ahead(PTS, { PTS_PG: 20 }, { PTS_PG: null }), ahead(PTS, {}, {})]).toEqual([null, null, null])
  const none = null as unknown as number
  expect([ahead(PTS, { PTS_PG: 30 }, { PTS_PG: 20 }, [none, 50]), ahead(PTS, { PTS_PG: 30 }, { PTS_PG: 20 }, [none, none])]).toEqual([null, 0])
})

it("compares two players in stats that every season has", () => {
  for (const g of DUELS) for (const s of g.stats) expect(stat("players", s)).toMatchObject({ group: "calculated" })
  for (const g of DUELS) expect(new Set(g.stats).size).toBe(8)
})

it("makes long names smaller, and breaks them at a hyphen before they are too small", () => {
  const sizes = [26, 20, 14], fits = (names: string[], width: number) => { const f = fitNames(names, width, sizes); expect(f.lines.flat().every((l) => textWidth(l, f.size) <= width)).toBe(true); return f }
  expect(fits(["Al Bo", "Bo Berg"], 300)).toEqual({ size: 26, lines: [["Al Bo"], ["Bo Berg"]] })
  expect(fits(["Al Bo", "Giannis Antetokounmpo"], 148).size).toBeLessThan(26) // both get the size of the longer one
  expect(fits(["Bartholomew Featherstonehaugh-Smith", "Al Bo"], 148).lines).toEqual([["Bartholomew", "Featherstonehaugh-", "Smith"], ["Al Bo"]])
  expect(fitNames(["X".repeat(80)], 100, sizes).lines).toEqual([["X".repeat(80)]]) // nothing can be done
})

it("draws the bars of two from zero towards their sides, with a box around the number that is ahead", () => {
  const rows = [{ column: PTS, values: [30, 15], percentiles: [99, 50], ahead: 0 as const }, { column: TOV, values: [4, 1], percentiles: [5, 90], ahead: 1 as const },
    { column: stat("players", "BPM"), values: [-2, 0], percentiles: [20, null], ahead: 1 as const }, { column: stat("players", "FG3_PCT"), values: [null, 0.4], percentiles: [null, 60], ahead: null }]
  const sides = [{ name: "Ann Čapek", team: "BOS" }, { name: "Old Timer", team: "SEA" }]
  for (const width of [311, 912]) {
    const drawn = duel({ sides, rows, mode: "game" })(width), e = svg(drawn)
    const thick = width < 560 ? 10 : 18, rects = [...e.querySelectorAll("rect")].map((r) => ({ x: Number(r.getAttribute("x")), w: Number(r.getAttribute("width")), h: Number(r.getAttribute("height")), fill: r.getAttribute("fill") }))
    const bar = rects.filter((r) => r.h === thick)
    expect(bar.map((b) => b.fill)).toEqual(["var(--accent)", "var(--bar)", "var(--bar)", "var(--accent)", "var(--bar)"]) // none below or at zero, or without a number
    expect(bar[0].w).toBeCloseTo(2 * bar[1].w)
    expect(bar[2].w).toBeCloseTo(4 * bar[3].w)
    expect([bar[0].x, bar[4].x + bar[4].w]).toEqual([expect.closeTo(0), expect.closeTo(width)])
    expect(rects.filter((r) => r.h === 28)).toHaveLength(3)
    expect(words(e)).toEqual(expect.arrayContaining(["Ahead in 1 of 4", "Ahead in 2 of 4", "BOS", "SEA", "30.0", "−2.0", "0.0", "–", "40.0%"]))
    expect(words(e).join(" ")).toMatch(/Turnovers.*low is good/)
    expect([...e.querySelectorAll("image")].map((i) => i.getAttribute("href"))).toEqual(["/logos/BOS.svg?v=2"]) // Seattle has no logo
    expect(drawn.spots[0]).toMatchObject({ name: "Points per game", row: true, text: ["Ann Čapek: 30.0, better than 99%", "Old Timer: 15.0, better than 50%"] })
    expect(drawn.spots[2].text[1]).toBe("Old Timer: 0.0")
    expect(e.innerHTML).not.toContain("NaN")
  }
  expect(words(svg(duel({ sides, rows: rows.slice(3), mode: "game" })(311))).join(" ")).not.toContain("Ahead")
})

const found = async (box: RegExp, name: string) => {
  await userEvent.type(screen.getByRole("combobox", { name: box }), name)
  await userEvent.click(await screen.findByRole("option", { name: new RegExp(name, "i") }))
}

it("starts with the two best, and lets one be replaced without touching the other", async () => {
  players()
  open("/diagrams")
  await userEvent.click(await screen.findByRole("tab", { name: "Head to head" }))
  await title("Ann Čapek vs. Bo Berg")
  expect(address).toBe("/diagrams?type=duel")
  expect(words(drawing())).toEqual(expect.arrayContaining(["Ann Čapek", "Bo Berg", "30.0", "Ahead in 2 of 8", "Ahead in 1 of 8"]))
  expect((await numbers())[0]).toEqual(["Points per game", "30.0", "60", "20.0", "40"])
  fake.replies["/api/search"] = { teams: [], players: SOME.filter((p) => p.id === 13 || p.id === 11) }
  await userEvent.type(screen.getByRole("combobox", { name: "First player: Ann Čapek" }), "c")
  await screen.findByRole("option", { name: /Cy Young/ })
  expect(screen.queryByRole("option", { name: /Čapek/ })).toBeNull() // nobody can be there twice
  await userEvent.click(screen.getByRole("option", { name: /Cy Young/ }))
  await title("Cy Young vs. Bo Berg")
  expect(address).toBe("/diagrams?type=duel&ids=13%2C12")
  const box = screen.getByRole("combobox", { name: "First player: Cy Young" })
  expect(box.getAttribute("placeholder")).toBe("Cy Young") // and not what the box says while someone types
  await found(/^Second player: Bo Berg/, "Čapek")
  await title("Cy Young vs. Ann Čapek")
  back()
  await title("Cy Young vs. Bo Berg")
})

it("has other stats to compare, in the address", async () => {
  players()
  open("/diagrams?type=duel&ids=12,11")
  await title("Bo Berg vs. Ann Čapek") // in the order of the address
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Stats" }), "Scoring")
  await waitFor(() => expect(words(drawing()).join(" ")).toContain("Free throws attempted"))
  expect(address).toBe("/diagrams?type=duel&ids=12%2C11&group=scoring")
  expect(fake.asked.at(-1)).toMatch(/columns=PTS_PG,FG_PCT,FG3M_PG,FG3_PCT,FTA_PG,FT_PCT,EFG_PCT,TS_PCT,RATING&percentiles=true$/)
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Stats" }), "Impact")
  expect(await screen.findByText("There are not enough numbers for this diagram yet.")).toBeTruthy()
  await userEvent.click(screen.getByRole("button", { name: "Teams" }))
  await screen.findByRole("tab", { name: "Scatter plot", selected: true })
  expect(address).toBe("/diagrams?of=teams")
  expect(screen.queryByRole("tab", { name: "Head to head" })).toBeNull()
})

it("asks for another player when one is there twice, alone, or did not play in the season", async () => {
  players()
  open("/diagrams?type=duel&ids=11,11")
  expect(await screen.findByText("Choose another player to compare with Ann Čapek.")).toBeTruthy()
  expect(screen.queryByText(/^Someone in this address/)).toBeNull()
  await found(/^Second player$/, "berg")
  await title("Ann Čapek vs. Bo Berg")
  expect(address).toBe("/diagrams?type=duel&ids=11%2C12")
  cleanup()
  open("/diagrams?type=duel&ids=none")
  expect(await screen.findByText("Choose two players to start.")).toBeTruthy()
})

it("keeps the place of someone without stats in the season", async () => {
  open("/diagrams?type=duel&ids=11,14&season=2025-26") // only the second one played
  expect(await screen.findByText("Choose another player to compare with Old Timer.")).toBeTruthy()
  expect(screen.getByText(/^Someone in this address has no stats for this season/)).toBeTruthy()
  expect(screen.getByRole("combobox", { name: "Second player: Old Timer" })).toBeTruthy()
  expect(screen.getByRole("combobox", { name: "First player" }).getAttribute("placeholder")).toBe("First player")
  expect(fake.asked.some((a) => a.includes("VORP") && !a.includes("RATING") && a.includes("season=2025-26"))).toBe(true)
})

it("says why nobody is ahead of someone with too few minutes or shots", async () => {
  players()
  open("/diagrams?type=duel&ids=11,14")
  await title("Ann Čapek vs. Di Few")
  expect(screen.getByText("Di Few has too few minutes to be ranked, so nobody is ahead.")).toBeTruthy()
  expect(words(drawing()).join(" ")).not.toContain("Ahead")
  cleanup()
  clearAnswers()
  const shooter = { ...SOME[2], id: 15, name: "El Shy", FG3_PCT: 1, percentiles: { ...SOME[2].percentiles, FG3_PCT: null } }
  fake.replies["/api/players"] = { season: "2026-27", rows: [{ ...SOME[0], FG3_PCT: 0.4, percentiles: { ...SOME[0].percentiles, FG3_PCT: 80 } }, shooter] }
  open("/diagrams?type=duel&ids=11,15")
  await title("Ann Čapek vs. El Shy")
  expect(screen.getByText("El Shy has too few shots to be ranked in 3P%, so nobody is ahead there.")).toBeTruthy()
  cleanup()
  clearAnswers()
  fake.replies["/api/players"] = { season: "2026-27", rows: [SOME[3], { ...SOME[3], id: 16, name: "Fo Few", PTS_PG: 1 }] } // two of the same kind can be compared
  open("/diagrams?type=duel&ids=14,16")
  await title("Di Few vs. Fo Few")
  expect(screen.getByText("Fo Few has too few minutes to be ranked.")).toBeTruthy()
  expect(words(drawing())).toContain("Ahead in 1 of 8")
})

it("compares the last ten games, and tries again after a failure", async () => {
  fake.broken = /api\/players/
  open("/diagrams?type=duel&ids=11,12&season=last-10")
  await screen.findByRole("alert")
  fake.broken = /^$/
  players()
  await userEvent.click(screen.getByRole("button", { name: "Try again" }))
  await title("Ann Čapek vs. Bo Berg")
  expect(screen.getByText("2026-27, last 10 games · Per game")).toBeTruthy()
  await userEvent.click(screen.getByRole("button", { name: "Download image" }))
  const picture = vi.mocked(downloadPicture).mock.calls[0][0]
  const texts = words(render(<PictureSvg picture={picture} width={800} scale={2} colors={{}} />).container)
  expect(texts.filter((t) => t!.includes("Ann Čapek"))).toEqual(["Ann Čapek"]) // the names are only there once
  expect([texts[0], texts.at(-1)]).toEqual(["2026-27, last 10 games · Per game", "TheStatsMerchant"])
  expect(fileName(picture.title)).toBe("thestatsmerchant-ann-capek-vs-bo-berg.png")
})
