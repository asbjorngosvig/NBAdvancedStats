// The list of everyone with a page, by last name.
import { act, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, expect, it, vi } from "vitest"
import { DIRECTORY, metadata, pages } from "../lib/searchPages"
import { address, back, fake, go, open } from "./site"

const player = (id: number, name: string, letter: string, first = "2020-21", last = "2026-27") => ({ id, name, letter, first, last })
const PLAYERS = [player(11, "Ann Čapek", "C"), player(21, "Luka Dončić", "D", "2018-19"), player(22, "Shai Gilgeous-Alexander", "G"),
  player(23, "Dennis Schröder", "S"), player(14, "Old Smith", "S", "1999-00", "1999-00"), player(24, "Þór", "#")]
const list = () => screen.getAllByRole("listitem").map((l) => l.closest('[id^="letter-"]') && l.textContent).filter(Boolean)
const letters = () => within(screen.getByRole("navigation", { name: "Players by last name" })).getAllByRole("link")
const box = () => screen.findByRole("searchbox", { name: "Find a player in the directory" })
const scrolled = vi.fn()

beforeEach(() => {
  fake.replies = { "/api/player-directory": { players: PLAYERS } }
  scrolled.mockReset()
  Element.prototype.scrollIntoView = function () { scrolled(this.id) }
})

it("lists everyone under their letter, with a link and the seasons", async () => {
  open(DIRECTORY)
  await box()
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("NBA player directory")
  expect(list()).toEqual(["Ann Čapek 2020-21 to 2026-27", "Luka Dončić 2018-19 to 2026-27", "Shai Gilgeous-Alexander 2020-21 to 2026-27",
    "Dennis Schröder 2020-21 to 2026-27", "Old Smith 1999-00", "Þór 2020-21 to 2026-27"])
  expect(screen.getByRole("link", { name: "Old Smith 1999-00" }).getAttribute("href")).toBe("/players/14")
  expect(letters().map((l) => [l.textContent, l.getAttribute("href")])).toEqual(
    [["C", "C"], ["D", "D"], ["G", "G"], ["S", "S"], ["Other", "other"]].map(([text, id]) => [text, `${DIRECTORY}#letter-${id}`]))
  for (const link of letters()) expect(document.getElementById(link.getAttribute("href")!.split("#")[1])).toBeTruthy()
})

it.each([["doncic", ["Luka"]], ["SCHRÖDER", ["Dennis"]], ["gilgeous alexander", ["Shai"]], ["gilgeous-alex", ["Shai"]], ["smith old", ["Old"]], ["  ", ["Ann", "Luka", "Shai", "Dennis", "Old", "Þór"]]])(
  "finds players by “%s”, without changing the address", async (text, expected) => {
    open(DIRECTORY)
    await userEvent.type(await box(), text)
    await waitFor(() => expect(list().map((l) => l!.split(" ")[0])).toEqual(expected))
    expect(screen.getByText(expected.length === 1 ? "1 player" : `${expected.length} players`)).toBeTruthy()
    expect(address).toBe(DIRECTORY)
  })

it.each(["nobody", "?!"])("says so when nobody matches “%s”", async (text) => {
  open(DIRECTORY)
  await userEvent.type(await box(), text)
  expect(await screen.findByText(`No player matches “${text}”.`)).toBeTruthy()
  expect(screen.queryByRole("navigation", { name: "Players by last name" })).toBeNull()
  await userEvent.clear(await box())
  await waitFor(() => expect(list()).toHaveLength(PLAYERS.length))
})

it("says so when there are no players", async () => {
  fake.replies = { "/api/player-directory": { players: [] } }
  open(DIRECTORY)
  expect(await screen.findByText("There are no players yet.")).toBeTruthy()
})

it("goes to a letter, also again and from a shared address", async () => {
  open(`${DIRECTORY}#letter-S`)
  await box()
  await waitFor(() => expect(scrolled.mock.calls).toEqual([["letter-S"]]))
  for (let i = 0; i < 2; i++) await userEvent.click(letters()[0])
  await waitFor(() => expect(scrolled.mock.calls.slice(1)).toEqual([["letter-C"], ["letter-C"]]))
  expect(document.activeElement?.id).toBe("letter-C")
})

it("can try again when the list could not be loaded", async () => {
  fake.broken = /player-directory/
  open(DIRECTORY)
  const again = await screen.findByRole("button", { name: "Try again" })
  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1)
  fake.broken = /^$/
  await userEvent.click(again)
  await box()
})

it("is linked from the players only, and leads to a player and back", async () => {
  open("/players")
  await userEvent.click(await screen.findByRole("link", { name: "All current and former players" }))
  await box()
  expect(address).toBe(DIRECTORY)
  await userEvent.click(screen.getByRole("link", { name: /^Ann Čapek/ }))
  expect(address).toBe("/players/11")
  back()
  await box()
  await act(() => go("/teams"))
  expect(screen.queryByRole("link", { name: "All current and former players" })).toBeNull()
})

it("has its own title, description and address for search engines, but is not a static page", async () => {
  expect(pages.has(DIRECTORY)).toBe(false)
  expect(metadata(DIRECTORY)).toEqual({ full: "NBA Player Directory · TheStatsMerchant", canonical: `https://thestatsmerchant.com${DIRECTORY}`,
    description: "Browse current and former NBA players by last name and see the regular seasons available for each player." })
  open(DIRECTORY)
  await box()
  await waitFor(() => expect(document.title).toBe("NBA Player Directory · TheStatsMerchant"))
  expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(`https://thestatsmerchant.com${DIRECTORY}`)
})
