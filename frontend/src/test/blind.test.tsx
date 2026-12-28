import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, expect, it, vi } from "vitest"
import type { Row } from "../lib/api"
import { addResult, forgetResults, isClose, nextPair, preferred, readResults, regulars, type Pair } from "../lib/blind"
import { address, fake, open } from "./site"

/** Someone who scores more has fewer rebounds, so that nobody is ahead in everything. */
const player = (id: number, RATING: number, changes: object = {}): Row => ({ id, name: `Name${id} Last${id}`, team_id: 1, team: "BOS", position: "G", RATING, MIN_PG: 30,
  PTS_PG: id, REB_PG: 50 - id, AST_PG: 4, TS_PCT: 0.6, STOCKS_PG: 1, BPM: -1.5, ...changes })
const ids = (pair: Pair | null) => pair?.map((p) => p.id).sort((a, b) => a - b)
const answer = (...rows: Row[]) => { fake.replies["/api/players"] = { season: "2026-27", rows } }
beforeEach(forgetResults)

it("only takes regulars with a rating and every stat", () => {
  const rows = [player(1, 60), player(2, 60, { MIN_PG: 23.9 }), player(3, 60, { MIN_PG: 24 }), player(4, 60, { RATING: null }), player(5, 60, { TS_PCT: null }), player(6, 60, { BPM: undefined })]
  expect(regulars(rows).map((r) => r.id)).toEqual([1, 3])
})

it("only pairs players who are hard to choose between", () => {
  expect([61.9, 62, 66, 66.1, 54, 58].map((rating) => isClose([player(1, 60), player(2, rating)]))).toEqual([false, true, true, false, true, true])
  expect(isClose([player(1, 60), player(2, 64, { REB_PG: 49 })])).toBe(false) // as many rebounds and more points
  expect(preferred([player(1, 60), player(2, 64)])).toBe(1)
  expect(preferred([player(1, 60), player(2, 56)])).toBe(0)
})

it("prefers the same kind of position, by the main one", () => {
  const rows = [player(1, 60, { position: "G-F" }), player(2, 63, { position: "F-G" }), player(3, 64, { position: "G" })]
  for (const random of [0, 0.3, 0.6, 0.99]) expect(ids(nextPair(rows, [], () => random))).toEqual([1, 3])
  expect(ids(nextPair(rows.slice(0, 2), []))).toEqual([1, 2]) // better than none
  expect(ids(nextPair([player(1, 60, { position: null }), player(2, 63, { position: null })], []))).toEqual([1, 2])
})

it("puts the better one on either side", () => {
  const rows = [player(1, 60), player(2, 64)]
  expect([0, 0.9].map((random) => nextPair(rows, [], () => random)!.map((p) => p.id)).toSorted()).toEqual([[1, 2], [2, 1]])
})

it("repeats no pair until all are seen, and nobody plays twice in a row", () => {
  const rows = [60, 62, 64, 66, 61, 63, 65].map((rating, i) => player(i + 1, rating))
  const possible = rows.flatMap((a, i) => rows.slice(i + 1).filter((b) => isClose([a, b]))).length
  expect(possible).toBe(15) // of 21, without the 6 that are one point apart
  const seen: string[] = []
  for (let i = 0; i < 40; i++) {
    const now = ids(nextPair(rows, seen))!, before = seen.at(-1)?.split("-").map(Number) ?? []
    expect(now.some((id) => before.includes(id))).toBe(false)
    const all = rows.flatMap((a, j) => rows.slice(j + 1).filter((b) => isClose([a, b])).map((b) => `${a.id}-${b.id}`))
    const unseen = all.filter((p) => !seen.includes(p) && !p.split("-").some((id) => before.includes(Number(id))))
    if (unseen.length) expect(unseen).toContain(now.join("-"))
    seen.push(now.join("-"))
  }
  expect(ids(nextPair(rows.slice(0, 2), ["1-2"]))).toEqual([1, 2]) // with only two there is no other way
  expect([nextPair([], []), nextPair([player(1, 60)], []), nextPair([player(1, 60), player(2, 90)], [])]).toEqual([null, null, null])
})

it("keeps the results in the browser, and remembers the latest 300 pairs", () => {
  const pair: Pair = [player(9, 64), player(2, 60)]
  expect(addResult(pair, true)).toEqual({ rounds: 1, agreed: 1, seen: ["2-9"] })
  expect(addResult(pair, false)).toEqual({ rounds: 2, agreed: 1, seen: ["2-9", "2-9"] })
  expect(readResults()).toEqual(JSON.parse(localStorage.getItem("blind-test")!))
  localStorage.setItem("blind-test", JSON.stringify({ rounds: 300, agreed: 10, seen: Array(300).fill("1-2") }))
  const after = addResult(pair, true)
  expect([after.rounds, after.agreed, after.seen.length, after.seen.at(-1)]).toEqual([301, 11, 300, "2-9"])
})

it.each(["", "{", "null", "7", "[]", '{"rounds":1}', '{"rounds":1,"agreed":2,"seen":[]}', '{"rounds":1,"agreed":-1,"seen":[]}', '{"rounds":"1","agreed":1,"seen":[]}', '{"rounds":1,"agreed":1,"seen":[3,null]}', '{"rounds":1,"agreed":1,"seen":"1-2"}'])(
  "starts again when %j is stored", (stored) => {
    localStorage.setItem("blind-test", stored)
    expect(readResults()).toEqual({ rounds: 0, agreed: 0, seen: [] })
    expect(addResult([player(1, 60), player(2, 64)], true)).toEqual({ rounds: 1, agreed: 1, seen: ["1-2"] })
    expect(JSON.parse(localStorage.getItem("blind-test")!).rounds).toBe(1)
  })

