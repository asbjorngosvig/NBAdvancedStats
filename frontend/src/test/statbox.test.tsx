import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { SmallTable } from "../components/SmallTable"
import { StatBox } from "../components/StatBox"
import { MemoryRouter } from "react-router"
import { forgetResults } from "../lib/blind"
import { entryOf, explain, explainHead } from "../lib/explain"
import { HEADLINE, PLAYED, PROFILE } from "../lib/profile"
import { columnOf } from "../lib/stats"
import { address, fake, open } from "./site"

const region = async (name: string) => within(await screen.findByRole("region", { name }))
const box = () => within(screen.getByRole("dialog"))
const text = () => screen.getByRole("dialog").textContent
const closed = () => expect(screen.queryByRole("dialog")).toBeNull()
const spreads = () => fake.asked.filter((url) => url.includes("/spread/"))
const player = async (season = "2026-27") => { open("/players/11"); return region(season) }

describe("on the pages", () => {
  it("shows what the number of a player is worth, and asks for the league only then", async () => {
    const button = (await player()).getByRole("button", { name: "PTS, Points per game" })
    expect(spreads()).toEqual([])
    await userEvent.click(button)
    const dialog = screen.getByRole("dialog", { name: "Points per game" })
    expect(document.activeElement).toBe(dialog)
    expect(button.getAttribute("aria-expanded")).toBe("true")
    expect(text()).toContain("Points scored")
    expect(text()).toContain("20.0 102nd of 303") // the rank that the page has
    await waitFor(() => expect(text()).toContain("Average of ranked players 20.0"))
    expect(spreads()).toEqual(["/api/spread/players?stat=PTS_PG&group=calculated"])
    // Everyone from 10 to 30, with the average and this player in the middle.
    expect([...dialog.querySelectorAll("circle:not([data-marked])")].map((c) => c.getAttribute("cx"))).toEqual(["100%", "50%", "0%"])
    expect([dialog.querySelector("[data-marked]")!.getAttribute("cx"), dialog.querySelector("[data-average]")!.getAttribute("x1")]).toEqual(["50%", "50%"])
    await userEvent.click(button) // the same name closes it
    closed()
    await userEvent.click(button)
    expect(spreads()).toHaveLength(1)
  })

  it("has a team's number beside the league average", async () => {
    open("/teams/1")
    await userEvent.click((await screen.findAllByRole("button", { name: "Net rating" }))[0])
    await waitFor(() => expect(text()).toContain("League average +1.0"))
    expect(text()).toContain("+4.2 1st of 30")
    expect(screen.getByRole("dialog").querySelector("[data-marked]")!.getAttribute("cx")).toBe("100%") // never outside
  })

  it("only has what is known about a career", async () => {
    await userEvent.click((await player("Career")).getByRole("button", { name: "PTS, Points per game" }))
    expect(text()).toBe("Points per gamePoints scored22.0 See the glossary")
    expect(spreads()).toEqual([])
  })

  it("says so when a player is not ranked, and that less is better", async () => {
    await player()
    await userEvent.click(screen.getAllByRole("button", { name: "BPM, Box Plus/Minus" })[0])
    expect(text()).toContain("+5.0 Not ranked")
    await userEvent.click(screen.getByRole("button", { name: "TOV, Turnovers per game" }))
    expect(text()).toContain("Times the ball was lost to the other team. Lower is better")
  })

  it("is about the season that is chosen", async () => {
    open("/players/11?season=last-10")
    await userEvent.click((await region("Last 10 games")).getByRole("button", { name: /^PTS/ }))
    expect(spreads()).toEqual(["/api/spread/players?stat=PTS_PG&group=calculated&last_10=true"])
  })

  it("leaves the average out when it cannot be loaded or nobody is ranked", async () => {
    fake.broken = /spread/
    const button = (await player()).getByRole("button", { name: /^PTS/ })
    await userEvent.click(button)
    await waitFor(() => expect(screen.getByRole("dialog").querySelector(".mt-3.min-h-\\[68px\\]")).toBeNull())
    expect(text()).toContain("102nd of 303")
    expect(text()).not.toContain("Average")
    await userEvent.keyboard("{Escape}")
    fake.broken = /^$/
    fake.replies["/api/spread/players"] = { ranked: [], average: null }
    await userEvent.click(button)
    await waitFor(() => expect(spreads()).toHaveLength(2))
    await waitFor(() => expect(screen.getByRole("dialog").querySelector(".mt-3.min-h-\\[68px\\]")).toBeNull())
    expect(text()).not.toContain("Average")
  })

  it("has everyone who is compared", async () => {
    open("/compare/players?ids=11,12")
    const names = await screen.findByRole("rowheader", { name: "PTS" })
    await userEvent.click(within(names).getByRole("button"))
    await waitFor(() => expect(text()).toContain("Average of ranked"))
    expect(box().getAllByRole("listitem").map((i) => i.textContent)).toEqual(["Čapek 20.0 102nd of 303", "Berg 30.0 1st of 30"])
    expect(screen.getByRole("dialog").querySelectorAll("[data-marked]")).toHaveLength(2)
  })

  it("only explains the stats of a single game", async () => {
    open(`/games/${fake.game!.id}`)
    await userEvent.click(await screen.findByRole("button", { name: "True shooting percentage" }))
    expect(text()).toBe("True shooting percentageShooting efficiency on twos, threes and free throws combinedSee the glossary")
    const leaders = within(screen.getByRole("list", { name: "Game leaders" }))
    await userEvent.click(leaders.getByRole("button", { name: "Rebounds" }))
    expect(text()).toContain("Missed shots grabbed")
    expect(spreads()).toEqual([])
  })
})

