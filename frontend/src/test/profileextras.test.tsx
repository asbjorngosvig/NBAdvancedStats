import { act, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter } from "react-router"
import { expect, it } from "vitest"
import { ProfileSchema } from "../components/ProfileExtras"
import { go, open } from "./site"

const schemas = () => [...document.querySelectorAll('script[data-schema="profile"]')].map((e) => JSON.parse(e.textContent!) as unknown)
const links = async () => within(await screen.findByRole("navigation", { name: "League leaders" })).getAllByRole("link").map((a) => a.getAttribute("href"))

it("tells who the page is about, one at a time, and nothing on other pages", async () => {
  open("/players/11")
  await screen.findByRole("heading", { name: "Ann Čapek", level: 1 })
  const player = { "@context": "https://schema.org", "@type": "Person", name: "Ann Čapek", url: "https://thestatsmerchant.com/players/11" }
  expect(schemas()).toEqual([player])
  await act(() => go("/teams/1"))
  await screen.findByRole("heading", { name: "Team 1", level: 1 })
  expect(schemas()).toEqual([{ "@context": "https://schema.org", "@type": "SportsTeam", name: "Team 1", url: "https://thestatsmerchant.com/teams/1", sport: "Basketball" }])
  await act(() => go("/leaders/players"))
  await waitFor(() => expect(document.title).toContain("Leaders"))
  expect(schemas()).toEqual([])
  await act(() => go("/players/11")) // from the leaders to a profile
  await waitFor(() => expect(schemas()).toEqual([player]))
})

it("has none for another season, an unknown player or before the name is known", async () => {
  open("/players/11?season=2025-26")
  await screen.findByRole("heading", { name: "Ann Čapek", level: 1 })
  expect(schemas()).toEqual([])
  await act(() => go("/players/999"))
  await screen.findByText("This player has not played this season.")
  expect(schemas()).toEqual([])
})

it("keeps a strange name inside the script", () => {
  const name = '</script><b id="out">&'
  const { container } = render(<MemoryRouter initialEntries={["/players/5"]}><ProfileSchema kind="players" name={name} /></MemoryRouter>)
  expect(container.innerHTML.match(/<\/script/g)).toHaveLength(1)
  expect(container.querySelector("#out")).toBeNull()
  expect(schemas()).toMatchObject([{ name }])
})

it.each([
  ["/players/11", ["/leaders/players/true-shooting-percentage", "/leaders/players/per"]],
  ["/players/11?season=last-10", ["/leaders/players/true-shooting-percentage", "/leaders/players/per"]],
  ["/players/11?season=2025-26", ["/leaders/players/true-shooting-percentage/2025-26", "/leaders/players/per/2025-26"]],
  ["/teams/1", ["/leaders/teams/offensive-rating", "/leaders/teams/defensive-rating"]],
  ["/teams/1?season=2025-26", ["/leaders/teams/offensive-rating/2025-26", "/leaders/teams/defensive-rating/2025-26"]],
])("leads from %s to the leaders of the same season", async (path, expected) => {
  open(path)
  expect(await links()).toEqual(expected)
})
