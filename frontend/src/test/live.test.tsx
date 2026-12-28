import { act, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { gameState, isPlaying } from "../components/GamesBar"
import { addDays, showTime } from "../lib/dates"
import { fake, game, open, PLAYED, side, today } from "./site"

const hoursAgo = (n: number) => new Date(Date.now() - n * 3_600_000).toISOString()
// It is always noon, so that games a few hours away are today as well.
const NOON = Date.parse(`${today}T12:00:00`), AT = new Date(NOON - 300_000).toISOString()
const score = (id: string, changes: object = {}) => ({ id, status: "live", status_text: "3rd Qtr", updated_at: AT, home: { score: 64, periods: [30, 34] }, away: { score: 70, periods: [40, 30] }, ...changes })
const scores = (...games: object[]) => { fake.replies["/api/live"] = { games } }
const bar = () => within(screen.getByRole("region", { name: "Games by day" }))
const games = () => bar().queryAllByRole("link").map((l) => l.getAttribute("aria-label")).filter((l) => l)
const asked = () => fake.asked.filter((a) => a.includes("/api/live")).length

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: NOON }); fake.noGames = true })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

it("says how far a game is with the time of the score, also when it takes very long", () => {
  const g = game(today, { start: hoursAgo(4), status: "live", status_text: "2nd OT", score_at: AT })
  expect(gameState(g)).toBe(`2nd OT at ${showTime(AT)}`)
  expect(gameState({ ...g, status_text: "Half" })).toBe(`Halftime at ${showTime(AT)}`)
  expect(gameState({ ...g, score_at: undefined })).toBe("Result to come")
  expect([isPlaying(g), isPlaying({ ...g, status: "final" }), isPlaying({ ...g, score_at: undefined })]).toEqual([true, false, false])
})

it("shows the score of a game being played in the bar, on the schedule and for the next game", async () => {
  fake.extraGames = [game(today, { id: "now", start: hoursAgo(1.5) })]
  scores(score("now"))
  open("/schedule")
  const state = `3rd Qtr at ${showTime(AT)}`
  await waitFor(() => expect(bar().getByRole("link", { name: `T2 70 ${state} 64 T1` })).toBeTruthy())
  const line = within(await screen.findByRole("article"))
  expect(line.getByRole("link", { name: `T2 70 ${state} 64 T1` })).toBeTruthy()
  expect(line.getByText("64").className).toBe(line.getByText("70").className) // nobody has won yet
  const inBar = (n: string) => bar().getByText(n)
  expect(inBar("70").className).toBe(inBar("64").className)
  expect(inBar("70").childElementCount).toBe(0) // no arrow
  expect(asked()).toBe(1) // for the whole page
})

it("says 'In progress' when there is no score", async () => {
  fake.extraGames = [game(today, { id: "now", start: hoursAgo(1) })]
  open("/schedule")
  // React can paint the schedule before subscribing to live scores.
  await waitFor(() => {
    expect(games()).toEqual(["T2 In progress T1"])
    expect(asked()).toBe(1)
  })
})

it("asks for nothing when no game has begun", async () => {
  fake.extraGames = [game(today, { id: "later", start: new Date(Date.now() + 3_600_000).toISOString() }), game(today, { id: "over", status: "final", start: hoursAgo(3) })]
  open("/schedule")
  await waitFor(() => expect(games()).toHaveLength(2))
  expect(asked()).toBe(0)
})

it("changes by itself, keeps the last score when the server fails, and rests while the page is hidden", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON })
  fake.extraGames = [game(today, { id: "now", start: new Date(Date.now() + 90_000).toISOString() })]
  scores(score("now", { status_text: "1st Qtr" }))
  open("/schedule")
  const label = () => games()[0]
  const wait = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000))
  await waitFor(() => expect(label()).toMatch(/^T2 \d.* T1$/)) // when it starts
  expect(asked()).toBe(0)
  await wait(95)
  await waitFor(() => expect(label()).toContain("1st Qtr"))
  fake.broken = /\/api\/live/
  await wait(61)
  expect(asked()).toBe(2)
  expect(label()).toContain("1st Qtr")
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true)
  fake.broken = /^$/
  scores(score("now", { status: "final", status_text: "Final/OT", home: { score: 99, periods: [] }, away: { score: 101, periods: [] } }))
  await wait(300)
  expect(asked()).toBe(2)
  hidden.mockReturnValue(false)
  act(() => { document.dispatchEvent(new Event("visibilitychange")) })
  await waitFor(() => expect(label()).toBe("T2 101 Final/OT 99 T1"))
})

