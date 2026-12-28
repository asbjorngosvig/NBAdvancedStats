import { act, renderHook } from "@testing-library/react"
import { createElement, type ReactNode } from "react"
import { MemoryRouter } from "react-router"
import { useAddress } from "../lib/address"
import { readFileSync } from "node:fs"
import { PARTS } from "../pages/RatingsPage"
import { describe, expect, it, vi } from "vitest"
import { clearAnswers, load, type Kind } from "../lib/api"
import { addDays, addMonths, isDay, latestDay, monthGrid, showDay, localDay, showStart, visitorDay, weekStart } from "../lib/dates"
import { ownDays } from "../lib/schedule"
import { game } from "./site"
import { format, ordinal } from "../lib/format"
import { HEADLINE, perGame, PROFILE } from "../lib/profile"
import { CATEGORIES, columnsOf, formatOf, groupsNeeded, MODES_FOR, statName } from "../lib/stats"
import { boardsFor, leaders, sectionsFor } from "../lib/leaders"
import { RATING, tierOf, tierOfStat } from "../lib/tiers"
import groups from "./groups.json"

describe("numbers", () => {
  it.each([
    [0.5834, "share", "58.3"], [41.74, "percent", "41.7"], [0.2064, "fraction", ".206"], [-0.05, "fraction", "−.050"],
    [1, "fraction", "1.000"], [8.12, "signed", "+8.1"], [-1.94, "signed", "−1.9"], [-0.01, "signed", "0.0"], [0.04, "signed", "0.0"],
    [-0.3, "one", "−0.3"], [-0.04, "one", "0.0"], [1234.4, "whole", "1,234"], [0, "share", "0.0"],
    [null, "one", "–"], [undefined, "whole", "–"], [NaN, "one", "–"], ["7", "one", "–"],
  ] as const)("shows %s as %s: %s", (value, as, text) => expect(format(value, as)).toBe(text))

  it("writes ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 102, 111, 113].map(ordinal))
      .toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "102nd", "111th", "113th"])
  })
})

it("puts ratings and percentiles in tiers", () => {
  expect([100, 96.5, 96.4, 89.5, 89.4, 69.5, 69.4, 49.5, 49.4, 39.5, 39.4, 29.5, 29.4, 0].map((p) => tierOf(p)?.name))
    .toEqual(["S+", "S+", "S", "S", "A", "A", "B", "B", "C", "C", "D", "D", "F", "F"])
  expect([tierOf(null), tierOf(undefined)]).toEqual([undefined, undefined])
})

it("colours a rating by its value, and other stats by their percentile", () => {
  expect(tierOfStat(RATING, 91, 98)?.name).toBe("S") // like the badge
  expect(tierOfStat("DEFENSE_RATING", 91, 98)?.name).toBe("S")
  expect(tierOfStat("PTS", 91, 98)?.name).toBe("S+")
})

it("explains the ratings with the weights that are really used", () => {
  const code = readFileSync("../backend/nbastats/rating.py", "utf8")
  const weights = (name: string) => [...code.split(`${name} = {`)[1].split("}")[0].matchAll(/"(\w+)": ([\d.]+)/g)].map((m) => [m[1], Number(m[2]) * 100] as const)
  PARTS.forEach((part, i) => expect(part.parts.map(([w]) => w)).toEqual(weights(["OFFENSE_WEIGHTS", "DEFENSE_WEIGHTS", "TEAM_WEIGHTS"][i]).map(([, w]) => Math.round(w))))
})

