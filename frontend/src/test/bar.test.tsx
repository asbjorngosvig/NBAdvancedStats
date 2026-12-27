import { cleanup, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"
import { gameState } from "../components/GamesBar"
import { clearAnswers } from "../lib/api"
import { addDays, localDay, showDay, visitorDay } from "../lib/dates"
import { fake, address, today, side, game, open, label, gamesBar } from "./site"

const noon = (days: number) => new Date(`${addDays(today, days)}T12:00:00`).toISOString()
const dayButton = () => gamesBar().getByRole("button", { name: /^Calendar, now/ })
const shows = (day: string) => expect(dayButton().getAttribute("aria-label")).toMatch(new RegExp(`${label(day).source}$`))
const boxes = () => gamesBar().queryAllByRole("listitem").map((l) => l.textContent)
const press = (name: string) => userEvent.click(gamesBar().getByRole("button", { name }))

it("has a box for every game of the day, with the visiting team first and an arrow at the winner", async () => {
  fake.extraGames = [game(addDays(today, 1), { id: "x", start: noon(1), away: side(3), home: side(4) }),
    game(addDays(today, 1), { id: "p", start: noon(1), status: "postponed" })]
  open("/players")
  shows(today)
  expect(await gamesBar().findByText("No games on this day")).toBeTruthy()
  await press("Day before")
  shows(addDays(today, -1))
  await waitFor(() => expect(boxes()).toEqual(["Final/OTT299T1101"]))
  const link = gamesBar().getByRole("link", { name: "T2 99 Final/OT 101 T1" })
  expect(link.getAttribute("href")).toBe(`/schedule?day=${addDays(today, -1)}`)
  expect(["T2", "T1"].map((name) => gamesBar().getByRole("link", { name }).getAttribute("href"))).toEqual(["/teams/2", "/teams/1"])
  expect(["101", "99"].map((score) => gamesBar().getByText(score).className.includes("font-bold"))).toEqual([true, false])
  await press("Day after")
  await press("Day after")
  await waitFor(() => expect(boxes()).toHaveLength(2))
  expect(boxes()[0]).toMatch(/^0?12[:.]00.*T39-6T49-6$/)
  expect(boxes()[1]).toMatch(/^Postponed/)
  expect(address).toBe("/players") // the page itself stays
})

it("keeps the day when another page opens", async () => {
  open("/players")
  await press("Day before")
  await userEvent.click(screen.getByRole("link", { name: "Standings" }))
  expect(address).toBe("/standings")
  shows(addDays(today, -1))
})

it("also shows a game today that is still played since before midnight", async () => {
  fake.extraGames = [game(addDays(today, -1), { id: "late", start: null, status: "live", home: side(5) }), game(today, { id: "today", start: null, home: side(6) })]
  open("/players")
  await waitFor(() => expect(boxes()).toHaveLength(2))
  expect(boxes()[0]).toMatch(/^In progress.*T5/)
  await press("Day before")
  await waitFor(() => expect(boxes()).toHaveLength(2)) // with the one that has ended
  await press("Day before")
  await waitFor(() => expect(boxes()).toHaveLength(0))
})

it("can be used with the keyboard, and closes the calendar on a click elsewhere", async () => {
  open("/players")
  const calendar = () => gamesBar().queryByRole("dialog")
  dayButton().focus()
  await userEvent.keyboard("{Enter}")
  expect(calendar()!.contains(document.activeElement)).toBe(true)
  await userEvent.keyboard("{Escape}")
  expect(calendar()).toBeNull()
  expect(document.activeElement).toBe(dayButton())
  await userEvent.keyboard("{Enter}")
  within(calendar()!).getByRole("button", { name: "Today" }).focus()
  await userEvent.keyboard("{Enter}")
  expect(calendar()).toBeNull()
  expect(document.activeElement).toBe(dayButton())
  await userEvent.click(dayButton())
  await userEvent.click(await screen.findByRole("heading", { level: 1 }))
  expect(calendar()).toBeNull()
})

it("opens the calendar on the month of the day, and goes to the day chosen there", async () => {
  open("/schedule?day=2026-11-18")
  await userEvent.click(dayButton())
  const calendar = within(gamesBar().getByRole("dialog"))
  expect(calendar.getByText("November 2026")).toBeTruthy()
  await userEvent.click(calendar.getByRole("button", { name: "Next month" }))
  await userEvent.click(calendar.getByRole("button", { name: /^December 3,/ }))
  expect(address).toBe("/schedule?day=2026-12-03")
  shows("2026-12-03")
  expect(gamesBar().queryByRole("dialog")).toBeNull()
})

it("shows today on the schedule when no day is asked for, also after another day was chosen elsewhere", async () => {
  open("/players")
  await press("Day before")
  await userEvent.click(screen.getByRole("link", { name: "Schedule" }))
  expect(address).toBe("/schedule")
  shows(today)
})

it("keeps the schedule and the bar on the same day", async () => {
  const yesterday = addDays(today, -1)
  open(`/schedule?day=${yesterday}`)
  await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(2)) // the whole week
  shows(yesterday)
  await press("Day after")
  expect(address).toBe(`/schedule?day=${today}`)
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

it("shows the next games of a team on the visitor's own day, and says when one is being played", async () => {
  const start = new Date(Date.now() + 40 * 3_600_000).toISOString()
  fake.extraGames = [game(today, { id: "now", start: new Date(Date.now() - 3_600_000).toISOString() }), game(addDays(today, 1), { id: "late", start })]
  open("/teams/1")
  const rows = within(within(await screen.findByRole("region", { name: "Next games" })).getByRole("table")).getAllByRole("row").slice(1)
  expect(rows[0].textContent).toContain("In progress")
  expect(rows[1].textContent).toContain(showDay(localDay(start, today), { weekday: "short", month: "short", day: "numeric" }))
  expect(rows.some((r) => r.textContent!.includes("Final"))).toBe(false)
})

it("shows a game on the visitor's day when the American day is another one", async () => {
  const start = new Date(`${addDays(today, 1)}T12:00:00`) // noon tomorrow here
  fake.extraGames = [game(today, { id: "abroad", start: start.toISOString(), home: side(7) })]
  open(`/schedule?day=${addDays(today, 1)}`)
  const heading = await screen.findByRole("heading", { name: new RegExp(`${label(visitorDay(start)).source}.*1 game$`) })
  expect(within(heading.parentElement!).getByRole("link", { name: "Team 7" })).toBeTruthy()
  expect(within(heading.parentElement!).getByText(/^0?12[:.]00/)).toBeTruthy() // without a weekday
  shows(addDays(today, 1))
  await waitFor(() => expect(boxes()).toEqual([expect.stringContaining("T7")]))
})

it("says when the chosen day has no games", async () => {
  open(`/schedule?day=${today}`)
  expect((await within(screen.getByRole("main")).findByText(/^No games on/)).textContent).toContain(showDay(today, { weekday: "long", month: "long", day: "numeric" }))
  expect(screen.getAllByRole("article")).toHaveLength(1)
})

it("does not go past the season in the calendar", async () => {
  open("/players")
  await userEvent.click(gamesBar().getByRole("button", { name: /^Calendar/ }))
  const calendar = within(gamesBar().getByRole("dialog"))
  for (const [name, last] of [["Next month", "June"], ["Previous month", "September"]]) {
    const button = calendar.getByRole("button", { name })
    for (let i = 0; i < 12; i++) await userEvent.click(button)
    expect(button.getAttribute("aria-disabled")).toBe("true")
    expect(document.activeElement).toBe(button) // the keyboard keeps its place
    expect(calendar.getByText(new RegExp(`^${last} `))).toBeTruthy()
  }
})

const nextGame = async () => (await screen.findByRole("region", { name: "Next game" })).textContent

it.each(["/players/11", "/teams/1"])("shows the closest game on %s, but not one that was postponed", async (page) => {
  fake.extraGames = [game(addDays(today, 1), { id: "off", start: noon(1), status: "postponed", away: side(8) }),
    game(addDays(today, 1), { id: "next", start: noon(1), away: side(7), national_tv: "NBA TV" })]
  open(page)
  const text = await nextGame()
  expect(text).toMatch(/Team 79-6.*Tomorrow0?12[:.]00.*US TV: NBA TV.*Team 19-6/)
  expect(text).not.toContain("Team 8")
  const region = within(screen.getByRole("region", { name: "Next game" }))
  expect(region.getByRole("link", { name: "Team 7" }).getAttribute("href")).toBe("/teams/7")
})

it("goes on to the next game when one from earlier today should be over", async () => {
  fake.extraGames = [game(today, { id: "over", start: new Date(Date.now() - 4 * 3_600_000).toISOString(), away: side(8) }),
    game(addDays(today, 1), { id: "next", start: noon(1), away: side(7) })]
  open("/players/11")
  expect(await nextGame()).toMatch(/Team 7.*Tomorrow/)
})

it("says when the next game is being played, has no time yet, or has teams that are not known", async () => {
  fake.extraGames = [game(today, { id: "now", start: new Date(Date.now() - 3_600_000).toISOString() })]
  open("/players/11")
  expect(await nextGame()).toContain("In progress")
  cleanup()
  clearAnswers()
  fake.extraGames = [game(addDays(today, 1), { id: "open", start: null, away: { ...side(7), id: null, team: null, name: null, wins: null } })]
  open("/players/11")
  expect(await nextGame()).toMatch(/TBD.*To be decided.*Time TBD/)
})

it("has no next game section when nothing is left to play", async () => {
  fake.noGames = true
  open("/players/11")
  await screen.findByRole("region", { name: "Game log" })
  expect(screen.queryByRole("region", { name: "Next game" })).toBeNull()
})
