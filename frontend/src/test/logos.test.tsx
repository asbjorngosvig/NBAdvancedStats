import { render, screen, waitFor } from "@testing-library/react"
import { readdirSync, readFileSync } from "node:fs"
import { MemoryRouter } from "react-router"
import { expect, it } from "vitest"
import { TeamMark } from "../components/TeamMark"
import { hasLogo } from "../lib/teams"
import { side, fake, game, open, PLAYERS, today } from "./site"

const TEAMS = "ATL BKN BOS CHA CHI CLE DAL DEN DET GSW HOU IND LAC LAL MEM MIA MIL MIN NOP NYK OKC ORL PHI PHX POR SAC SAS TOR UTA WAS".split(" ")
const FOLDER = "public/logos/"

it("has a small drawing for each of the 30 teams, and no others", () => {
  expect(readdirSync(FOLDER).sort()).toEqual(TEAMS.map((t) => `${t}.svg`))
  expect(TEAMS.filter((t) => !hasLogo(t))).toEqual([])
  for (const team of TEAMS) {
    const text = readFileSync(`${FOLDER}${team}.svg`, "utf8"), svg = new DOMParser().parseFromString(text, "image/svg+xml")
    expect([team, svg.documentElement.localName, svg.querySelector("parsererror")]).toEqual([team, "svg", null])
    expect([team, [...svg.querySelectorAll("*")].filter((e) => !["svg", "path"].includes(e.localName)).length, text.length < 12_000]).toEqual([team, 0, true]) // only shapes
    const [, , width, height] = svg.documentElement.getAttribute("viewBox")!.split(" ").map(Number)
    expect([team, width]).toEqual([team, height])
    expect([team, svg.documentElement.getAttribute("viewBox")]).toEqual([team, "0 0 100 100"])
    const colors = new Set([...svg.querySelectorAll("path")].flatMap((path) =>
      [path.getAttribute("fill"), path.getAttribute("stroke")].filter((c) => c?.startsWith("#"))))
    expect(colors.has("#ffffff"), team).toBe(true)
    expect(colors.size, team).toBeGreaterThanOrEqual(3)
  }
})

it.each([["LAL", "/logos/LAL.svg?v=2", "LAL"], ["SEA", undefined, "SEA"], [null, undefined, "TBD"], ["toString", undefined, "toString"]])("shows the logo before %s when there is one", (team, src, text) => {
  const { container } = render(<MemoryRouter><TeamMark team={team} id={7} /></MemoryRouter>)
  expect([container.querySelector("img")?.getAttribute("src"), container.textContent, container.querySelector("a")!.getAttribute("href")]).toEqual([src, text, "/teams/7"])
})

it("has the logos in the bar with the games", async () => {
  fake.extraGames = [game(today, { id: "real", home: { ...side(7), team: "LAL" }, away: { ...side(8), team: "BOS" } })]
  open("/glossary")
  await waitFor(() => expect(screen.getAllByText("LAL").length).toBeGreaterThan(0))
  const srcs = [...document.querySelectorAll('img[src^="/logos/"]')].map((i) => i.getAttribute("src"))
  expect(srcs).toEqual(["/logos/BOS.svg?v=2", "/logos/LAL.svg?v=2"])
})

it.each([["/", "li"], ["/players", "tr"], ["/leaders", "li"]])("only has the letters of the team beside players on %s", async (path, row) => {
  fake.replies = { "/api/players": { season: "2026-27", rows: PLAYERS.map((p) => ({ ...p, team: "BOS" })) } }
  open(path)
  const rows = (await screen.findAllByRole("link", { name: "Ann Čapek" })).map((a) => a.closest(row)).filter((r) => r !== null)
  expect(rows.length).toBeGreaterThan(0)
  for (const r of rows) expect([r.textContent?.includes("BOS"), r.querySelectorAll("img").length]).toEqual([true, 0])
})

it("keeps the logos in lists of teams", async () => {
  fake.replies = { "/api/teams": { season: "2026-27", rows: [{ id: 1, name: "Boston Celtics", team: "BOS", W: 20, percentiles: {} }] } }
  open("/teams")
  const name = await screen.findAllByRole("link", { name: "Boston Celtics" })
  expect(name.at(-1)!.closest("tr")!.querySelector("img")!.getAttribute("src")).toBe("/logos/BOS.svg?v=2")
})