const numbers = () => within(screen.getByRole("table")).getAllByRole("cell").map((c) => c.textContent)
const start = async () => { open("/blind-test"); await screen.findByRole("button", { name: "Player A" }) }

it("hides who the players are until one is picked", async () => {
  // Real ids, so that one has a photo: LeBron James. The other has none.
  answer(player(2544, 64, { name: "First Hidden", PTS_PG: 27.25, REB_PG: 8 }), player(5, 60, { name: "Second Secret", team: "NYK", team_id: 2, PTS_PG: 20, REB_PG: 9 }))
  await start()
  const page = document.querySelector("main")!
  expect(page.outerHTML).not.toMatch(/Hidden|Secret|BOS|NYK|2544|photos|logos|\/players\/|\/teams\/|>6[04]<|rating/)
  expect(page.querySelectorAll("a, img, .font-bold[style], .text-good, .text-bad")).toHaveLength(0)
  expect(within(screen.getByRole("table")).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Player A", "Stat", "Player B"])
  expect(within(screen.getByRole("table")).getAllByRole("rowheader").map((h) => h.textContent)).toEqual(["PTS", "REB", "AST", "TS%", "STOCKS", "BPM"])
  const first = numbers()[0] === "27.3" ? 0 : 1 // on a random side
  expect(numbers().filter((_, i) => i % 2 === first)).toEqual(["27.3", "8.0", "4.0", "60.0", "1.0", "−1.5"])
  const looks = within(screen.getByRole("table")).getAllByRole("cell").map((c) => [c.innerHTML.includes("<"), c.getAttribute("style")])
  expect(new Set(looks.map(String)).size).toBe(1) // nothing is marked as best

  const before = numbers()
  await userEvent.click(screen.getByRole("button", { name: first ? "Player B" : "Player A" }))
  expect(numbers()).toEqual(before)
  expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Our rating agrees, 64 to 60")
  const card = within(screen.getByRole("region", { name: "First Hidden" }))
  expect(card.getByRole("link", { name: "First Hidden" }).getAttribute("href")).toBe("/players/2544")
  expect(card.getByRole("link", { name: "BOS" }).getAttribute("href")).toBe("/teams/1")
  expect([card.getByText("64"), card.getByText("Your pick")]).toHaveLength(2)
  expect(page.querySelector('img[src="/photos/2544.webp"]')).toBeTruthy()
  expect(screen.getByText(/Photo of First Hidden/).textContent).toBe("Photo of First Hidden: Erik Drost, CC BY 2.0, cropped")
  expect(screen.queryByText(/Photo of Second Secret/)).toBeNull()
  expect(within(screen.getByRole("region", { name: "Second Secret" })).queryByText("Your pick")).toBeNull()
  expect(screen.getByText("1 of 1")).toBeTruthy()
})

it("can be played with the keyboard, and counts how often the rating agrees", async () => {
  answer(player(1, 60), player(2, 64), player(3, 80), player(4, 84))
  await start()
  expect(screen.queryByText(/ of \d/)).toBeNull() // no count before the first pick
  const shown = new Set<string>()
  let agreed = 0
  for (let round = 1; round <= 2; round++) {
    screen.getByRole("button", { name: "Player A" }).focus()
    await userEvent.keyboard("{Enter}")
    const names = screen.getAllByRole("region", { name: /^Name/ }).map((r) => r.getAttribute("aria-label")!)
    names.forEach((n) => shown.add(n))
    const right = /Name[24]/.test(names[0])
    agreed += Number(right)
    const [high, low] = shown.size && /Name[12]/.test(names[0]) ? [64, 60] : [84, 80]
    const heading = screen.getByRole("heading", { level: 2 })
    expect(heading.textContent).toBe(right ? `Our rating agrees, ${high} to ${low}` : `Our rating prefers ${names[1]}, ${high} to ${low}`)
    expect(document.activeElement).toBe(heading)
    expect(screen.getByText(`${agreed} of ${round}`)).toBeTruthy()
    await userEvent.tab()
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Next pair" }))
    await userEvent.keyboard("{Enter}")
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Who is better?" }))
    expect(screen.queryByRole("region", { name: /^Name/ })).toBeNull()
    await userEvent.tab()
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Player A" }))
  }
  expect(shown.size).toBe(4) // nobody twice in a row
  expect(fake.asked.filter((u) => u.includes("/players"))).toHaveLength(1) // nothing is sent
})

it("works when the browser stores nothing, also after a visit to another page", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked") })
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked") })
  answer(player(1, 60), player(2, 64))
  await start()
  await userEvent.click(screen.getByRole("button", { name: "Player A" }))
  expect(screen.getByText(/^[01] of 1$/)).toBeTruthy()
  await userEvent.click(screen.getByRole("link", { name: "Standings" }))
  await userEvent.click(screen.getByRole("link", { name: "Blind test" }))
  expect(await screen.findByText(/^[01] of 1$/)).toBeTruthy()
})

it("is the last page of the menu, and never keeps a season", async () => {
  open("/players?season=2025-26")
  const links = within(screen.getByRole("navigation", { name: "Main" })).getAllByRole("link")
  expect(links.slice(-2).map((l) => [l.textContent, l.getAttribute("href")])).toEqual([["Schedule", "/schedule"], ["Blind test", "/blind-test"]])
})

it("says so when nobody can be paired, and can try again after a failure", async () => {
  fake.broken = /\/players\?/
  open("/blind-test")
  const again = await screen.findByRole("button", { name: "Try again" })
  expect(address).toBe("/blind-test")
  fake.broken = /^$/
  answer(player(1, 60))
  await userEvent.click(again)
  await waitFor(() => expect(screen.getByText(/Too few players have played enough/)).toBeTruthy())
})
