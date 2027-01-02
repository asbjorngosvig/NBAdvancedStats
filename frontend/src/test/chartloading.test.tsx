import { act, screen } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { go, open } from "./site"

// The drawing cannot be loaded, for example because a new version of the website was just published.
const chart = vi.hoisted(() => ({ asked: 0 }))
vi.mock("../components/GameBars", () => { chart.asked++; throw new Error("gone") })

it("asks for the chart library only when there are games to draw, and keeps the page without it", async () => {
  open("/players/14") // has not played this season
  await screen.findByText(/No 2026-27 stats for Old Timer/)
  expect(chart.asked).toBe(0)
  await act(() => go("/players/11"))
  expect(await screen.findByText(/The chart could not be loaded/)).toBeTruthy()
  expect(chart.asked).toBe(1)
  expect(screen.getByText("Season average 20.5")).toBeTruthy()
  expect(screen.getByRole("region", { name: "Game log" })).toBeTruthy()
})
