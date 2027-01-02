// The pages with the leaders in one stat, and the links to them.
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, expect, it } from "vitest"
import { address, cells, fake, open } from "./site"

const TS = "/leaders/players/true-shooting-percentage", ORTG = "/leaders/teams/offensive-rating"
const board = (changes: object = {}) => ({
  glossary: "/glossary#players-TS_PCT",
  kind: "players", metric: "true-shooting-percentage", season: "2026-27", latest: "2026-27", seasons: ["2026-27", "2025-26", "2003-04"],
  label: "True Shooting Percentage", definition: "Shooting efficiency, all shots combined.", qualification: "At least 100 shots.", stat: "TS_PCT", unit: "TS%",
  schema: { "@type": "ItemList", name: "Bo </script> Berg" }, related: ["per", "true-shooting-percentage"],
  rows: [{ rank: 1, id: 12, name: "Bo Berg", team: "T2", team_id: 2, value: "65.1%", games: 17 }, { rank: 2, id: 11, name: "Ann Capek", team: "T1", team_id: 1, value: "60.0%", games: 30 }],
  ...changes,
})
const href = (name: string | RegExp, inside: HTMLElement = document.body) => within(inside).getByRole("link", { name }).getAttribute("href")
const nav = (name: string) => screen.getByRole("navigation", { name })
const statLinks = () => within(nav("Leaders by stat")).getAllByRole("link").map((l) => l.getAttribute("href"))

beforeEach(() => {
  fake.replies = {
    [`/api/leaderboards${TS.slice(8)}`]: board(),
    [`/api/leaderboards${TS.slice(8)}/2025-26`]: board({ season: "2025-26", rows: [
      { rank: 1, id: 14, name: "Old Timer", team: "T1", team_id: 1, value: "70.2%", games: 80 }, { rank: 1, id: 15, name: "Gone Team", team: "OLD", value: "70.2%", games: 71 }] }),
    [`/api/leaderboards${ORTG.slice(8)}`]: board({ kind: "teams", metric: "offensive-rating", label: "Offensive Rating", stat: "ORTG", unit: "ORTG",
      rows: [{ rank: 1, id: 1, name: "Team 1", team: "T1", value: "120.3", games: 30 }] }),
  }
})

it("shows the leaders of this season, with what the stat means and who counts", async () => {
  open(TS)
  expect(await screen.findByRole("heading", { level: 1, name: "NBA True Shooting Percentage Leaders, 2026-27" })).toBeTruthy()
  await waitFor(() => expect(document.title).toContain("NBA True Shooting Percentage Leaders, 2026-27"))
  const script = document.querySelector('script[data-schema="leaders"]')!.textContent!
  expect(script).not.toContain("</script>")
  expect(JSON.parse(script)).toEqual(board().schema)
  expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(`https://thestatsmerchant.com${TS}`)
  for (const text of ["Shooting efficiency, all shots combined.", "At least 100 shots.", "Source: NBA.com"]) expect(screen.getByText(text)).toBeTruthy()
  expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["#Rank", "Player", "Team", "TS%", "GP"])
  expect(screen.queryByRole("link", { name: /^Seasons of/ })).toBeNull() // the names lead there already
  expect(cells(/Bo Berg/)).toEqual(["1", "T2", "65.1%", "17"])
  const table = screen.getByRole("table")
  expect(href("Bo Berg", table)).toBe("/players/12")
  await waitFor(() => expect(href("T2", table)).toBe("/teams/2"))
  expect(href("Player leaders", nav("Breadcrumb"))).toBe("/leaders/players")
  expect(href("What the stat means")).toBe("/glossary#players-TS_PCT")
})

