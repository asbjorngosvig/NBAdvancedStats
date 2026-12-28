import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { MyTeam, mainGame } from "../components/MyTeam"
import { addDays, showTime } from "../lib/dates"
import { address, fake, game, gamesBar, go, open, side, today } from "./site"

const NOON = Date.parse(`${today}T12:00:00`), hours = (n: number) => new Date(NOON + n * 3_600_000).toISOString()
const card = () => within(screen.getByRole("region", { name: "My team" }))
const noCard = () => expect(screen.queryByRole("region", { name: "My team" })).toBeNull()
const chooser = () => screen.queryByRole("button", { name: "Choose my team" })
const star = () => screen.findByRole("button", { name: /^Make .* my team$/ })
const save = (id: string) => localStorage.setItem("my-team", id)
const gameLink = () => card().getAllByRole("link").find((l) => l.getAttribute("href")!.startsWith("/games/"))
const shows = (text: RegExp) => waitFor(() => expect(gameLink()?.textContent).toMatch(text))
const setItem = Storage.prototype.setItem, getItem = Storage.prototype.getItem

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: NOON }); fake.noGames = true })
afterEach(() => { vi.useRealTimers(); Object.assign(Storage.prototype, { setItem, getItem }) })

it("is chosen, replaced and removed with the star on the page of a team", async () => {
  open("/teams/1")
  expect((await star()).getAttribute("aria-pressed")).toBe("false")
  expect((await star()).getAttribute("aria-label")).toBe("Make Team 1 my team")
  await userEvent.click(await star())
  expect([(await star()).getAttribute("aria-pressed"), localStorage.getItem("my-team")]).toEqual(["true", "1"])
  act(() => go("/teams/2"))
  await screen.findByRole("button", { name: "Make Team 2 my team", pressed: false })
  await userEvent.click(await star())
  expect(localStorage.getItem("my-team")).toBe("2")
  act(() => go("/teams/1"))
  await screen.findByRole("button", { name: "Make Team 1 my team", pressed: false })
  act(() => go("/teams/2"))
  await userEvent.click(await screen.findByRole("button", { name: "Make Team 2 my team", pressed: true }))
  expect(localStorage.getItem("my-team")).toBeNull()
  act(() => go("/"))
  noCard()
  expect(chooser()).toBeTruthy()
})

it("is not a button on the page of a player", async () => {
  open("/players/11")
  await screen.findByRole("heading", { level: 1 })
  expect(screen.queryByRole("button", { name: /my team/ })).toBeNull()
})

it("is chosen on the front page with the keyboard, and never sent anywhere", async () => {
  open("/")
  chooser()!.focus()
  await userEvent.keyboard("{Enter}")
  const dialog = () => screen.queryByRole("dialog", { name: "Choose my team" })
  await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Team 1"))
  await userEvent.keyboard("{Escape}")
  expect([dialog(), document.activeElement]).toEqual([null, chooser()])
  await userEvent.keyboard("{Enter}{Tab}{Enter}")
  expect(localStorage.getItem("my-team")).toBe("2")
  expect(chooser()).toBeNull()
  expect(document.activeElement).toBe(screen.getByRole("region", { name: "My team" }))
  await waitFor(() => expect(card().getByRole("link", { name: /Team 2/ }).getAttribute("href")).toBe("/teams/2"))
  expect(card().getByRole("link", { name: /Team 2/ }).textContent).toMatch(/9-6.*1st in the West/)
  await waitFor(() => expect(fake.asked.some((a) => a.includes("status=final"))).toBe(true)) // there are no games, so it asks for everything
  expect(fake.asked.filter((a) => /team_id|teams\/\d/.test(a))).toEqual([])
})

it("closes the list of teams on a press elsewhere, and says when it can't be loaded", async () => {
  fake.broken = /standings/
  open("/")
  await userEvent.click(chooser()!)
  const dialog = within(screen.getByRole("dialog", { name: "Choose my team" }))
  await dialog.findByText(/Could not be loaded/)
  fake.broken = /^$/
  await userEvent.click(dialog.getByRole("button", { name: "Try again" }))
  await dialog.findByRole("button", { name: "Team 2" })
  await userEvent.click(screen.getByRole("heading", { level: 1 }))
  expect(screen.queryByRole("dialog")).toBeNull()
})

it("does not ask again once it is dismissed, also after a team was chosen and removed", async () => {
  const page = open("/")
  await userEvent.click(screen.getByRole("button", { name: "Never ask for my team" }))
  expect(chooser()).toBeNull()
  expect(document.activeElement).not.toBe(document.body)
  page.unmount()
  open("/teams/1")
  await userEvent.click(await star())
  await userEvent.click(await star())
  act(() => go("/"))
  expect(address).toBe("/")
  expect([chooser(), screen.queryByRole("region", { name: "My team" })]).toEqual([null, null])
})