describe("closing", () => {
  it("closes with Escape and gives the keyboard back", async () => {
    const button = (await player()).getByRole("button", { name: /^PTS/ })
    await userEvent.click(button)
    await userEvent.keyboard("{Escape}")
    closed()
    expect(document.activeElement).toBe(button)
    expect(button.getAttribute("aria-expanded")).toBe("false")
  })

  it("lets the Tab key reach the link, and then goes back", async () => {
    const button = (await player()).getByRole("button", { name: /^PTS/ })
    for (const last of ["{Tab}", "{Shift>}{Tab}{/Shift}"]) {
      await userEvent.click(button)
      await userEvent.tab()
      expect(document.activeElement).toBe(box().getByRole("link"))
      await userEvent.keyboard(last)
      closed()
      expect(document.activeElement).toBe(button)
    }
  })

  it("closes when something else is pressed, and only one is open", async () => {
    const season = await player()
    await userEvent.click(season.getByRole("button", { name: /^PTS/ }))
    await userEvent.click(season.getByRole("button", { name: /^BPM/ }))
    expect(screen.getAllByRole("dialog")).toHaveLength(1)
    expect(screen.getByRole("dialog", { name: "Box Plus/Minus" })).toBeTruthy()
    await userEvent.click(box().getByRole("heading"))
    expect(screen.getByRole("dialog")).toBeTruthy()
    await userEvent.click(screen.getByRole("heading", { level: 1 }))
    closed()
  })

  it("opens with a press on the number too, but not by dragging over it or a double press, which select", async () => {
    const number = (await player()).getByText("20.0")
    await userEvent.click(number)
    expect(screen.getByRole("dialog", { name: "Points per game" })).toBeTruthy()
    await userEvent.keyboard("{Escape}")
    closed()
    fireEvent.mouseDown(number, { clientX: 40 })
    fireEvent.click(number, { clientX: 20, detail: 1 })
    closed()
    fireEvent.mouseDown(number, { clientX: 40 })
    fireEvent.click(number, { clientX: 40, detail: 2 })
    closed()
  })

  it("closes when the table around it scrolls, though the names of its columns stay in place", async () => {
    const button = (await player()).getByRole("button", { name: "PTS, Points per game" })
    await userEvent.click(button)
    const around = button.parentElement!
    around.scrollTop = 50
    fireEvent.scroll(around)
    expect(screen.getByRole("dialog")).toBeTruthy()
    around.scrollTop = 70
    fireEvent.scroll(around)
    closed()
  })

  it.each(["/glossary#%", "/glossary#other-%2B%2F%E2%88"])("shows the glossary at the damaged address %s", async (path) => {
    open(path)
    expect(await screen.findByRole("heading", { name: "What the stats mean" })).toBeTruthy()
  })

  it("follows a little scrolling and closes when it is scrolled away", async () => {
    const button = (await player()).getByRole("button", { name: /^PTS/ })
    await userEvent.click(button)
    const at = (top: number) => { button.getBoundingClientRect = () => new DOMRect(0, top, 50, 20); fireEvent.scroll(window) }
    at(-40)
    expect(screen.getByRole("dialog")).toBeTruthy()
    at(-61)
    closed()
  })

  it("leads to the stat in the glossary", async () => {
    const scrolled = vi.fn()
    Element.prototype.scrollIntoView = scrolled
    await userEvent.click((await player()).getByRole("button", { name: /^TS%/ }))
    await userEvent.click(box().getByRole("link", { name: "See the glossary" }))
    closed()
    expect(address).toBe("/glossary")
    expect(document.activeElement!.id).toBe("players-TS_PCT")
    expect(document.activeElement!.textContent).toMatch(/^TS%True shooting percentage/)
    expect(scrolled).toHaveBeenCalled()
  })
})

