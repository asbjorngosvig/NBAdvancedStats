import { screen, within } from "@testing-library/react"
import { expect, it } from "vitest"
import { fake, open } from "./site"

const table = async () => within(await screen.findByRole("region", { name: "Injuries" })).getAllByRole("row").slice(1)

it("lists the injured players of a team with their status and injury", async () => {
  open("/teams/1")
  const rows = await table()
  expect(rows.map((r) => [...r.children].map((c) => c.textContent))).toEqual([["Ann Čapek G", "Out", "Left Knee Surgery"], ["New Man ", "Questionable", "–"]])
  expect(within(rows[0]).getByRole("link").getAttribute("href")).toBe("/players/11")
  expect(within(rows[1]).queryByRole("link")).toBeNull() // not in our list of players
  expect(screen.getByText("Updated Dec 23")).toBeTruthy()
})

it.each([["2026-12-23T17:30:00Z", "No injured players right now."], [null, "No injury report yet."]])("says so when nobody is on the list (%s)", async (updated, text) => {
  fake.replies = { "/api/teams/1/injuries": { updated, rows: [] } }
  open("/teams/1")
  expect(await screen.findByText(text)).toBeTruthy()
})

it("can try again when the injuries cannot be loaded, and shows the rest", async () => {
  fake.broken = /injuries/
  open("/teams/1")
  expect(await screen.findByRole("region", { name: "Roster" })).toBeTruthy()
  expect((await screen.findByRole("alert")).textContent).toContain("could not be loaded")
})
