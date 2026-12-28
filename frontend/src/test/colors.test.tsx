// The colours and weights of numbers that are good or bad.
import { render, screen, within } from "@testing-library/react"
import { expect, it } from "vitest"
import { Rated, Signed, Streak } from "../components/Tier"
import { fake, open } from "./site"

const colorOf = (e: Element) => (/text-(good|bad)/.exec(e.className)?.[1] ?? "none")
const shown = (e: Element) => [e.textContent, colorOf(e)]

it.each([[3.24, false, "+3.2", "good"], [-3.26, false, "−3.3", "bad"], [0, false, "0.0", "none"], [0.04, false, "0.0", "none"], [-0.04, false, "0.0", "none"],
  [null, false, "–", "none"], [undefined, false, "–", "none"], [NaN, false, "–", "none"], [12, true, "+12", "good"], [-8, true, "−8", "bad"], [0, true, "0", "none"], [null, true, "–", "none"], [10, true, "+10", "good"]] as const)("shows the difference %s, whole: %s, as %s in %s", (value, whole, text, color) => {
  const { container } = render(<Signed value={value} whole={whole} />)
  expect(shown(container.firstElementChild!)).toEqual([text, color])
  expect(container.firstElementChild!.className).toContain("font-bold")
})

it.each([["W 4", "good"], ["L 1", "bad"], ["", "none"]])("shows the streak '%s' in %s", (text, color) => {
  const { container } = render(<Streak text={text} />)
  expect(shown(container.firstElementChild!)).toEqual([text, color])
})

it("makes the best, the worst and the better of two heavier, and leaves a number without a percentile alone", () => {
  const { container } = render(<><Rated percentile={98}>a</Rated><Rated percentile={75}>b</Rated><Rated percentile={55}>c</Rated><Rated percentile={5}>d</Rated><Rated better percentile={5}>e</Rated></>)
  expect([...container.querySelectorAll("span")].map((e) => [e.style.color, e.style.fontWeight, e.className])).toEqual([
    ["var(--text-top)", "var(--weight-top)", "font-bold"], ["var(--text-a)", "", "font-bold"], ["var(--text-b)", "var(--weight-middle)", ""],
    ["var(--text-f)", "var(--weight-low)", ""], ["var(--text-f)", "800", ""]])
  expect(render(<Rated percentile={null}>f</Rated>).container.innerHTML).toBe("f")
})

const cells = (row: HTMLElement) => within(row).getAllByRole("cell")

it("colors the difference with and without each player, but not the numbers it is made of", async () => {
  const line = (id: number, on: number, off: number, net_difference: number | null) => ({ team_id: 1, team: "T1", player_id: id, name: `Player ${id}`,
    on: { MIN: 500, NET_RATING: on }, off: { MIN: 90, NET_RATING: off }, net_difference, rank: null, of: 0 })
  fake.replies = { "/api/teams/1/on-off": { rows: [line(1, 6, -4, 10), line(2, -3, 2, -5), line(3, 2, 2, 0), line(4, 1, 1, null)] } }
  open("/teams/1")
  const rows = within(await screen.findByRole("region", { name: "On and off court" })).getAllByRole("row").slice(1)
  expect(rows.map((r) => shown(cells(r)[3].firstElementChild!))).toEqual([["+10.0", "good"], ["0.0", "none"], ["−5.0", "bad"], ["–", "none"]])
  for (const r of rows) for (const cell of cells(r).slice(0, 3)) expect(cell.querySelector(".text-good, .text-bad")).toBeNull()
})

it("does not color a lineup that is even, and has all its names in bold", async () => {
  const line = (id: string, NET_RATING: number) => ({ GROUP_ID: id, PLAYERS: [{ id: 11, name: "A. Čapek" }, { id: null, name: "B. Berg" }], MIN: 44, OFF_RATING: 100, DEF_RATING: 100, NET_RATING })
  fake.replies = { "/api/teams/1/lineups": { rows: [line("x", 0), line("y", 4), line("z", -4)] } }
  open("/teams/1")
  const table = within(await screen.findByRole("region", { name: "Lineups" }))
  expect(table.getAllByRole("row").slice(1).map((r) => colorOf(cells(r)[3].firstElementChild!))).toEqual(["none", "good", "bad"])
  for (const link of table.getAllByRole("link")) expect(link.className).toMatch(/font-bold(?!.*font-)/)
  for (const name of table.getAllByText("B. Berg")) expect(name.tagName).toBe("STRONG")
})

it("colors the net rating and the streak in the standings", async () => {
  open("/standings")
  const row = async (name: string) => cells((await screen.findByRole("link", { name })).closest("tr")!)
  await screen.findByText("+4.2")
  const [first, second] = [await row("Team 1"), await row("Team 2")]
  expect([first.at(-1)!, second.at(-1)!].map((c) => shown(c.firstElementChild!))).toEqual([["+4.2", "good"], ["−3.0", "bad"]])
  expect(shown(first.at(-2)!.firstElementChild!)).toEqual(["W 2", "good"])
  expect(first.slice(0, -2).filter((c) => c.querySelector(".text-good, .text-bad"))).toEqual([])
})

it("colors the streak at the top of a team's page", async () => {
  open("/teams/1")
  expect(colorOf(await screen.findByText("W 2"))).toBe("good")
})
