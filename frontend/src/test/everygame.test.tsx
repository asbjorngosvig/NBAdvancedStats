// The bars and squares with every game of a season.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"
import { missedGames } from "../components/EveryGame"
import type { GameRow } from "../components/Sections"
import { addDays } from "../lib/dates"
import { address, fake, game, open, today } from "./site"

const row = (id: string, day: string, ours: number, theirs: number, more: object = {}) => ({ GAME_ID: id, GAME_DATE: day, START_UTC: null, MATCHUP: "T1 @ T2", TEAM_ID: 1,
  WL: ours > theirs ? "W" : "L", TEAM_SCORE: ours, OPP_SCORE: theirs, PLUS_MINUS: ours - theirs, PTS: 9, ...more }) as GameRow
const part = (name: string) => screen.findByRole("region", { name })
const slider = async (name: string) => within(await part(name)).getByRole("slider") as HTMLInputElement

const TEAM = [row("c", "2026-12-05", 90, 150), row("b", "2026-12-03", 100, 101), row("a", "2026-12-01", 115, 100)] // the latest first

it("has a bar for each game of a team in order, longer the bigger the margin, and lines for those that are left", async () => {
  fake.replies["/api/teams/1/games"] = { rows: [row("now", today, 50, 40, { WL: null }), ...TEAM] }
  fake.extraGames = [game(addDays(today, 5), { id: "cup", type: "Playoffs" })]
  open("/teams/1")
  const bars = [...(await part("Every game")).querySelectorAll<HTMLElement>("[data-bar]")]
  // 15 of 30 points is half of the upper half, a single point is as short as they get, and 60 is no longer than 30
  expect(bars.map((b) => [b.dataset.bar, b.className.includes("bg-good"), b.style.height])).toEqual([
    ["W", true, "max(4px, 25%)"], ["L", false, expect.stringMatching(/^max\(4px, 1\.66/)], ["L", false, "max(4px, 50%)"]])
  expect((await part("Every game")).querySelectorAll("[data-left]")).toHaveLength(1) // not the one of another part of the season
})

it("goes through the games with one stop for the keyboard, and opens one with Enter", async () => {
  fake.replies["/api/teams/1/games"] = { rows: TEAM }
  open("/teams/1")
  const range = await slider("Every game")
  expect(range.getAttribute("aria-label")).toBe("Games played, 1 won and 2 lost")
  expect([...(await part("Every game")).querySelectorAll("a")].every((a) => a.tabIndex === -1 && a.closest("[aria-hidden]"))).toBe(true)
  expect(within(await part("Every game")).queryByRole("link")).toBeNull()
  act(() => range.focus())
  expect(range.getAttribute("aria-valuetext")).toBe("Dec 5, at T2, lost 150-90")
  fireEvent.change(range, { target: { value: "0" } })
  expect(range.getAttribute("aria-valuetext")).toBe("Dec 1, at T2, won 115-100")
  expect(within(await part("Every game")).getByRole("link").getAttribute("href")).toBe("/games/a")
  await userEvent.keyboard("{Enter}")
  expect(address).toBe("/games/a")
})

it("shows a game under the mouse and opens it with a press, but a finger first chooses", async () => {
  fake.replies["/api/teams/1/games"] = { rows: TEAM }
  open("/teams/1")
  const card = await part("Every game"), bar = card.querySelector<HTMLElement>('[aria-hidden] a[href="/games/b"]')!
  await userEvent.hover(bar)
  expect(within(card).getByRole("link").textContent).toBe("Dec 3 @T2L101-100")
  await userEvent.unhover(bar)
  expect(within(card).queryByRole("link")).toBeNull()
  await userEvent.pointer([{ keys: "[TouchA]", target: bar }])
  expect(address).toBe("/teams/1")
  expect(within(card).getByRole("link").getAttribute("href")).toBe("/games/b")
  await userEvent.pointer([{ keys: "[TouchA]", target: bar }])
  expect(address).toBe("/games/b")
})

it("has no bars before the first game, for the last ten games or for an earlier season", async () => {
  fake.replies["/api/teams/1/games"] = { rows: [] }
  for (const [path, ready] of [["/teams/1", "Roster"], ["/teams/1?season=last-10", "Roster"], ["/teams/1?season=2025-26", "Roster"]]) {
    const { unmount } = open(path)
    await screen.findByRole("region", { name: ready })
    expect(screen.queryByRole("region", { name: "Every game" })).toBeNull()
    unmount()
  }
})

const LOG = [31.4, 29.6, 20, 12, 5, 4.4, -3.2, null].map((GAME_SCORE, i) => row(`p${i}`, `2026-11-0${i + 1}`, 100, 90, { GAME_SCORE }))

it("has a square with the Game Score for each game of a player, in five strengths", async () => {
  fake.replies["/api/players/11/games"] = { rows: LOG.toReversed() }
  fake.replies["/api/teams/1/games"] = { rows: [] }
  open("/players/11")
  const squares = [...(await part("Game Score")).querySelectorAll<HTMLElement>("[data-step]")]
  expect(squares.map((s) => `${s.textContent} ${s.dataset.step}`)).toEqual(["31 4", "30 4", "20 3", "12 2", "5 1", "4 0", "−3 0", "– 0"])
  expect(squares.map((s) => s.parentElement!.getAttribute("href"))).toEqual(LOG.map((g) => `/games/${g.GAME_ID}`))
  expect((await slider("Game Score")).getAttribute("aria-label")).toBe("Games, 8 played")
})

it("shows missed games as empty squares", async () => {
  fake.replies["/api/players/11/games"] = { rows: [TEAM[0], TEAM[2]].map((g) => ({ ...g, GAME_SCORE: 10 })) }
  fake.replies["/api/teams/1/games"] = { rows: TEAM }
  open("/players/11")
  const card = await part("Game Score")
  expect([...card.querySelectorAll("[data-step], [data-missed]")].map((s) => s.textContent)).toEqual(["10", "", "10"])
  const range = await slider("Game Score")
  expect(range.getAttribute("aria-label")).toBe("Games, 2 played and 1 missed")
  fireEvent.change(range, { target: { value: "1" } })
  expect(range.getAttribute("aria-valuetext")).toBe("Dec 3, at T2, did not play")
})

it("only counts a game as missed when the player was surely in the team", () => {
  const ids = (played: GameRow[], team: number | null = 1) => missedGames(played, TEAM, team).map((g) => g.GAME_ID)
  expect(ids([TEAM[2]])).toEqual(["c", "b"])
  expect(ids([TEAM[1]])).toEqual(["c"]) // not the one before the first
  expect(ids([TEAM[2], { ...TEAM[1], TEAM_ID: 3 }])).toEqual([]) // traded
  expect(ids([TEAM[2]], 2)).toEqual([]) // in another team now
  expect(ids([TEAM[2]], null)).toEqual([])
  expect(ids([])).toEqual([])
  expect(missedGames([TEAM[2]], [{ ...TEAM[0], WL: null }], 1)).toEqual([]) // is being played
})

it("still shows the squares when the games of the team cannot be loaded, but not for the last ten", async () => {
  fake.replies["/api/players/11/games"] = { rows: LOG }
  fake.broken = /teams\/1\/games/
  const { unmount } = open("/players/11")
  expect((await part("Game Score")).querySelectorAll("[data-step]")).toHaveLength(8)
  unmount()
  open("/players/11?season=last-10")
  await screen.findByRole("region", { name: "Last 10 games" })
  await waitFor(() => expect(screen.queryByRole("region", { name: "Game Score" })).toBeNull())
})
