import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, expect, it, vi } from "vitest"
import type { Row } from "../lib/api"
import { addResult, forgetResults, nextPair, preferred, readResults, type Pair, type Pairs } from "../lib/pick"
import { address, fake, open } from "./site"

const player = (id: number, RATING: number, changes: object = {}): Row => ({ id, name: `Name${id} Last${id}`, team_id: 1, team: "BOS", RATING,
  PTS_PG: id, REB_PG: 50 - id, AST_PG: 4, TS_PCT: 0.6, STOCKS_PG: 1, BPM: -1.5, ...changes })
const list = (pairs: [number, number][], ...players: Row[]): Pairs => ({ season: "2026-27", pairs, players })
const answer = (...given: Parameters<typeof list>) => { fake.replies["/api/pairs"] = list(...given) }
const everyone = (answers: Record<string, number>, counted = true) => { fake.replies["/api/pairs/answers"] = { counted, answers } }
const ids = (pair: Pair | null) => pair?.map((p) => p.id).sort((a, b) => a - b)
beforeEach(forgetResults)

it("goes through the pairs in the order of the list, which is the same for everyone", () => {
  const data = list([[1, 2], [3, 4], [1, 3], [2, 4]], ...[1, 2, 3, 4].map((id) => player(id, 60 + 3 * id)))
  const seen: string[] = []
  for (const expected of ["1-2", "3-4", "1-3", "2-4", "1-3", "2-4"]) { // nobody twice in a row, and then the one from longest ago without them
    seen.push(ids(nextPair(data, seen))!.join("-"))
    expect(seen.at(-1)).toBe(expected)
  }
  expect(ids(nextPair(data, ["1-2", "9-10"]))).toEqual([3, 4]) // the last one was from an older list
  expect(ids(nextPair(data, ["1-3"]))).toEqual([2, 4]) // the first one without them
})

it("puts the better one on either side", () => {
  const data = list([[1, 2]], player(1, 60), player(2, 64))
  expect([0, 0.9].map((random) => nextPair(data, [], () => random)!.map((p) => p.id))).toEqual([[1, 2], [2, 1]])
  expect(ids(nextPair(data, ["1-2"]))).toEqual([1, 2]) // with only one pair there is no other way
  expect([preferred([player(1, 60), player(2, 64)]), preferred([player(1, 60), player(2, 56)])]).toEqual([1, 0])
})

it("has no pair without a list, or without the players", () => {
  expect([nextPair(list([]), []), nextPair(list([[1, 2]], player(1, 60)), [])]).toEqual([null, null])
})

it("keeps the results in the browser, and remembers the latest 1000 pairs", () => {
  const pair: Pair = [player(9, 64), player(2, 60)]
  expect(addResult(pair, true)).toEqual({ rounds: 1, agreed: 1, seen: ["2-9"] })
  expect(addResult(pair, false)).toEqual({ rounds: 2, agreed: 1, seen: ["2-9", "2-9"] })
  expect(readResults()).toEqual(JSON.parse(localStorage.getItem("pick-a-player")!))
  localStorage.setItem("pick-a-player", JSON.stringify({ rounds: 1000, agreed: 10, seen: Array(1000).fill("1-2") }))
  const after = addResult(pair, true)
  expect([after.rounds, after.agreed, after.seen.length, after.seen.at(-1)]).toEqual([1001, 11, 1000, "2-9"])
})

it("goes on from the results of when it was called Blind test", () => {
  localStorage.setItem("blind-test", '{"rounds":5,"agreed":3,"seen":["3-4"]}')
  expect(readResults()).toEqual({ rounds: 5, agreed: 3, seen: ["3-4"] })
  expect(addResult([player(1, 60), player(2, 64)], true)).toEqual({ rounds: 6, agreed: 4, seen: ["3-4", "1-2"] })
  expect([readResults().rounds, localStorage.getItem("blind-test")]).toEqual([6, null])
})