describe("leaders", () => {
  const row = (id: number, value: number | null, percentile: number | null) => ({ id, name: `P${id}`, team_id: 1, team: "T", V: value, percentiles: { V: percentile } })
  const column = (low = false) => ({ stat: "V", label: "V", title: "", format: "one", low }) as unknown as Parameters<typeof leaders>[1]
  const rows = [row(1, 5, 50), row(2, 9, null), row(3, 7, 90), row(4, null, null), row(5, 7, 90), row(6, 1, 0)]
  const top = (low: boolean, count: number) => leaders(rows, column(low), "game", count).map((l) => [l.row.id, l.rank])
  it("leave out those without a percentile, and share a rank when equal", () => {
    expect(top(false, 3)).toEqual([[3, 1], [5, 1], [1, 3]])
    expect(top(true, 2)).toEqual([[6, 1], [1, 2]])
    expect(leaders([], column(), "game", 5)).toEqual([])
  })
  it("have a column for every board", () => {
    expect([boardsFor("players").length, boardsFor("teams").length]).toEqual([12, 12])
  })
  it("cover every stat of a category, except games played", () => {
    for (const category of [...CATEGORIES.players, ...CATEGORIES.teams])
      expect(sectionsFor(category).flatMap((s) => s.boards.map((b) => b.column.stat))).toEqual(columnsOf(category).map((c) => c.stat).filter((s) => s !== "GP"))
  })
})

describe("days", () => {
  it("change at midnight where the visitor is, also in summer time", () => {
    expect(visitorDay(new Date("2026-12-25T22:59:00Z"), "Europe/Copenhagen")).toBe("2026-12-25")
    expect(visitorDay(new Date("2026-12-25T23:00:00Z"), "Europe/Copenhagen")).toBe("2026-12-26")
    expect(visitorDay(new Date("2027-04-10T21:59:00Z"), "Europe/Copenhagen")).toBe("2027-04-10")
    expect(visitorDay(new Date("2027-04-10T22:00:00Z"), "Europe/Copenhagen")).toBe("2027-04-11")
    expect(visitorDay(new Date("2026-12-26T07:59:00Z"), "America/Los_Angeles")).toBe("2026-12-25")
  })
  it("list games on the visitor's own day, earliest day first", () => {
    const games = [game("2026-12-26", { id: "noon", start: "2026-12-26T17:00:00Z" }), game("2026-12-26", { id: "evening", start: "2026-12-27T01:00:00Z" }),
      game("2026-12-26", { id: "no time", start: null }), game("2026-12-27", { id: "next", start: "2026-12-27T20:00:00Z" })]
    const days = (zone: string) => ownDays(games, zone).map((g) => `${g.id} ${g.date.slice(8)}`)
    expect(days("America/New_York")).toEqual(["noon 26", "evening 26", "no time 26", "next 27"])
    expect(days("Europe/Copenhagen")).toEqual(["noon 26", "no time 26", "evening 27", "next 27"])
    expect(days("Pacific/Auckland")).toEqual(["no time 26", "noon 27", "evening 27", "next 28"])
    expect(games[1].date).toBe("2026-12-26") // the answer is kept, so it must not change
  })
  it("adds days and months across years", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01")
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28")
    expect(addMonths("2026-12-31", 1)).toBe("2027-01-01")
    expect(addMonths("2026-01-31", -1)).toBe("2025-12-01")
  })
  it("starts the month on the right weekday", () => {
    const december = monthGrid("2026-12-25") // the 1st is a Tuesday
    expect(december.slice(0, 3)).toEqual([null, "2026-12-01", "2026-12-02"])
    expect(december.at(-1)).toBe("2026-12-31")
    expect(monthGrid("2027-02-10")).toHaveLength(28) // the 1st is a Monday
  })
  it("only accepts real days", () => {
    expect(["2026-12-25", "2026-02-30", "2026-13-01", "25-12-2026", "9999-12-31", "0001-01-01", "", null].map(isDay)).toEqual([true, false, false, false, false, false, false, false])
  })
  it("shows the day itself in every time zone", () => {
    expect(showDay("2026-12-25", { weekday: "short", month: "short", day: "numeric" })).toBe("Fri, Dec 25")
  })
})