it("is one stop for the Tab key, and the arrows go through the names", async () => {
  const season = await player(), names = season.getAllByRole("button")
  const stops = () => names.map((n, i) => (n.tabIndex === 0 ? i : -1)).filter((i) => i >= 0)
  await waitFor(() => expect([names.length, stops()]).toEqual([9, [0]])) // set just after the names are there
  act(() => names[0].focus())
  await userEvent.keyboard("{ArrowRight}{ArrowDown}")
  expect([document.activeElement, stops()]).toEqual([names[2], [2]])
  await userEvent.keyboard("{ArrowLeft}")
  expect(document.activeElement).toBe(names[1])
  await userEvent.keyboard("{End}{ArrowRight}")
  expect(document.activeElement).toBe(names[8])
  await userEvent.keyboard("{Home}{Enter}")
  expect(screen.getByRole("dialog", { name: "Points per game" })).toBeTruthy()
  await userEvent.keyboard("{Escape}")
  expect([document.activeElement, stops()]).toEqual([names[0], [0]])
})

/** Missing here, unlike in browsers. */
class Pointer extends MouseEvent {
  pointerType: string
  constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerType = init.pointerType ?? "" }
}

describe("in tables", () => {
  beforeEach(() => { vi.stubGlobal("PointerEvent", Pointer) })
  afterEach(() => { vi.useRealTimers() })
  const hold = (e: Element, ms: number, pointerType = "touch") => {
    vi.useFakeTimers()
    fireEvent.pointerDown(e, { button: 0, pointerType, clientX: 5, clientY: 5 })
    act(() => { vi.advanceTimersByTime(ms) })
    vi.useRealTimers()
  }
  const letGo = (e: Element) => { fireEvent.pointerUp(e); fireEvent.click(e, { detail: 1 }) }
  const column = async () => { open("/players"); return screen.findByRole("button", { name: "PTS" }) }

  it("sorts when the name of a column is pressed", async () => {
    const pts = await column()
    hold(pts, 400)
    letGo(pts)
    closed()
    expect(address).toContain("sort=PTS")
  })

  it("explains when it is held, without sorting, and can be pressed again after that", async () => {
    const pts = await column(), before = address
    hold(pts, 500)
    expect(screen.getByRole("dialog", { name: "Points per game" })).toBeTruthy()
    letGo(pts)
    expect(address).toBe(before)
    await waitFor(() => expect(text()).toContain("Average of ranked players 20.0"))
    expect(screen.getByRole("dialog").querySelector("[data-marked]")).toBeNull() // about nobody
    await userEvent.keyboard("{Escape}")
    await userEvent.click(pts)
    expect(address).toContain("sort=PTS")
  })

  it("does not explain when the finger moves on, as when scrolling", async () => {
    const pts = await column()
    vi.useFakeTimers()
    fireEvent.pointerDown(pts, { button: 0, pointerType: "touch", clientX: 5, clientY: 5 })
    fireEvent.pointerMove(pts, { clientX: 5, clientY: 30 })
    act(() => { vi.advanceTimersByTime(900) })
    vi.useRealTimers()
    closed()
  })

  it("keeps the menu of the phone away, but not that of the mouse", async () => {
    const pts = await column()
    for (const [pointerType, allowed] of [["touch", false], ["mouse", true]] as const) {
      fireEvent.pointerDown(pts, { button: 0, pointerType })
      expect(fireEvent.contextMenu(pts)).toBe(allowed)
      fireEvent.pointerUp(pts)
    }
  })

  it("explains with Shift and Enter, and tells so", async () => {
    const pts = await column(), before = address
    act(() => pts.focus())
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}")
    expect(screen.getByRole("dialog", { name: "Points per game" })).toBeTruthy()
    expect(address).toBe(before)
    await userEvent.keyboard("{Escape}")
    expect(document.activeElement).toBe(pts)
    expect(screen.getByRole("region", { name: "Overview stats" }).getAttribute("aria-description")).toMatch(/Shift and Enter/)
  })

  it("says what a number is worth when it is pressed, also in another mode", async () => {
    open("/players?mode=36")
    const row = await screen.findByRole("row", { name: /Ann Čapek/ })
    const cell = within(row).getByText("21.0")
    fake.replies["/api/spread/players"] = { ranked: [[11, 21], [12, 19]], average: 20 }
    await userEvent.click(cell)
    expect(screen.getByRole("dialog", { name: "Points per 36 minutes" })).toBeTruthy()
    await waitFor(() => expect(text()).toContain("21.0 1st of 2")) // looked up in the league
    expect(spreads()).toEqual(["/api/spread/players?stat=PTS_PER36&group=calculated"])
    await userEvent.click(cell)
    closed()
  })

  it("shares a rank between equals, and does not rank those who are not in the list", async () => {
    fake.replies["/api/spread/players"] = { ranked: [[15, 25], [11, 20], [16, 20]], average: 65 / 3 }
    open("/players")
    await userEvent.click(within(await screen.findByRole("row", { name: /Ann Čapek/ })).getByText("20.0"))
    await waitFor(() => expect(text()).toContain("20.0 2nd of 3"))
    await userEvent.click(within(screen.getByRole("row", { name: /Bo Berg/ })).getByText("30.0"))
    await waitFor(() => expect(text()).toContain("30.0 Not ranked"))
  })

  it("explains the names in a small table by holding, or pressing where there is nothing to sort", async () => {
    const head: [string, string][] = [["Player", ""], ["TS%", columnOf("players", "TS_PCT").title], ["W/L", "Win or loss"]]
    const row = (key: string, value: number) => ({ key, cells: [key, value, "W"], values: [null, value, value] })
    const table = (...rows: ReturnType<typeof row>[]) => <MemoryRouter><SmallTable label="Small" head={head} rows={rows} /><StatBox /></MemoryRouter>
    const { rerender } = render(table(row("a", 1), row("b", 2)))
    const ts = screen.getByRole("button", { name: "TS%" })
    hold(ts, 500, "mouse")
    expect(text()).toBe("True shooting percentageShooting efficiency on twos, threes and free throws combinedSee the glossary")
    letGo(ts)
    expect(screen.getAllByRole("columnheader")[1].getAttribute("aria-sort")).toBeNull()
    hold(screen.getByRole("button", { name: "W/L" }), 500)
    expect(text()).toBe("W/LWin or loss") // no glossary entry
    await userEvent.keyboard("{Escape}")
    rerender(table(row("a", 1)))
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["TS%"])
    await userEvent.click(screen.getByRole("button", { name: "TS%, True shooting percentage" }))
    expect(text()).toContain("Shooting efficiency")
  })
})