it.each(["", "abc", "-1", "1.5", "0", "01", "{}", "null", "1 ", "99999999999999999999"])("counts a damaged value as no team: '%s'", async (saved) => {
  save(saved)
  open("/")
  noCard()
  expect(chooser()).toBeTruthy()
})

it("asks for a team when the saved one does not exist, in the space that was there for it", async () => {
  save("999")
  open("/")
  const space = screen.getByRole("region", { name: "My team" }).className.match(/mb-5 .*/)![0]
  await waitFor(noCard)
  await waitFor(() => expect(chooser()).toBeTruthy())
  expect(chooser()!.closest(".mb-5")!.className).toBe(space)
  expect(localStorage.getItem("my-team")).toBe("999") // the data could be what is wrong
})

it.each([["storing", ["setItem"]], ["storing and reading", ["setItem", "getItem"]]])("works for this visit when the browser blocks %s", async (_, blocked) => {
  for (const name of blocked) Object.assign(Storage.prototype, { [name]() { throw new DOMException("blocked", "SecurityError") } })
  open("/teams/1")
  await userEvent.click(await star())
  act(() => go("/"))
  await waitFor(() => expect(card().getByRole("link", { name: /Team 1/ })).toBeTruthy())
  act(() => go("/teams/1"))
  await userEvent.click(await screen.findByRole("button", { name: /^Make/, pressed: true }))
  act(() => go("/"))
  noCard()
  await userEvent.click(screen.getByRole("button", { name: "Never ask for my team" }))
  expect(chooser()).toBeNull()
  Object.assign(Storage.prototype, { setItem, getItem })
  expect(localStorage.length).toBe(0)
})

it("follows a choice in another tab, and storage that is cleared there", async () => {
  open("/")
  const other = (key: string | null, newValue: string | null) => act(() => { fireEvent(window, new StorageEvent("storage", { key, newValue })) })
  save("2")
  other("my-team", "2")
  await waitFor(() => expect(card().getByRole("link", { name: /Team 2/ })).toBeTruthy())
  save("1")
  other("my-team", "1")
  await waitFor(() => expect(card().getByRole("link", { name: /Team 1/ })).toBeTruthy())
  localStorage.clear()
  other(null, null)
  noCard()
  expect(chooser()).toBeTruthy()
})

it("picks the game being played, then one of the last hours, then the next", () => {
  const at = (id: string, start: number, changes = {}) => game(today, { id, start: hours(start), ...changes }), final = { status: "final" as const }
  const pick = (...games: ReturnType<typeof game>[]) => mainGame(games, NOON)?.id
  expect(pick(at("old", -20, final), at("next", 5), at("later", 30))).toBe("next")
  expect(pick(at("now", -1), at("next", 30))).toBe("now")
  expect(pick(at("now", -4, { status: "live", score_at: hours(0) }), at("next", 30))).toBe("now")
  expect(pick(at("over", -11.9, final), at("next", 30))).toBe("over")
  expect(pick(at("over", -12.1, final), at("next", 30))).toBe("next")
  expect(pick(at("missing", -5), at("next", 30))).toBe("missing") // its result is still to come
  expect(pick(at("moved", 5, { status: "postponed" }), at("next", 30))).toBe("next")
  expect(pick(at("moved", -1, { status: "postponed" }))).toBeUndefined()
  expect(pick(game(today, { id: "no time", start: null }), at("later", 30))).toBe("no time")
  expect(pick(game(addDays(today, -1), { id: "no time", start: null }))).toBeUndefined()
  expect(pick()).toBeUndefined()
})

it("has the next game with the day and time of the visitor", async () => {
  save("1")
  fake.extraGames = [game(today, { id: "moved", start: hours(3), status: "postponed" }), game(today, { id: "next", start: hours(26), home: side(4), away: side(1) }), game(today, { id: "later", start: hours(80) })]
  open("/")
  await shows(new RegExp(`^at.*Team 4Tomorrow${showTime(hours(26))}$`))
  expect(gameLink()!.getAttribute("href")).toBe("/games/next")
})

it("finds a next game that is far away, and only looks that far when it has to", async () => {
  save("1")
  fake.extraGames = [game(addDays(today, 3), { id: "others", home: side(3), away: side(4) }), game(addDays(today, 40), { id: "far", start: hours(24 * 40) })]
  open("/")
  await shows(new RegExp(`Team 2\\w+, \\w+ \\d+${showTime(hours(24 * 40))}$`))
  expect(gameLink()!.getAttribute("href")).toBe("/games/far")
  expect(fake.asked.filter((a) => a.includes("status=final"))).toEqual([])
})