it.each(["", "{", "null", "7", "[]", '{"rounds":1}', '{"rounds":1,"agreed":2,"seen":[]}', '{"rounds":1,"agreed":-1,"seen":[]}', '{"rounds":"1","agreed":1,"seen":[]}', '{"rounds":1,"agreed":1,"seen":[3,null]}', '{"rounds":1,"agreed":1,"seen":"1-2"}'])(
  "starts again when %j is stored", (stored) => {
    localStorage.setItem("pick-a-player", stored)
    expect(readResults()).toEqual({ rounds: 0, agreed: 0, seen: [] })
    expect(addResult([player(1, 60), player(2, 64)], true)).toEqual({ rounds: 1, agreed: 1, seen: ["1-2"] })
    expect(JSON.parse(localStorage.getItem("pick-a-player")!).rounds).toBe(1)
  })

const numbers = () => within(screen.getByRole("table")).getAllByRole("cell").map((c) => c.textContent)
const start = async () => { open("/pick-a-player"); await screen.findByRole("button", { name: "Player A" }) }
/** Picks this player, on whichever side. More points means a higher id here. */
const pick = async (id: number) => {
  const shown = numbers().slice(0, 2).map(Number)
  await userEvent.click(screen.getByRole("button", { name: shown[0] === id ? "Player A" : "Player B" }))
}

it("hides who the players are and what others picked until one is picked", async () => {
  // Real ids, so that one has a photo: LeBron James. The other has none.
  answer([[5, 2544]], player(2544, 64, { name: "First Hidden", PTS_PG: 27.25, REB_PG: 8 }), player(5, 60, { name: "Second Secret", team: "NYK", team_id: 2, PTS_PG: 20, REB_PG: 9 }))
  everyone({ 5: 3, 2544: 9 })
  await start()
  const page = document.querySelector("main")!
  expect(page.outerHTML).not.toMatch(/Hidden|Secret|BOS|NYK|2544|photos|logos|\/players\/|\/teams\/|>6[04]<|rating|answer|picked|\d%/)
  expect(fake.sent).toEqual([])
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

  // 9 of 12 is 75%, in the order of the cards.
  const parts = ["75% picked First Hidden", "25% picked Second Secret"]
  expect(await screen.findByText(`${(first ? parts.toReversed() : parts).join(", ")}. 12 answers.`)).toBeTruthy()
  expect(fake.sent).toEqual([{ pair: first ? [5, 2544] : [2544, 5], choice: 2544 }])
})

it.each<[string, Record<string, number>, boolean, string | RegExp]>([
  ["nobody else yet", { 1: 0, 2: 1 }, true, "You are the first to answer this one."],
  ["nobody at all, because this one did not count", { 1: 0, 2: 0 }, false, "You are the first to answer this one."],
  ["one other, when this one did not count", { 1: 1, 2: 0 }, false, /100% picked Name1 Last1.* 1 answer\.$/],
  ["two who agree", { 1: 0, 2: 2 }, true, /100% picked Name2 Last2.* 2 answers\.$/],
  ["one against very many", { 1: 1, 2: 1999 }, true, /99% picked Name2 Last2.* 2000 answers\.$/],
])("tells what others picked: %s", async (_, answers, counted, text) => {
  answer([[1, 2]], player(1, 60), player(2, 64))
  everyone(answers, counted)
  await start()
  await pick(2)
  expect(await within(screen.getByRole("status")).findByText(text)).toBeTruthy()
  const parts = [...(screen.getByRole("status").textContent ?? "").matchAll(/(\d+)% picked/g)].map((m) => Number(m[1]))
  if (parts.length) expect(parts[0] + parts[1]).toBe(100)
})

it.each(["the server fails", "the connection fails", "it is not JSON"])("goes on without the numbers when %s", async (what) => {
  answer([[1, 2], [3, 4]], player(1, 60), player(2, 64), player(3, 80), player(4, 84))
  await start()
  const usual = fetch
  vi.stubGlobal("fetch", async (url: string, options?: RequestInit) => {
    if (options?.method !== "POST") return usual(url, options)
    if (what === "the connection fails") throw new TypeError("Failed to fetch")
    return new Response("<html>", { status: what === "the server fails" ? 503 : 200 })
  })
  await pick(2)
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull())
  expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Our rating agrees, 64 to 60")
  expect([screen.getByText("1 of 1"), screen.queryByRole("alert"), screen.queryByText(/first to answer|%\s|answers/)]).toEqual([expect.anything(), null, null])
  await userEvent.click(screen.getByRole("button", { name: "Next pair" }))
  expect(numbers().slice(0, 2).sort()).toEqual(["3.0", "4.0"])
})