describe("in the blind test", () => {
  beforeEach(() => {
    forgetResults()
    fake.replies["/api/players"] = { season: "2026-27", rows: [1, 2].map((id) => ({ id, name: `Name${id} Last${id}`, team_id: 1, team: "BOS", position: "G", RATING: 60 + 3 * id, MIN_PG: 30,
      PTS_PG: id, REB_PG: 50 - id, AST_PG: 4, TS_PCT: 0.6, STOCKS_PG: 1, BPM: 1 })) }
    fake.replies["/api/spread/players"] = { ranked: [[2, 2], [1, 1]], average: 1.5 }
  })
  it("reveals nothing before the choice, and everything after it", async () => {
    open("/blind-test")
    const points = async () => userEvent.click(within(await screen.findByRole("rowheader", { name: "PTS" })).getByRole("button"))
    await points()
    expect(text()).toBe("Points per gamePoints scoredSee the glossary")
    expect(screen.getByRole("dialog").querySelector("svg")).toBeNull()
    expect(spreads()).toEqual([])
    await userEvent.click(screen.getByRole("button", { name: /Player A/ }))
    closed()
    await points()
    await waitFor(() => expect(text()).toContain("Average of ranked players 1.5"))
    expect(box().getAllByRole("listitem").map((i) => i.textContent).sort()).toEqual(["Name1 Last1 1.0 2nd of 2", "Name2 Last2 2.0 1st of 2"])
  })
})

it("has a place in the glossary for every stat that can be pressed", async () => {
  open("/glossary")
  await screen.findByRole("heading", { level: 1 })
  for (const kind of ["players", "teams"] as const)
    for (const c of [...HEADLINE[kind], ...PROFILE[kind].flatMap((p) => p.columns), ...PLAYED[kind].flatMap((p) => p.columns)])
      expect(document.getElementById(entryOf(kind, c.stat))?.textContent, c.stat).toContain(c.label)
  for (const [label, title] of [["On", "x"], ["+/−", "x"], ["GP", "Games played"], ["Share%", "x"]]) expect(document.getElementById(explainHead(label, title).entry!)?.textContent).toContain(label)
})

it("does not say the same thing twice", () => {
  expect(explain("players", columnOf("players", "GP"))).toEqual({ name: "Games played", text: "", entry: "players-GP" })
  expect(explain("teams", columnOf("teams", "OPP_PTS"), "total")).toEqual({ name: "Opponents' points", text: "Points allowed. Lower is better", entry: "teams-OPP_PTS" })
  expect(explain("players", columnOf("players", "STOCKS"), "game")).toEqual({ name: "Steals plus blocks per game", text: "", entry: "other-STOCKS" })
})
