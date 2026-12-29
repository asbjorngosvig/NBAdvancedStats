// The table that the server sends stays when the interactive page cannot be loaded.
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"
import { fake, open } from "./site"

const PATH = "/leaders/players/per"
// Before the website is loaded, like in a browser.
vi.hoisted(() => {
  history.replaceState(null, "", "/leaders/players/per")
  document.title = "From the server"
  document.body.innerHTML = '<div id="profile-summary"><h1>Server leaders</h1><table><tbody><tr><td>31.5</td></tr></tbody></table></div>'
})

it("keeps the leaders from the server after an error, until trying again works", async () => {
  fake.replies[`/api/leaderboards${PATH.slice(8)}`] = {
    kind: "players", metric: "per", season: "2026-27", latest: "2026-27", seasons: ["2026-27"], label: "PER", unit: "PER", stat: "PER",
    definition: "All of it.", qualification: "", glossary: "/glossary#players-PER", related: [], schema: {},
    rows: [{ rank: 1, id: 11, name: "Ann", team: "T1", team_id: 1, value: "30.1", games: 30 }] }
  fake.broken = /leaderboards/
  open(PATH)
  const again = await screen.findByRole("button", { name: "Try again" })
  expect(screen.getByRole("cell", { name: "31.5" })).toBeTruthy()
  expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual(["Server leaders"])
  expect(document.title).toBe("From the server")
  fake.broken = /^$/
  await userEvent.click(again)
  expect(await screen.findByRole("cell", { name: "30.1" })).toBeTruthy()
  await waitFor(() => expect(document.title).toContain("NBA PER Leaders, 2026-27"))
  expect(document.getElementById("profile-summary")).toBeNull()
})
