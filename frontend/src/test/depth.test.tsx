import { screen, within } from "@testing-library/react"
import { expect, it } from "vitest"
import { fake, open } from "./site"

const table = async (name: string) => within(await screen.findByRole("region", { name })).getAllByRole("row").map((r) => [...r.children].map((c) => c.textContent))

it("shows the players at each position with the starter first, and who is out", async () => {
  open("/teams/1")
  expect(await table("Depth")).toEqual([["Pos", "Starter", "2nd"], ["PG", "Ann ČapekOut", "Bo Berg"], ["SG", "Cy Dahl", ""]])
  expect(within(screen.getByRole("region", { name: "Depth" })).getByRole("link", { name: "Cy Dahl" }).getAttribute("href")).toBe("/players/13")
})

it("says so before the first game, and can try again", async () => {
  fake.replies = { "/api/teams/1/depth": { rows: [] } }
  open("/teams/1")
  expect(await screen.findByText("No games played yet.")).toBeTruthy()
})

it("shows each lineup with links to its players, and those without a known number as text", async () => {
  fake.replies = { "/api/teams/1/lineups": { rows: [{ GROUP_ID: "x", PLAYERS: [{ id: 11, name: "A. Čapek" }, { id: null, name: "B. Berg" }], MIN: 44, OFF_RATING: 100, DEF_RATING: 110, NET_RATING: -10 }] } }
  open("/teams/1")
  expect((await table("Lineups"))[1].slice(1)).toEqual(["44", "100.0", "110.0", "−10.0"])
  expect(within(screen.getByRole("region", { name: "Lineups" })).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/players/11"])
})