it("does not send an answer again after a reload or in another tab, but still shows what others picked", async () => {
  answer([[1, 2]], player(1, 60), player(2, 64))
  everyone({ 1: 1, 2: 3 })
  await start()
  addResult([player(1, 60), player(2, 64)], true) // the other tab, or the time before
  await pick(1)
  expect(await screen.findByText(/75% picked Name2 Last2.* 4 answers/)).toBeTruthy()
  expect(fake.sent).toEqual([{ pair: expect.arrayContaining([1, 2]), choice: null }])
})

it("sends one answer when a player is pressed twice", async () => {
  answer([[1, 2]], player(1, 60), player(2, 64))
  await start()
  await userEvent.dblClick(screen.getByRole("button", { name: "Player A" }))
  expect(fake.sent).toHaveLength(1)
  expect(readResults().rounds).toBe(1)
})

it("does not show the numbers of the pair before", async () => {
  answer([[1, 2], [3, 4]], player(1, 60), player(2, 64), player(3, 80), player(4, 84))
  await start()
  const waiting: ((r: Response) => void)[] = []
  vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => { waiting.push(resolve) }))
  await pick(2)
  await userEvent.click(screen.getByRole("button", { name: "Next pair" }))
  await pick(4)
  const reply = (answers: object) => new Response(JSON.stringify({ counted: true, answers }))
  waiting[1](reply({ 3: 1, 4: 3 }))
  expect(await screen.findByText(/75% picked Name4 Last4/)).toBeTruthy()
  waiting[0](reply({ 1: 9, 2: 1 })) // later than the one after it
  await new Promise((r) => { setTimeout(r, 50) })
  expect(screen.getByText(/75% picked Name4 Last4/)).toBeTruthy()
})

it("can be played with the keyboard, and counts how often the rating agrees", async () => {
  answer([[1, 2], [3, 4]], player(1, 60), player(2, 64), player(3, 80), player(4, 84))
  await start()
  expect(screen.queryByText(/ of \d/)).toBeNull() // no count before the first pick
  let agreed = 0
  for (let round = 1; round <= 2; round++) {
    screen.getByRole("button", { name: "Player A" }).focus()
    await userEvent.keyboard("{Enter}")
    const names = screen.getAllByRole("region", { name: /^Name/ }).map((r) => r.getAttribute("aria-label")!)
    const right = /Name[24]/.test(names[0]), [high, low] = round === 1 ? [64, 60] : [84, 80]
    agreed += Number(right)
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
  expect(fake.asked.filter((u) => u === "/api/pairs")).toHaveLength(1)
})

it("works when the browser stores nothing, also after a visit to another page", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked") })
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked") })
  answer([[1, 2]], player(1, 60), player(2, 64))
  await start()
  await pick(1)
  expect(screen.getByText("0 of 1")).toBeTruthy()
  await userEvent.click(screen.getByRole("link", { name: "Standings" }))
  await userEvent.click(screen.getByRole("link", { name: "Pick a player" }))
  expect(await screen.findByText("0 of 1")).toBeTruthy()
  await pick(1)
  expect(fake.sent).toMatchObject([{ choice: 1 }, { choice: null }])
})

it("is the last page of the menu, and never keeps a season", async () => {
  open("/players?season=2025-26")
  const links = within(screen.getByRole("navigation", { name: "Main" })).getAllByRole("link")
  expect(links.slice(-2).map((l) => [l.textContent, l.getAttribute("href")])).toEqual([["Schedule", "/schedule"], ["Pick a player", "/pick-a-player"]])
})

it("can still be reached at its old address", async () => {
  open("/blind-test")
  expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Pick a player")
  expect(address).toBe("/pick-a-player")
})

it("says so when nobody can be paired, and can try again after a failure", async () => {
  fake.broken = /\/pairs$/
  open("/pick-a-player")
  const again = await screen.findByRole("button", { name: "Try again" })
  fake.broken = /^$/
  answer([])
  await userEvent.click(again)
  await waitFor(() => expect(screen.getByText(/Too few players have played enough/)).toBeTruthy())
})