describe.each(["players", "teams"] as Kind[])("categories for %s", (kind) => {
  const offered = groups[kind] as Record<string, Record<string, boolean>>
  it("only use stats that the API has, in every mode", () => {
    const missing = CATEGORIES[kind].flatMap((c) => MODES_FOR[kind].flatMap((mode) =>
      Object.entries(groupsNeeded(columnsOf(c), mode)).flatMap(([group, stats]) =>
        stats.filter((s) => !(s in (offered[group] ?? {}))).map((s) => `${group}.${s}`))))
    expect(missing).toEqual([])
    const shown = [...HEADLINE[kind], ...PROFILE[kind].flatMap((p) => p.columns)].map(perGame)
    expect(shown.filter((s) => !(s in offered.calculated))).toEqual([])
  })
  it("agree with the API on where a low number is good", () => {
    for (const c of CATEGORIES[kind].flatMap(columnsOf)) expect(!!c.low, c.stat).toBe(offered[c.group][statName(c, "game")])
  })
  it("use the right unit: some calculated percentages are 0-100, all others are fractions", () => {
    const outOf100 = /^(OPP_)?(USG|AST|TOV|OREB|DREB|REB|STL|BLK)_PCT$/
    for (const c of CATEGORIES[kind].flatMap(columnsOf)) {
      if (c.group === "calculated" && outOf100.test(c.stat)) expect(c.format, c.stat).toBe("percent")
      else if (/PCT/.test(c.stat)) expect(["share", "fraction"], c.stat).toContain(c.format)
      else expect(c.format, c.stat).not.toBe("percent")
    }
  })
  it("explain every stat in a few words, not by spelling out its name", () => {
    for (const c of CATEGORIES[kind].flatMap(columnsOf)) {
      expect(c.title.length, c.stat).toBeGreaterThan(8)
      expect(c.title.length, c.title).toBeLessThan(95)
      expect(c.title, c.stat).not.toMatch(/^((Offensive|Defensive) )?(Win Shares|Box Plus|Value over|Player Efficiency|Simple Rating|Assists|Steals|Blocks|Rebounds|Turnovers|Points)$/)
    }
    expect(offered.calculated).toHaveProperty(RATING)
    // What a rating is made of belongs in its description, but how much each part counts does not.
    const ratings = CATEGORIES[kind].flatMap(columnsOf).filter((c) => c.stat === RATING || /^(OFFENSE|DEFENSE)_RATING$/.test(c.stat))
    expect(ratings).toHaveLength(kind === "players" ? 3 : 1)
    for (const c of ratings) {
      expect(c.title, c.stat).toContain("Combines")
      expect(c.title, c.stat).not.toContain("%")
    }
  })
  it("show totals as whole numbers", () => {
    const [points, shooting] = ["PTS", "TS_PCT"].map((stat) => CATEGORIES[kind].flatMap(columnsOf).find((c) => c.stat === stat)!)
    expect([formatOf(points, "total"), formatOf(points, "game"), formatOf(shooting, "total")]).toEqual(["whole", "one", "share"])
  })
  it("have no stat twice, and sort by a column they show", () => {
    for (const c of CATEGORIES[kind]) {
      const stats = columnsOf(c).map((column) => column.stat)
      expect(new Set(stats).size, c.name).toBe(stats.length)
      expect(stats).toContain(c.sort)
      for (const mode of MODES_FOR[kind]) { // the same name in two groups would overwrite the other
        const names = columnsOf(c).map((column) => statName(column, mode))
        expect(new Set(names).size, c.name).toBe(names.length)
      }
    }
  })
})

it("has Real 3P% only for players, beside 3P%", () => {
  const stats = (kind: Kind) => CATEGORIES[kind].map((c) => columnsOf(c).map((s) => s.stat)).filter((c) => c.includes("REAL_3P_PCT"))
  expect(stats("teams")).toEqual([])
  expect(stats("players")).toHaveLength(1)
  expect(stats("players")[0].join()).toContain("FG3_PCT,REAL_3P_PCT")
  expect(PROFILE.players.find((p) => p.name === "Shooting")!.columns.map((c) => c.stat)).toContain("REAL_3P_PCT")
})

