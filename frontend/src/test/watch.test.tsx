import { fireEvent, screen, within } from "@testing-library/react"
import { beforeEach, expect, it } from "vitest"
import { addDays } from "../lib/dates"
import { fake, game, open, today } from "./site"

const watch = { score: 91, strength: 80, even: 70, stars: 95 }

beforeEach(() => { fake.noGames = true })

it("shows how worth watching a game is, and why", async () => {
  fake.extraGames = [game(addDays(today, 1), { watch }), game(addDays(today, 2), { watch: { ...watch, score: 0 } })]
  open("/schedule")
  const [good, bad] = (await screen.findAllByRole("article")).map((a) => within(a))
  expect(good.getByText("91").getAttribute("style")).toContain("--text-s")
  expect(bad.getByText("0").getAttribute("style")).toContain("--text-f")
  fireEvent.click(good.getByRole("button", { name: "Watchability" }))
  expect(screen.getByRole("dialog").textContent).toContain("Strong teams 80, even game 70, stars who can play 95")
})

it("leaves it out without a score, and when a game has begun or is over", async () => {
  fake.extraGames = [game(addDays(today, 1)), game(addDays(today, 2), { watch: null }), game(addDays(today, 3), { watch, status: "postponed" }), game(addDays(today, 4), { watch, status: "final" })]
  open("/schedule")
  expect(await screen.findAllByRole("article")).toHaveLength(4)
  expect(screen.queryByText("Watchability")).toBeNull()
})
