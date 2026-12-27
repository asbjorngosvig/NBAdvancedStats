import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeAll, beforeEach, expect, it, vi } from "vitest"
import { DiagramView } from "../components/DiagramView"
import { bars, course, PictureSvg, radar, scatter, type Drawn } from "../components/Diagrams"
import type { GameRow } from "../components/Sections"
import type { Row } from "../lib/api"
import { around, choices, dayTicks, examples, LOG_STATS, nameOf, ordered, overlap, parseIds, percentileOf, placeLabels, rolling, START, textWidth, ticks, tickTexts, wrap, type LogStat } from "../lib/diagram"
import { downloadPicture, fileName } from "../lib/picture"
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
  expect([parseIds(null, 3), parseIds("", 3), parseIds("none", 3), parseIds("5,5,x,7,-1,8,9", 3)]).toEqual([null, null, [], [5, 7, 8]])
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
  const at = (d: string) => Date.parse(d), day = (t: { at: number }) => new Date(t.at).toISOString().slice(5, 10)
  expect(dayTicks(at("2026-10-20"), at("2027-01-15"), 8).map(day)).toEqual(["11-01", "12-01", "01-01"])
  expect(dayTicks(at("2026-12-01T20:00Z"), at("2026-12-09T20:00Z"), 4).map(day)).toEqual(["12-02", "12-04", "12-06", "12-08"])
  expect(wrap("one two three", 10, textWidth("one two", 10))).toEqual(["one two", "three"])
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
  const [best, worst] = drawn.spots
  expect(best.x).toBeGreaterThan(worst.x)
  expect(best.y).toBeLessThan(worst.y) // y goes down
  expect(best.text).toEqual(["120.0 offensive rating", "105.0 defensive rating"])
  const e = svg(drawn)
  expect([...e.querySelectorAll("image")].map((i) => i.getAttribute("href"))).toEqual(["/logos/BOS.svg", "/logos/NYK.svg"])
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
  const draw = (some: typeof points, s: LogStat = log("FG3_PCT")) => svg(course({ courses: [{ name: "Ann", points: some }], stat: s, size: 1 })(800))
  expect(draw(points).querySelector("path")!.getAttribute("d")!.match(/[ML]/g)).toEqual(["M", "M"])
  expect(draw(points.slice(0, 1)).innerHTML).not.toContain("NaN")
})

it("has the title, the season and the site in the image, at any length", () => {
  const picture = { title: "Usage rate and a very long name of another stat that needs more than a single line to fit", subtitle: "2026-27 · 30 teams", notes: ["A low number is good."], draw: () => ({ height: 100, body: <circle r={3} />, spots: [] }) }
  const e = render(<PictureSvg picture={picture} width={800} scale={2} colors={{ "--ink": "#123456" }} />).container.querySelector("svg")!
  expect(Number(e.getAttribute("width"))).toBe(1600)
  const texts = words(e)
  expect(texts.slice(0, 2).join(" ")).toBe(picture.title)
  expect(texts.slice(2)).toEqual(["2026-27 · 30 teams", "A low number is good.", "NBAdvancedStats"])
  expect(e.style.getPropertyValue("--ink")).toBe("#123456")
  expect(fileName("Nikola Jokić: 3P%")).toBe("nbadvancedstats-nikola-jokic-3p.png")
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

it("shows only the chosen ones as bars, and says who has no number", async () => {
  fake.replies["/api/players"] = { season: "2026-27", rows: [...SOME, { id: 15, name: "El None", team: "BOS", team_id: 1, PTS_PG: null }] }
  open("/diagrams?type=bars&ids=14,12,15,999")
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
  open("/diagrams?type=radar&stats=PTS,TS_PCT,TOV&ids=14,11,12,13")
  await title("Di Few, Ann Čapek and Bo Berg") // three at most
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
  expect(await numbers()).toEqual([["Dec 23", "T1 vs. T2", "Ann Čapek", "31.0"], ["Dec 21", "T1 @ T3", "Ann Čapek", "10.0"]])
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Stat" }), "FG_PCT")
  await waitFor(() => expect(words(drawing())).toContain("Field goal percentage"))
  expect(address).toBe("/diagrams?type=line&ids=11&games=1&stat=FG_PCT")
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
  await title("Defensive rating")
  await userEvent.click(screen.getByRole("button", { name: "Players" }))
  expect(address).toBe("/diagrams?type=bars")
  await title(/^Points per game/)
  back()
  await title("Defensive rating")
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
