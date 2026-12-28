import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"
import { expectedRecords } from "../lib/expected"
import { address, back, fake, open, side } from "./site"

const team = (id: number, W: unknown, L: unknown, EXPECTED_W: unknown) => ({ ...side(id), team_id: id, W, L, EXPECTED_W })
const answer = (...rows: object[]) => { fake.replies["/api/teams"] = { season: "2026-27", rows } }
const rows = (table: HTMLElement) => within(table).getAllByRole("row").slice(1).map((r) => [within(r).getAllByRole("link").at(-1)!.textContent, ...within(r).getAllByRole("cell").map((c) => c.textContent)])

it("compares each record with the expected one, most wins above it first", () => {
  // 20 - 14.2 = 5.8 and 14 - 16.6 = -2.6. The whole games add up to the 31 that were played.
  const all = expectedRecords([team(1, 14, 17, 16.6), team(2, 20, 11, 14.2), team(3, 5, 5, 5)])
  expect(all.map((t) => [t.id, `${t.wins}-${t.losses}`, `${t.expectedWins}-${t.expectedLosses}`, Number(t.difference.toFixed(6))]))
    .toEqual([[2, "20-11", "14-17", 5.8], [3, "5-5", "5-5", 0], [1, "14-17", "17-14", -2.6]])
  expect(expectedRecords([team(1, 1, 0, 0.5)])[0]).toMatchObject({ expectedWins: 1, expectedLosses: 0 }) // not 1-1
})

it("leaves out teams without games or an expected record", () => {
  expect(expectedRecords([team(1, 0, 0, 0), team(2, 3, 1, null), team(3, null, null, 2), { ...side(4), team_id: 4 }])).toEqual([])
})

it("switches between the standings and the expected records, and keeps the choice in the address", async () => {
  answer(team(1, 14, 17, 16.6), team(2, 20, 11, 14.2), team(3, 12, 19, 13.1), team(4, 16, 15, 15), team(5, 10, 10, 10.04))
  open("/standings")
  await screen.findByRole("region", { name: "Eastern Conference standings" })
  await userEvent.click(screen.getByRole("button", { name: "Expected" }))
  expect(address).toBe("/standings?view=expected")
  expect(rows(await screen.findByRole("table", { name: "More wins than their points suggest" }))).toEqual([["Team 2", "20-11", "14-17", "+5.8"], ["Team 4", "16-15", "15-16", "+1.0"]])
  const fewer = screen.getByRole("table", { name: "Fewer wins than their points suggest" })
  expect(rows(fewer)).toEqual([["Team 1", "14-17", "17-14", "−2.6"], ["Team 3", "12-19", "13-18", "−1.1"], ["Team 5", "10-10", "10-10", "0.0"]])
  expect(["+5.8", "−2.6", "0.0"].map((d) => screen.getByText(d).className.match(/text-(good|bad)/)?.[1])).toEqual(["good", "bad", undefined])
  expect(screen.queryByRole("region", { name: /Conference standings/ })).toBeNull()
  expect(screen.getAllByRole("columnheader").filter((h) => !h.title && h.textContent !== "Team")).toEqual([])
  await userEvent.click(screen.getByRole("button", { name: "Record" }))
  expect(address).toBe("/standings")
  expect(await screen.findByRole("region", { name: "Eastern Conference standings" })).toBeTruthy()
  back()
  await waitFor(() => expect(address).toBe("/standings?view=expected"))
})

it("opens the expected records from the address, and shows only the side that has teams", async () => {
  answer(team(1, 3, 1, 2))
  open("/standings?view=expected")
  expect(await screen.findByRole("table", { name: /^More wins/ })).toBeTruthy()
  expect(screen.queryByRole("table", { name: /^Fewer wins/ })).toBeNull()
  expect(screen.getByRole("button", { name: "Expected" }).getAttribute("aria-pressed")).toBe("true")
})

it("says so before the first game", async () => {
  answer(team(1, 0, 0, null))
  open("/standings?view=expected")
  expect(await screen.findByText("No games have been played yet.")).toBeTruthy()
})

it("can try again after a failure", async () => {
  fake.broken = /EXPECTED_W/
  open("/standings?view=expected")
  await screen.findByRole("alert")
  fake.broken = /^$/
  answer(team(1, 3, 1, 2))
  await userEvent.click(await screen.findByRole("button", { name: "Try again" }))
  expect(await screen.findByText("+1.0")).toBeTruthy()
})