describe("loading", () => {
  it("asks once for the same address, but asks again after an error", async () => {
    clearAnswers()
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockResolvedValue(new Response('{"a":1}'))
    vi.stubGlobal("fetch", fetch)
    await expect(load("/x")).rejects.toMatchObject({ status: 503 })
    expect(await Promise.all([load("/x"), load("/x")])).toEqual([{ a: 1 }, { a: 1 }])
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})

it("adds the weekday to a start that is on another day for the visitor", () => {
  const late = "2026-12-28T00:00:00Z" // Sunday evening in New York
  expect(localDay(late, "2026-12-27", "Europe/Copenhagen")).toBe("2026-12-28")
  expect(showStart(late, "2026-12-27", "Europe/Copenhagen")).toMatch(/^Mon 1:00\sAM$/)
  expect(showStart(late, "2026-12-27", "America/New_York")).toMatch(/^7:00\sPM$/)
  expect(showStart("2026-12-27T11:05:00Z", "2026-12-27", "Europe/Copenhagen")).toMatch(/^12:05\sPM$/)
  expect(showStart("2026-12-26T23:30:00Z", "2026-12-27", "Europe/Copenhagen")).toMatch(/^12:30\sAM$/)
  expect(localDay(null, "2026-12-27")).toBe("2026-12-27")
  expect(showStart(null, "2026-12-27")).toBe("Time TBD")
})

it("changes the address with a function that stays the same", () => {
  let renders = 0
  const { result } = renderHook(() => { renders++; return useAddress() },
    { wrapper: ({ children }: { children: ReactNode }) => createElement(MemoryRouter, null, children) })
  const set = result.current[1]
  act(() => set({ q: "a", mode: "36" }))
  expect(String(result.current[0])).toBe("q=a&mode=36")
  expect(result.current[1]).toBe(set) // otherwise an effect that uses it would run forever
  const before = renders
  act(() => set({ q: "a" }))
  expect(renders).toBe(before) // nothing changed
})

it.each(["players", "teams"] as const)("features true shooting in the shooting stats of %s", (kind) => {
  expect(CATEGORIES[kind].find((c) => c.id === "shooting")!.sort).toBe("TS_PCT")
})

it("starts the week on Monday", () => {
  expect(["2026-12-27", "2026-12-28", "2027-01-01"].map(weekStart)).toEqual(["2026-12-21", "2026-12-28", "2026-12-28"])
})

it("finds the latest day of games in the time zone of the visitor", () => {
  const games = [{ id: "afternoon", date: "2026-12-26", start: "2026-12-26T20:30:00Z" }, { id: "evening", date: "2026-12-26", start: "2026-12-27T01:00:00Z" },
    { id: "night before", date: "2026-12-25", start: "2026-12-26T03:30:00Z" }, { id: "no time", date: "2026-12-26", start: null }]
  const found = (zone: string, of = games) => { const { day, items } = latestDay(of, zone); return [day, ...items.map((g) => g.id)] }
  expect(found("America/New_York")).toEqual(["2026-12-26", "afternoon", "evening", "no time"])
  expect(found("Europe/Copenhagen")).toEqual(["2026-12-27", "evening"]) // the afternoon was on the day before
  expect(found("Pacific/Auckland")).toEqual(["2026-12-27", "afternoon", "evening"])
  expect(found("Pacific/Honolulu", games.slice(1, 3))).toEqual(["2026-12-26", "evening"])
  expect(latestDay([])).toEqual({ day: undefined, items: [] })
  // Copenhagen changes to winter time on October 25 at 3 AM: 22:30 UTC is after midnight before that, and not after it.
  const autumn = [{ id: "summer time", date: "2026-10-24", start: "2026-10-24T22:30:00Z" }, { id: "winter time", date: "2026-10-25", start: "2026-10-25T22:30:00Z" }]
  expect(found("Europe/Copenhagen", autumn)).toEqual(["2026-10-25", "summer time", "winter time"])
})
