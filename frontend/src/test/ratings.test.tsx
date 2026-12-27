import { screen, waitFor, within } from "@testing-library/react"
import { expect, it } from "vitest"
import { fake, open } from "./site"

it("explains the scale, and shows the parts with the heaviest first", async () => {
  open("/ratings")
  const scale = within(await screen.findByRole("region", { name: "The scale" })).getAllByRole("listitem")
  expect(scale.map((l) => l.textContent)).toEqual(["S+97+Exceptional", "S90–96Elite", "A70–89Great", "B50–69Good", "C40–49Below average", "D30–39Weak", "F0–29Poor"])
  const offense = within(screen.getByRole("heading", { name: "What counts on offense" }).closest("section")!).getAllByRole("listitem")
  expect(offense.map((l) => l.textContent!.match(/\d+%/)![0])).toEqual(["30%", "20%", "20%", "15%", "15%"])
})

it("uses the best player as an example", async () => {
  open("/ratings")
  const link = await screen.findByRole("link", { name: "Ann Čapek" })
  expect(link.getAttribute("href")).toBe("/players/11")
  expect(link.closest("section")!.querySelector("dl")!.textContent).toBe("95Offense+84Defense=92Overall")
})

it.each([["no rated players", { "/api/players": { rows: [] } }, /^$/], ["an unrated player", { "/api/players": { rows: [{ id: 1, name: "Ann Čapek" }] } }, /^$/], ["an error", {}, /players/]])("leaves the example out with %s", async (_, replies, broken) => {
  Object.assign(fake, { replies, broken })
  open("/ratings")
  expect(await screen.findByRole("heading", { name: "Good to know" })).toBeTruthy()
  await new Promise((r) => setTimeout(r, 100))
  expect(screen.queryByText(/The best right now/)).toBeNull()
})

it.each(["/players/11", "/teams/1", "/compare/players?ids=11,12", "/teams", "/glossary", "/ratings"])("has the links to the explanations once on %s", async (path) => {
  open(path)
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull())
  for (const name of ["How the ratings work", "What the stats mean"]) expect(screen.getAllByRole("link", { name })).toHaveLength(1)
})