it("goes to an earlier season and back, and keeps it in the links", async () => {
  open(TS)
  await screen.findByRole("table")
  expect(within(nav("Seasons")).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual([TS, `${TS}/2025-26`, `${TS}/2003-04`])
  await userEvent.click(within(nav("Seasons")).getByRole("link", { name: "2025-26" }))
  expect(address).toBe(`${TS}/2025-26`)
  expect(await screen.findByRole("heading", { level: 1, name: "NBA True Shooting Percentage Leaders, 2025-26" })).toBeTruthy()
  await waitFor(() => expect(document.querySelector('meta[property="og:url"]')?.getAttribute("content")).toBe(`https://thestatsmerchant.com${TS}/2025-26`))
  expect(statLinks()).toEqual(["/leaders/players/per/2025-26"])
  expect(within(nav("Seasons")).getByRole("link", { current: "page" }).textContent).toBe("2025-26")
  const table = screen.getByRole("table")
  expect(href("Old Timer", table)).toBe("/players/14?season=2025-26")
  expect(href("Seasons of Old Timer", table)).toBe("/players/14") // all of them
  await waitFor(() => expect(href("T1", table)).toBe("/teams/1?season=2025-26"))
  expect(within(table).getByText("OLD").closest("a")).toBeNull() // a team that is not in the list
  expect(href("Player leaders", nav("Breadcrumb"))).toBe("/leaders/players?season=2025-26")
  expect(statLinks()).toContain("/leaders/players/per/2025-26")
  expect(statLinks()).not.toContain(`${TS}/2025-26`) // the page itself
  await userEvent.click(within(nav("Breadcrumb")).getByRole("link", { name: "True Shooting Percentage" }))
  expect(address).toBe(TS)
  expect(await screen.findByRole("heading", { level: 1, name: /2026-27$/ })).toBeTruthy()
})

it("has one address for this season", async () => {
  fake.replies[`/api/leaderboards${TS.slice(8)}/2026-27`] = board()
  open(`${TS}/2026-27`)
  await screen.findByRole("table")
  expect(address).toBe(TS)
})

it("shows teams without a second column for the team", async () => {
  open(ORTG)
  expect(await screen.findByRole("heading", { level: 1, name: "NBA Team Offensive Rating Leaders, 2026-27" })).toBeTruthy()
  expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["#Rank", "Team", "ORTG", "GP"])
  expect(cells(/Team 1/)).toEqual(["1", "120.3", "30"])
  expect(href("Team 1", screen.getByRole("table"))).toBe("/teams/1")
})

it("says so when nobody has played enough", async () => {
  fake.replies[`/api/leaderboards${TS.slice(8)}`] = board({ rows: [] })
  open(TS)
  expect(await screen.findByText("Nobody has played enough yet.")).toBeTruthy()
  expect(screen.queryByRole("table")).toBeNull()
})

it.each(["/leaders/players/nonsense", `${TS}/1950-51`])("explains that there is nothing at %s", async (path) => {
  open(path)
  expect(await screen.findByText("There are no leaders for this stat and season.")).toBeTruthy()
  expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeTruthy()
  expect(href("See all leaders")).toBe("/leaders/players")
})

it("has no leaders of anything but players and teams", async () => {
  open("/leaders/coaches/true-shooting-percentage")
  expect(await screen.findByRole("heading", { level: 1, name: "Page not found" })).toBeTruthy()
})

it("can try again when the leaders could not be loaded", async () => {
  fake.broken = /leaderboards/
  open(TS)
  const again = await screen.findByRole("button", { name: "Try again" })
  fake.broken = /^$/
  await userEvent.click(again)
  expect(await screen.findByRole("table")).toBeTruthy()
})

it("leads there from the cards with leaders, but only when the numbers are the same", async () => {
  open("/leaders/players")
  const card = () => screen.getByRole("region", { name: "True shooting" })
  await waitFor(() => expect(href(/^True shooting/, card())).toBe(TS))
  expect(href(/Full list/, card())).toBe("/players?view=shooting&sort=TS_PCT")
  expect(statLinks()).toContain("/leaders/players/per")
  await userEvent.click(screen.getByRole("button", { name: "Guards" }))
  await waitFor(() => expect(within(card()).queryByRole("link", { name: /^True shooting/ })).toBeNull())
})

it("keeps an earlier season on the way from the cards, and has no such pages for ten games", async () => {
  const { unmount } = open("/leaders/players?season=2025-26")
  await waitFor(() => expect(href(/^True shooting/, screen.getByRole("region", { name: "True shooting" }))).toBe(`${TS}/2025-26`))
  unmount()
  open("/leaders/players?season=last-10")
  const card = await screen.findByRole("region", { name: "True shooting" })
  expect(within(card).queryByRole("link", { name: /^True shooting/ })).toBeNull()
  expect(screen.queryByRole("navigation", { name: "Leaders by stat" })).toBeNull()
})

it("leads there from the glossary, for players and teams apart", async () => {
  open("/glossary")
  await screen.findByRole("heading", { level: 1 })
  expect(href(/Leaders/, document.getElementById("players-TS_PCT")!)).toBe(TS)
  expect(href(/Leaders/, document.getElementById("teams-DRTG")!)).toBe("/leaders/teams/defensive-rating")
})
