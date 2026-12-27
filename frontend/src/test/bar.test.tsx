import { cleanup, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"
import { gameState } from "../components/GamesBar"
import { clearAnswers } from "../lib/api"
import { addDays, localDay, showDay, visitorDay } from "../lib/dates"
import { fake, address, today, side, game, open, label, gamesBar } from "./site"

it("unfolds the scores of a day in the bar", async () => {
  open("/players")
  const bar = gamesBar()
  const yesterday = await bar.findByRole("button", { name: new RegExp(`${label(addDays(today, -1)).source}, 1 game$`) })
  expect(bar.queryByRole("group", { name: "Scores" })).toBeNull() // folded until asked for
  await userEvent.click(yesterday)
  expect(bar.getByRole("link", { name: /T2 99 Final\/OT 101 T1/ }).getAttribute("href")).toBe(`/games?day=${addDays(today, -1)}`)
  expect(["T2", "T1"].map((name) => bar.getByRole("link", { name }).getAttribute("href"))).toEqual(["/teams/2", "/teams/1"])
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
  fake.extraGames = [game(today, { id: "p", status: "postponed" }), game(today, { id: "s" })]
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
    return (await gamesBar().findByRole("link", { name })).closest("p")!.textContent
  }
  fake.extraGames = [game(today, { id: "later", start: inHours(2), home: side(5) }), game(today, { id: "soon", start: inHours(1), home: side(4) })]
  expect(await shown(/^Next game/)).toContain("T2 at T4")
  expect(gamesBar().getByRole("link", { name: "T4" }).getAttribute("href")).toBe("/teams/4")
  fake.extraGames.push(game(today, { id: "now", start: inHours(-1) }))
  expect(await shown(/^In progress/)).toBe("In progressT2 at T1")
  fake.extraGames.push(game(today, { id: "also now", start: inHours(-1) }))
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
  open(`/games?day=${addDays(today, 1)}`)
  const heading = await screen.findByRole("heading", { name: new RegExp(`${label(visitorDay(start)).source}.*1 game$`) })
  expect(within(heading.parentElement!).getByRole("link", { name: "Team 7" })).toBeTruthy()
  expect(within(heading.parentElement!).getByText(/^0?12[:.]00/)).toBeTruthy() // without a weekday
  expect(gamesBar().getByRole("button", { name: new RegExp(`${label(addDays(today, 1)).source}, 1 game$`) })).toBeTruthy()
  expect(gamesBar().getByRole("button", { name: new RegExp(`${label(today).source}, 0 games$`) })).toBeTruthy()
})

it("says when the chosen day has no games", async () => {
  open(`/games?day=${today}`)
  expect((await screen.findByText(/^No games on/)).textContent).toContain(showDay(today, { weekday: "long", month: "long", day: "numeric" }))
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
const noon = (days: number) => new Date(`${addDays(today, days)}T12:00:00`).toISOString()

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
