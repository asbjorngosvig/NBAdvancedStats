import { render, screen, waitFor } from "@testing-library/react"
import { readdirSync, readFileSync } from "node:fs"
import { MemoryRouter } from "react-router"
import { expect, it } from "vitest"
import { TeamMark } from "../components/TeamMark"
import { hasLogo } from "../lib/teams"
import { side, fake, game, open, today } from "./site"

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
  }
})

it.each([["LAL", "/logos/LAL.svg", "LAL"], ["SEA", undefined, "SEA"], [null, undefined, "TBD"], ["toString", undefined, "toString"]])("shows the logo before %s when there is one", (team, src, text) => {
  const { container } = render(<MemoryRouter><TeamMark team={team} id={7} /></MemoryRouter>)
  expect([container.querySelector("img")?.getAttribute("src"), container.textContent, container.querySelector("a")!.getAttribute("href")]).toEqual([src, text, "/teams/7"])
})

it("has the logos in the bar with the games", async () => {
  fake.extraGames = [game(today, { id: "real", home: { ...side(7), team: "LAL" }, away: { ...side(8), team: "BOS" } })]
  open("/glossary")
  await waitFor(() => expect(screen.getAllByText("LAL").length).toBeGreaterThan(0))
  const srcs = [...document.querySelectorAll('img[src^="/logos/"]')].map((i) => i.getAttribute("src"))
  expect(srcs).toEqual(["/logos/BOS.svg", "/logos/LAL.svg"])
})
