import { act, renderHook } from "@testing-library/react"
import { createElement, type ReactNode } from "react"
import { MemoryRouter } from "react-router"
import { useAddress } from "../lib/address"
import { readFileSync } from "node:fs"
import { OFFENSE_SHARE, PARTS } from "../pages/RatingsPage"
import { describe, expect, it, vi } from "vitest"
import { clearAnswers, load, type Kind } from "../lib/api"
import { addDays, addMonths, gameDay, isDay, monthGrid, showDay, localDay, showStart } from "../lib/dates"
import { format, ordinal } from "../lib/format"
import { HEADLINE, perGame, PROFILE } from "../lib/profile"
import { CATEGORIES, columnsOf, formatOf, groupsNeeded, MODES_FOR, statName } from "../lib/stats"
import { boardsFor, leaders } from "../lib/leaders"
import { RATING, tierOf, tierOfRating, tierOfStat } from "../lib/tiers"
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

it("puts percentiles in tiers", () => {
  expect([100, 96.5, 96.4, 90, 89.4, 70, 40, 15, 14.4, 0].map((p) => tierOf(p)?.name))
    .toEqual(["S+", "S+", "S", "S", "A", "A", "B", "C", "D", "D"])
  expect([tierOf(null), tierOf(undefined)]).toEqual([undefined, undefined])
})

it("puts overall ratings in tiers of their own", () => {
  expect([100, 89.5, 89.4, 84.5, 84.4, 65, 64.4, 50, 35, 34.4, 0].map((r) => tierOfRating(r)?.name))
    .toEqual(["S+", "S+", "S", "S", "A", "A", "B", "B", "C", "D", "D"])
  expect(tierOfRating(null)).toBeUndefined()
  expect(tierOfStat(RATING, 91, 93)?.name).toBe("S+") // like the badge
  expect(tierOfStat("DEFENSE_RATING", 91, 93)?.name).toBe("S+")
  expect(tierOfStat("PTS", 91, 93)?.name).toBe("S")
})

it("explains the ratings with the weights that are really used", () => {
  const code = readFileSync("../backend/nbastats/rating.py", "utf8")
  const weights = (name: string) => [...code.split(`${name} = {`)[1].split("}")[0].matchAll(/"(\w+)": ([\d.]+)/g)].map((m) => [m[1], Number(m[2]) * 100] as const)
  PARTS.forEach((part, i) => expect(part.parts.map(([w]) => w)).toEqual(weights(["OFFENSE_WEIGHTS", "DEFENSE_WEIGHTS", "TEAM_WEIGHTS"][i]).map(([, w]) => Math.round(w))))
  expect(OFFENSE_SHARE).toBe(100 * Number(code.match(/OFFENSE_SHARE = ([\d.]+)/)![1]))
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
})

describe("days", () => {
  it("changes game day at six in the morning US Eastern time, also in summer time", () => {
    expect(gameDay(new Date("2026-12-25T10:59:00Z"))).toBe("2026-12-24")
    expect(gameDay(new Date("2026-12-25T11:00:00Z"))).toBe("2026-12-25")
    expect(gameDay(new Date("2027-04-10T09:59:00Z"))).toBe("2027-04-09")
    expect(gameDay(new Date("2027-04-10T10:00:00Z"))).toBe("2027-04-10")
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
      Object.entries(groupsNeeded(c, mode)).flatMap(([group, stats]) =>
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
  expect(showStart(late, "2026-12-27", "Europe/Copenhagen")).toMatch(/^Mon 0?1[:.]00/)
  expect(showStart(late, "2026-12-27", "America/New_York")).toMatch(/^0?7[:.]00|^19[:.]00/)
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
