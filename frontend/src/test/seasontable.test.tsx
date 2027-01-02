// The table with the seasons of a player.
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, expect, it } from "vitest"
import { address, fake, open } from "./site"

const line = (GP: number, PTS_PG: number, more: object = {}) => ({ GP, MIN_PG: 30, PTS_PG, REB_PG: 5, AST_PG: 4, FG_PCT: 0.5, FG3_PCT: 0.4, TS_PCT: 0.6, BPM: 1, ...more })
const ROWS = [
  { season: "2026-27", teams: ["T3", "T1"], stats: line(30, 20, { BPM: 5 }) },
  { season: "2025-26", teams: ["T1"], stats: line(10, 41, { FG3_PCT: null }) },
  { season: "2023-24", teams: ["T2"], stats: line(70, 15, { BPM: null }) },
]
const table = () => screen.findByRole("region", { name: "Season by season" })
const texts = async () => within(await table()).getAllByRole("row").slice(1).map((r) => [...r.children].map((c) => c.textContent))
const marked = async () => within(await table()).getAllByRole("link", { current: "page" }).map((l) => l.textContent)

beforeEach(() => { fake.replies = { "/api/players/11/seasons": { season: "2026-27", rows: ROWS } } })

it("has a row for each season, and the career from the top of the page at the bottom", async () => {
  open("/players/11")
  expect(await texts()).toEqual([
    ["2026-27", "T3T1", "30", "30.0", "20.0", "5.0", "4.0", "50.0", "40.0", "60.0", "+5.0"],
    ["2025-26", "T1", "10", "30.0", "41.0", "5.0", "4.0", "50.0", "–", "60.0", "+1.0"],
    ["2023-24", "T2", "70", "30.0", "15.0", "5.0", "4.0", "50.0", "40.0", "60.0", "–"],
    ["Career", "", "–", "–", "22.0", "–", "–", "50.0", "–", "60.0", "−1.3"]])
  expect(await marked()).toEqual(["2026-27"])
})

it("opens a season and marks it, and this season is the page without one", async () => {
  open("/players/11")
  await userEvent.click(within(await table()).getByRole("link", { name: "2025-26" }))
  expect(address).toBe("/players/11?season=2025-26")
  await waitFor(async () => expect(await marked()).toEqual(["2025-26"]))
  const rows = await texts()
  expect(rows.map((r) => r[0])).toEqual(["2026-27", "2025-26", "2023-24"])
  expect(fake.asked.filter((u) => u.endsWith("/seasons"))).toHaveLength(1)
  await userEvent.click(within(await table()).getByRole("link", { name: "2026-27" }))
  expect(address).toBe("/players/11")
})

it("marks no season for the last ten games", async () => {
  open("/players/11?season=last-10")
  expect(within(await table()).queryByRole("link", { current: "page" })).toBeNull()
})

it("sorts by every column with the career last and missing numbers before it", async () => {
  open("/players/11")
  const order = async () => (await texts()).map((r) => r[0])
  const press = async (name: RegExp) => userEvent.click(within(await table()).getByRole("button", { name }))
  await press(/PTS/)
  expect(await order()).toEqual(["2025-26", "2026-27", "2023-24", "Career"])
  await press(/BPM/)
  await press(/BPM/)
  expect(await order()).toEqual(["2025-26", "2026-27", "2023-24", "Career"])
  await press(/Season/)
  await press(/Season/)
  expect(await order()).toEqual(["2023-24", "2025-26", "2026-27", "Career"])
})

it("has no career row when the career is not known, and no table for one season", async () => {
  fake.replies = { "/api/players/12/seasons": { season: "2026-27", rows: ROWS }, "/api/players/13/seasons": { season: "2026-27", rows: ROWS.slice(0, 1) } }
  const { unmount } = open("/players/12")
  expect((await texts()).map((r) => r[0])).toEqual(["2026-27", "2025-26", "2023-24"])
  unmount()
  open("/players/13")
  await waitFor(() => expect(fake.asked).toContain("/api/players/13/seasons"))
  await screen.findByText("1 season, 1 game")
  expect(screen.queryByRole("region", { name: "Season by season" })).toBeNull()
})

it("says what the table covers for someone who does not play this season, and leads to those seasons", async () => {
  fake.replies = { "/api/players/14/seasons": { season: "2026-27", rows: [
    { season: "2015-16", teams: ["T1"], stats: line(66, 17.6) }, { season: "2005-06", teams: ["T1"], stats: line(1000, 35.4) }] } }
  open("/players/14")
  const text = "Stats for 2 regular seasons from 2005-06 to 2015-16, 1,066 games"
  expect(await screen.findByText(text)).toBeTruthy()
  expect((await texts()).map((r) => r[0])).toEqual(["2015-16", "2005-06"]) // none for this season
  expect(within(await table()).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/players/14?season=2015-16", "/players/14?season=2005-06"])
  expect(within(await table()).queryByRole("link", { current: "page" })).toBeNull()
  expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe("https://thestatsmerchant.com/players/14")
  expect(JSON.parse(document.querySelector('script[data-schema="profile"]')!.textContent!)).toMatchObject({ "@type": "Person", name: "Old Timer" })
})

it("does not say so for someone who plays", async () => {
  open("/players/11")
  await table()
  expect(screen.queryByText(/^Stats for/)).toBeNull()
})

it("says when the seasons could not be loaded", async () => {
  fake.broken = /\/seasons$/
  open("/players/11")
  expect((await screen.findByRole("heading", { name: "Season by season" })).closest("section")!.textContent).toContain("could not be loaded")
})