it("has the score of the game being played, and its result when it is over", async () => {
  save("1")
  const live = (status: string, status_text: string) => ({ games: [{ id: "now", status, status_text, updated_at: hours(0), home: { score: 64, periods: [] }, away: { score: 70, periods: [] } }] })
  fake.extraGames = [game(today, { id: "now", start: hours(-1.5) }), game(today, { id: "later", start: hours(40) })]
  fake.replies["/api/live"] = live("live", "3rd Qtr")
  const page = open("/")
  await shows(new RegExp(`^vs\\..*Team 2T1 64–70 T23rd Qtr at ${showTime(hours(0))}$`))
  page.unmount()
  fake.extraGames[0] = game(today, { id: "now", start: hours(-3), status: "final", home: side(1, 101), away: side(2, 110) })
  const { clearAnswers } = await import("../lib/api")
  clearAnswers()
  open("/")
  await shows(/Team 2L 110-101Today$/)
})

it("says when a result is still to come", async () => {
  save("1")
  fake.extraGames = [game(today, { id: "now", start: hours(-5) })]
  open("/")
  await shows(/Result to comeToday$/)
})

it("has the last result when the season is over, and says when there is no game at all", async () => {
  save("1")
  const result = (days: number, own: number) => game(addDays(today, days), { id: `d${days}`, start: hours(24 * days), status: "final", home: side(1, own), away: side(2, 99) })
  fake.replies = {}
  const last = [game(addDays(today, -2), { id: "others", start: hours(-48), status: "final", home: side(3, 90), away: side(4, 80) }), result(-30, 104), result(-32, 80)]
  const plain = globalThis.fetch
  vi.stubGlobal("fetch", async (url: string) => url.includes("status=final") ? (fake.asked.push(url), new Response(JSON.stringify({ rows: last }))) : plain(url))
  const page = open("/")
  await shows(/Team 2W 104-99\w+, \w+ \d+$/)
  page.unmount()
  last.splice(1)
  const { clearAnswers } = await import("../lib/api")
  clearAnswers()
  open("/")
  await waitFor(() => expect(card().getByText("No upcoming games.")).toBeTruthy())
})

it("has the team without the standings, the standings without the games, and tries again", async () => {
  save("1")
  fake.extraGames = [game(today, { id: "next", start: hours(5) })]
  fake.broken = /standings/
  const page = open("/")
  await shows(/Today/)
  expect(card().getByRole("link", { name: "Team 1" })).toBeTruthy()
  page.unmount()
  const { clearAnswers } = await import("../lib/api")
  clearAnswers()
  fake.broken = /schedule/
  open("/")
  expect(await card().findByText(/1st in the East/)).toBeTruthy()
  fake.broken = /^$/
  await userEvent.click(await card().findByRole("button", { name: "Try again" }))
  await shows(/Today/)
})

it("is there with its full height before anything has loaded", () => {
  save("1")
  vi.stubGlobal("fetch", () => new Promise(() => {}))
  render(<MemoryRouter><MyTeam>Search</MyTeam></MemoryRouter>)
  expect(screen.getByRole("region", { name: "My team" }).className).toMatch(/ h-\[\d+px\] md:h-\[\d+px\]/)
  expect(chooser()).toBeNull()
})

it("comes first among the games of its day, where the others keep their order", async () => {
  save("6")
  fake.extraGames = [game(today, { id: "a", start: hours(1), home: side(3) }), game(today, { id: "b", start: hours(2), home: side(4) }),
    game(today, { id: "c", start: hours(3), away: side(6) }), game(addDays(today, 1), { id: "d", start: hours(25), home: side(5) })]
  open("/players")
  const order = () => gamesBar().getAllByRole("listitem").map((l) => within(l).getAllByRole("link")[0].getAttribute("href"))
  await waitFor(() => expect(order()).toEqual(["/games/c", "/games/a", "/games/b"]))
  act(() => { localStorage.removeItem("my-team"); fireEvent(window, new StorageEvent("storage", { key: "my-team" })) })
  expect(order()).toEqual(["/games/a", "/games/b", "/games/c"])
  await userEvent.click(gamesBar().getByRole("button", { name: "Day after" }))
  await waitFor(() => expect(order()).toEqual(["/games/d"]))
})

it.each(["/standings", "/standings?view=expected"])("has its row marked in %s, also for screen readers", async (path) => {
  fake.replies["/api/teams"] = { rows: [{ ...side(1), W: 9, L: 6, EXPECTED_W: 8 }, { ...side(2), W: 6, L: 9, EXPECTED_W: 7 }] }
  const page = open(path)
  await screen.findAllByRole("rowheader")
  expect(screen.queryByText(/my team/)).toBeNull()
  page.unmount()
  save("2")
  open(path)
  const rows = (await screen.findAllByRole("rowheader")).map((h) => h.closest("tr")!)
  const marked = rows.filter((r) => r.className.includes("bg-accent"))
  expect(marked).toHaveLength(1)
  expect(marked[0].textContent).toContain("Team 2, my team")
  expect(rows.map((r) => /Team \d/.exec(r.textContent)![0])).toEqual(["Team 1", "Team 2"]) // the order stays
})