it("has the score and the quarters on the page of the game", async () => {
  fake.game = { ...PLAYED, id: "now", status: "scheduled", home_chance: 0.6, start: hoursAgo(1), home: { ...PLAYED.home, score: null, periods: [], stats: null, players: [] }, away: { ...PLAYED.away, score: null, periods: [], stats: null, players: [] } }
  scores(score("now"))
  open("/games/now")
  expect((await screen.findAllByText(`3rd Qtr at ${showTime(AT)}`)).length).toBeGreaterThan(0)
  const quarters = within(screen.getByRole("table", { name: "Points per quarter" })).getAllByRole("row").slice(1).map((r) => [...r.children].slice(1).map((c) => c.textContent))
  expect(quarters).toEqual([["40", "30", "70"], ["30", "34", "64"]])
  expect(screen.queryByText("(won)")).toBeNull()
  expect(await screen.findByRole("heading", { name: "Injuries" })).toBeTruthy() // of the preview, which stays
  expect(screen.queryByRole("group", { name: "Chance of winning" })).toBeNull()
})

it("keeps a game that has just ended in the schedule of the team, but not as the next game", async () => {
  fake.extraGames = [game(today, { id: "now", start: hoursAgo(2.6) }), game(today, { id: "next", start: new Date(Date.now() + 40 * 3_600_000).toISOString(), away: side(7) })]
  scores(score("now", { status: "final", status_text: "Final" }))
  open("/teams/1")
  await waitFor(() => expect(screen.getByRole("region", { name: "Next game" }).textContent).toContain("Team 7"))
  const rows = within(within(screen.getByRole("region", { name: "Schedule" })).getByRole("table")).getAllByRole("row").slice(1)
  expect(within(rows[0]).getAllByRole("cell").at(-1)!.textContent).toBe("L 70-64") // the winner's points first
  expect(within(rows[0]).getAllByRole("link")[0].getAttribute("href")).toBe("/games/now")
})

it("also keeps a game that ended after midnight in the schedule of the team", async () => {
  vi.setSystemTime(new Date(`${today}T00:30:00`))
  fake.extraGames = [game(addDays(today, -1), { id: "late", start: hoursAgo(2.6) })]
  scores(score("late", { status: "final", status_text: "Final" }))
  open("/teams/1")
  await waitFor(() => expect(screen.getByRole("region", { name: "Schedule" }).textContent).toContain("L 70-64"))
})

it.each([[1, "W 110-98"], [2, "L 110-98"]])("says who won in the schedule of team %i the morning after", async (team, text) => {
  fake.extraGames = [game(today, { id: "now", start: hoursAgo(8) })]
  if (team === 2) fake.replies["/api/teams/2"] = { ...side(2), standing: null, stats: {} }
  scores(score("now", { status: "final", status_text: "Final", home: { score: 110, periods: [] }, away: { score: 98, periods: [] } }))
  open(`/teams/${team}`)
  await waitFor(() => expect(screen.getByRole("region", { name: "Schedule" }).textContent).toContain(text))
})

it("keeps a final score until the schedule has it, but not one from the middle of an old game", async () => {
  fake.extraGames = [game(today, { id: "over", start: hoursAgo(11) }), game(today, { id: "stuck", start: hoursAgo(10) })]
  vi.setSystemTime(NOON + 8 * 3_600_000) // 19 and 18 hours after the start, on the same day
  scores(score("over", { status: "final", status_text: "Final" }), score("stuck"))
  open("/schedule")
  await waitFor(() => expect(games()).toEqual(["T2 70 Final 64 T1", "T2 Result to come T1"]))
})

it("keeps the result on an open page when the API stops sending it", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON })
  fake.extraGames = [game(today, { id: "over", start: hoursAgo(3) })]
  scores(score("over", { status: "final", status_text: "Final" }))
  open("/schedule")
  await waitFor(() => expect(games()).toEqual(["T2 70 Final 64 T1"]))
  scores() // the schedule has it now, but this page has the schedule from before
  await act(() => vi.advanceTimersByTimeAsync(61_000))
  expect(asked()).toBe(2)
  expect(games()).toEqual(["T2 70 Final 64 T1"])
})

it("notices the start of a game on a page that was opened days before", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOON })
  fake.game = { ...PLAYED, id: "now", status: "scheduled", start: hoursAgo(-49), home: { ...PLAYED.home, score: null, periods: [], stats: null, players: [] }, away: { ...PLAYED.away, score: null, periods: [], stats: null, players: [] } }
  scores(score("now"))
  open("/games/now")
  await screen.findByRole("heading", { level: 1 })
  expect(asked()).toBe(0)
  await act(() => vi.advanceTimersByTimeAsync(49 * 3_600_000 + 2000))
  expect((await screen.findAllByText(/^3rd Qtr at/)).length).toBeGreaterThan(0)
})

it("shows the score for the next game of a team", async () => {
  fake.extraGames = [game(today, { id: "now", start: hoursAgo(1) })]
  scores(score("now"))
  open("/teams/1")
  const next = async () => (await screen.findByRole("region", { name: "Next game" })).textContent
  await waitFor(async () => expect(await next()).toContain("70–64"))
})
