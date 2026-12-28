import { fireEvent, screen, within } from "@testing-library/react"
import { expect, it } from "vitest"
import { open } from "./site"

it("shows the trophies of a player and when they were won", async () => {
  open("/players/11")
  const list = within(await screen.findByRole("list", { name: "Trophies" }))
  expect(list.getAllByRole("listitem").map((l) => l.textContent)).toEqual(["NBA champion", "2× All-Star"])
  fireEvent.click(list.getByRole("button", { name: "2× All-Star" }))
  expect(screen.getByRole("dialog").textContent!.replaceAll("\u2060", "")).toContain("2023-24, 2025-26")
})

it("shows nothing for a player without any", async () => {
  open("/players/12")
  await screen.findByRole("heading", { level: 1 })
  expect(screen.queryByRole("list", { name: "Trophies" })).toBeNull()
})
