import AxeBuilder from "@axe-core/playwright"
import type { Page } from "@playwright/test"
import { expect, PAGES, test } from "./check"

const ready = async (page: Page, path: string) => {
  await page.goto(path)
  await page.waitForLoadState("networkidle")
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await expect(page.getByText("Loading…")).toHaveCount(0)
}

/** Text that is hard to read. The one exception, chosen by the owner of the site: the best numbers in light mode have the
 *  bright orange of the S+ badge, which cannot reach the usual contrast of 4.5 on white. They are bold and need 3. */
const unreadable = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withRules("color-contrast").analyze()
  const light = await page.evaluate(() => document.documentElement.dataset.theme === "light")
  return violations.flatMap((v) => v.nodes)
    .filter((n) => !(light && n.html.includes("color: var(--text-top)") && n.any[0]?.data?.contrastRatio >= 3))
    .map((n) => `${n.target} ${n.any[0]?.message ?? ""}`)
}

test("only the best numbers in light mode may have less contrast, and not less than 3", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("theme", "light"))
  await ready(page, "/players")
  const best = page.locator('td span[style*="--text-top"]').first()
  await expect(best).toBeVisible()
  expect(await unreadable(page)).toEqual([])
  await best.evaluate((e) => e.style.setProperty("--text-top", "#f28500")) // 2.6
  expect(await unreadable(page)).toHaveLength(1)
  await best.evaluate((e) => e.style.removeProperty("--text-top"))
  await page.locator('td span[style*="--text-a"]').first().evaluate((e) => { e.style.color = "#e87400" }) // the same orange
  expect(await unreadable(page)).toHaveLength(1)
})

for (const path of ["/players", "/teams/1", "/players/101", "/games/g000", "/games/0590", "/standings", "/standings?view=expected"]) {
  test(`small coloured numbers are heavy enough in light mode on ${path}`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("theme", "light"))
    await ready(page, path)
    const numbers = await page.locator("main").evaluate((main) => {
      const style = getComputedStyle(document.documentElement), probe = document.body.appendChild(document.createElement("i"))
      const colors = ["top", "s", "a", "f"].map((t) => `--text-${t}`).concat("--good", "--bad").map((name) => {
        probe.style.color = style.getPropertyValue(name)
        return getComputedStyle(probe).color
      })
      probe.remove()
      return [...main.querySelectorAll("*")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) && colors.includes(getComputedStyle(e).color))
        .map((e) => ({ text: e.textContent, weight: Number(getComputedStyle(e).fontWeight) }))
    })
    expect(numbers.length).toBeGreaterThan(0)
    expect(numbers.filter((n) => n.weight < 700)).toEqual([])
  })
}

for (const path of PAGES) {
  test(`${path} fits every screen and is accessible`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" })
    await ready(page, path)
    for (const width of [360, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 800 })
      const tooWide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect.soft(tooWide, `pixels too wide at ${width}`).toBeLessThanOrEqual(0)
    }
    for (const theme of ["dark", "light"]) {
      await page.evaluate((t) => localStorage.setItem("theme", t), theme)
      await ready(page, path)
      expect.soft((await unreadable(page)).slice(0, 3), theme).toEqual([])
      if (theme === "light") continue // only the colours differ
      // A day in the bar shows "Tue 22" and is called "Tuesday, December 22, 3 games", which says more.
      const { violations } = await new AxeBuilder({ page }).disableRules(["label-content-name-mismatch", "color-contrast"]).analyze()
      expect.soft(violations.map((v) => `${v.id}: ${v.help} ${v.nodes.slice(0, 3)
        .map((n) => `${n.target} ${n.any[0]?.message ?? ""}`).join(" | ")}`), theme).toEqual([])
    }
  })
}

test("a game being played is readable in both themes", async ({ page }) => {
  // The other tests only see one at certain hours.
  await page.route("**/api/schedule?*", async (route) => {
    const response = await route.fetch(), body = await response.json()
    const start = new Date(Date.now() - 3_600_000).toISOString()
    await route.fulfill({ response, json: { ...body, rows: body.rows.map((g: object) => ({ ...g, status: "live", start })) } })
  })
  for (const theme of ["dark", "light"]) {
    await page.goto("/schedule")
    await page.evaluate((t) => localStorage.setItem("theme", t), theme)
    await ready(page, "/schedule")
    await expect(page.getByText("In progress").first()).toBeVisible()
    expect.soft((await unreadable(page)).slice(0, 3), theme).toEqual([])
  }
})

test("the score of a game being played fits and is readable", async ({ page }) => {
  const at = new Date().toISOString()
  const games: { id: string }[] = []
  await page.route("**/api/schedule?*", async (route) => {
    const response = await route.fetch(), body = await response.json()
    const rows = body.rows.map((g: { id: string }) => ({ ...g, status: "scheduled", start: new Date(Date.now() - 7_200_000).toISOString() }))
    games.push(...rows)
    await route.fulfill({ response, json: { ...body, rows } })
  })
  await page.route("**/api/live", (route) => route.fulfill({ json: { games: games.map((g) => ({
    id: g.id, status: "live", status_text: "End of 3rd Qtr", updated_at: at, home: { score: 101, periods: [40, 30, 31] }, away: { score: 99, periods: [33, 33, 33] } })) } }))
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto("/schedule")
    await ready(page, "/schedule")
    const boxes = page.getByRole("list", { name: /^Games on/ }).getByRole("listitem")
    await expect(boxes.first()).toContainText(/End of 3rd Qtr at \d+:\d\d [AP]M/)
    expect(await boxes.evaluateAll((all) => all.filter((b) => b.scrollWidth > b.clientWidth).length)).toBe(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    expect.soft((await unreadable(page)).slice(0, 3), String(width)).toEqual([])
  }
})

test("a direct profile keeps its first stats until the interactive page is ready", async ({ page }) => {
  const pending = Promise.withResolvers<void>()
  await page.route("**/players/101", async route => {
    if (!route.request().isNavigationRequest()) {
      await pending.promise
      await route.continue()
      return
    }
    const response = await route.fetch()
    const body = (await response.text()).replace('<div id="root"></div>',
      '<div id="root"><div id="profile-summary"><h1>Initial name</h1><table><tbody><tr><td>25.5</td></tr></tbody></table></div></div>')
    await route.fulfill({ response, body })
  })
  try {
    const request = page.waitForRequest("**/api/players/101")
    await page.goto("/players/101")
    await request
    await expect(page.getByRole("status").getByRole("cell", { name: "25.5" })).toBeVisible()
  } finally { pending.resolve() }
  await expect(page.locator("#profile-summary")).toHaveCount(0)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
})

test("loading a profile keeps the footer below the screen", async ({ page }) => {
  const pending = Promise.withResolvers<void>()
  await page.route("**/api/players/101", async route => {
    await pending.promise
    await route.continue()
  })
  try {
    await page.goto("/players/101")
    await expect(page.getByText("Loading…", { exact: true })).toBeVisible()
    for (const width of [375, 1366]) {
      await page.setViewportSize({ width, height: 812 })
      expect((await page.getByRole("contentinfo").boundingBox())!.y).toBeGreaterThanOrEqual(812)
    }
  } finally { pending.resolve() }
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
})

test("on phones the leaders wait below the space for five best games", async ({ page }) => {
  const pending = Promise.withResolvers<void>()
  await page.setViewportSize({ width: 375, height: 812 })
  await page.route("**/api/best-games", async route => {
    await pending.promise
    await route.continue()
  })
  const panel = page.getByRole("region", { name: "Best games" })
  try {
    await page.goto("/")
    await expect(panel.getByRole("status")).toBeVisible()
    const box = (await panel.boundingBox())!
    expect(box.y + box.height).toBeGreaterThanOrEqual(812)
  } finally { pending.resolve() }
  await expect(panel.getByRole("status")).toHaveCount(0)
  await expect(panel.getByRole("listitem").first()).toBeVisible()
})

test("the bars of a player fit from phone to desktop, also with a long career", async ({ page }) => {
  await page.route("**/api/players/101", async (route) => {
    const response = await route.fetch(), body = await response.json()
    const stats = { ...body.career.stats, PTS: 43874, PTS_PG: 26.7, REB: 12254, FGM: 16124, BPM: -10.1 }
    await route.fulfill({ response, json: { ...body, stats: { ...body.stats, BPM: { ...body.stats.BPM, value: -10.3 } }, career: { seasons: 24, games: 1646, stats } } })
  })
  await ready(page, "/players/101")
  for (const width of [360, 375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    for (const name of ["2026-27", "Career"]) {
      const cells = page.getByRole("region", { name, exact: true }).locator("dl > div")
      await expect(cells).toHaveCount(9)
      const bad = await cells.evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth || e.lastElementChild!.getBoundingClientRect().height > 40).map((e) => e.textContent))
      expect(bad, `${name} at ${width}`).toEqual([])
      const close = await cells.evaluateAll((all) => all.filter((e) => {
        const text = document.createRange()
        text.selectNodeContents(e.children[1])
        return e.getBoundingClientRect().right - text.getBoundingClientRect().right < 6
      }).map((e) => e.textContent))
      expect(close, `numbers at the edge of ${name} at ${width}`).toEqual([])
    }
  }
  await ready(page, "/players/108") // began before the seasons that are stored
  await expect(page.getByRole("region", { name: "2026-27", exact: true })).toBeVisible()
  await expect(page.getByRole("region", { name: "Career" })).toHaveCount(0)
})

for (const [path, games] of [["/players/101", 1], ["/players/101", 5], ["/teams/1", 1], ["/teams/1", 5]] as const) {
  test(`recent games are at the top of their card with normal rows: ${games} on ${path}`, async ({ page }) => {
    await page.route(`**/api${path}/games`, async (route) => {
      const response = await route.fetch(), body = await response.json()
      await route.fulfill({ response, json: { ...body, rows: body.rows.slice(0, games) } })
    })
    await ready(page, path)
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 800 })
      const card = page.getByRole("region", { name: "Recent games" }), rows = card.getByRole("listitem")
      await expect(rows).toHaveCount(games)
      for (const row of await rows.all()) expect((await row.boundingBox())!.height).toBeLessThan(48)
      expect((await rows.first().boundingBox())!.y - (await card.boundingBox())!.y).toBeLessThan(60)
    }
  })
}

test("ranks up to three digits line up beside the percentiles", async ({ page }) => {
  await page.route("**/api/players/101", async (route) => {
    const response = await route.fetch(), body = await response.json()
    for (const [stat, rank] of [["PTS_PG", 303], ["FGA_PG", 2], ["FTA_PG", null]] as const) body.stats[stat].rank = rank
    await route.fulfill({ response, json: body })
  })
  await ready(page, "/players/101?view=scoring")
  const rows = page.locator("section", { has: page.getByRole("heading", { name: "Stats", exact: true }) }).locator("section").first().locator("li")
  await expect(rows.nth(0)).toContainText("303rd")
  for (const width of [360, 375, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    const bad = await rows.evaluateAll((all) => all.flatMap((li) => [...li.children].slice(2)).filter((e) => e.scrollWidth > e.clientWidth || e.clientHeight > 24).map((e) => e.textContent))
    expect(bad, `cut or wrapped at ${width}`).toEqual([])
    const edges = await rows.evaluateAll((all) => all.map((li) => Math.round(li.children[3].getBoundingClientRect().right)))
    expect(new Set(edges).size).toBe(1)
  }
})

test("small tables fit beside each other and on phones", async ({ page }) => {
  await ready(page, "/teams/1")
  for (const width of [375, 1024]) {
    await page.setViewportSize({ width, height: 800 })
    for (const name of ["Recent games", "Schedule", "Injuries", "Lineups", "On and off court", "Play types", "Shot zones"]) {
      const cut = await page.getByRole("region", { name }).evaluate((e) => e.scrollWidth - e.clientWidth)
      expect(cut, `${name} at ${width}`).toBeLessThanOrEqual(0)
    }
  }
})

test("the games in a game log are not covered by the next column on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  for (const path of ["/players/101", "/teams/1"]) {
    await ready(page, path)
    const log = page.getByRole("region", { name: "Game log" })
    await expect(log.locator("img").first()).toBeAttached()
    expect(await log.locator("td").evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent)), path).toEqual([])
  }
})

test("the numbers of a player are on the first screen of a phone, before the details", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await ready(page, "/players/101")
  const numbers = (await page.getByRole("region", { name: "2026-27", exact: true }).boundingBox())!, details = page.getByRole("region", { name: "Details" })
  for (const name of ["PTS", "AST", "REB"]) await expect(page.getByRole("region", { name: "2026-27", exact: true }).locator("dl > div", { hasText: name })).toBeInViewport({ ratio: 1 })
  expect((await details.boundingBox())!.y).toBeGreaterThan(numbers.y + numbers.height)
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(details).toHaveCount(0)
  await expect(page.locator("header dl").filter({ hasText: "Draft" })).toBeVisible()
})

test("the numbers in the squares of a season are readable in both themes", async ({ page }) => {
  await page.route("**/api/players/101/games", async (route) => { // one of each strength
    const response = await route.fetch(), body = await response.json()
    await route.fulfill({ response, json: { ...body, rows: body.rows.map((r: object, i: number) => ({ ...r, GAME_SCORE: [0, 5, 12, 20, 30][i % 5] })) } })
  })
  for (const theme of ["dark", "light"]) {
    await ready(page, "/players/101")
    await page.evaluate((t) => localStorage.setItem("theme", t), theme)
    await ready(page, "/players/101")
    const contrast = await page.getByRole("region", { name: "Game Score" }).evaluate((card) => {
      const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!
      const light = (color: string) => { // of a colour in any notation
        canvas.fillStyle = color
        canvas.fillRect(0, 0, 1, 1)
        const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
        return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05
      }
      return [0, 1, 2, 3, 4].map((step) => {
        const { color, backgroundColor } = getComputedStyle(card.querySelector(`[data-step="${step}"]`)!), [a, b] = [light(color), light(backgroundColor)]
        return Math.max(a, b) / Math.min(a, b)
      })
    })
    for (const c of contrast) expect(c, `${theme}: ${contrast.map((n) => n.toFixed(1))}`).toBeGreaterThanOrEqual(4.5)
  }
})

test("the button to compare covers no facts on a phone", async ({ page }) => {
  await page.route("**/api/players/101?*", async (route) => { // no age, as in earlier seasons, and a long school
    const response = await route.fetch(), body = await response.json()
    await route.fulfill({ response, json: { ...body, age: null, college: "St. Vincent-St. Mary HS (OH)" } })
  })
  await page.setViewportSize({ width: 375, height: 800 })
  await ready(page, "/players/101?season=2024-25")
  const button = (await page.getByRole("link", { name: "Compare" }).last().boundingBox())!
  const facts = page.getByRole("region", { name: "Details" }).locator("dd")
  await expect(facts).not.toHaveCount(0)
  const covered = await facts.evaluateAll((all, b) => all.filter((e) => {
    const text = document.createRange()
    text.selectNodeContents(e)
    return [...text.getClientRects()].some((r) => r.right > b.x && r.left < b.x + b.width && r.bottom > b.y && r.top < b.y + b.height)
  }).map((e) => e.textContent), button)
  expect(covered).toEqual([])
})

for (const [kind, text] of [["scheduled", /[AP]M$/], ["live", /POR 101–109 MIN.*End of 3rd Qtr at/], ["final", /L 102-101/]] as const) {
  test(`my team fits every screen and is readable with a ${kind} game`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    const start = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString()
    await page.route("**/api/schedule?*", async (route) => {
      const response = await route.fetch(), body = await response.json(), g = body.rows[0]
      const side = (id: number, team: string, name: string) => ({ ...g.home, id, team, name, score: kind === "final" ? 100 + id : null })
      const row = { ...g, id: "g000", start: start({ scheduled: 100, live: -2, final: -4 }[kind]), status: kind === "live" ? "scheduled" : kind, home: side(1, "POR", "Portland Trail Blazers"), away: side(2, "MIN", "Minnesota Timberwolves") }
      await route.fulfill({ response, json: { ...body, rows: [row] } })
    })
    await page.route("**/api/live", (route) => route.fulfill({ json: { games: [{ id: "g000", status: "live", status_text: "End of 3rd Qtr", updated_at: start(0), home: { score: 101, periods: [] }, away: { score: 109, periods: [] } }] } }))
    const card = page.getByRole("region", { name: "My team" })
    for (const theme of ["dark", "light"]) {
      await page.addInitScript((t) => { localStorage.setItem("theme", t); localStorage.setItem("my-team", "1") }, theme)
      await ready(page, "/")
      await expect(card.getByRole("link").last()).toHaveText(text)
      for (const width of [360, 375, 768, 1024, 1280]) {
        await page.setViewportSize({ width, height: 800 })
        const cut = await card.evaluate((c) => [c, ...c.querySelectorAll<HTMLElement>("*")].filter((e) => "offsetWidth" in e && e.clientWidth > 1 // not those for screen readers
          && (e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight + 1)).map((e) => e.textContent))
        expect.soft(cut, String(width)).toEqual([])
        expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), String(width)).toBe(0)
      }
      expect.soft((await unreadable(page)).slice(0, 3), theme).toEqual([])
    }
  })
}

for (const path of ["/", "/standings", "/standings?view=expected", "/teams/1"]) {
  test(`${path} is accessible with and without my team`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    for (const team of ["1", ""]) for (const theme of ["dark", "light"]) {
      await page.addInitScript(([t, id]) => { localStorage.setItem("theme", t); localStorage.setItem("my-team", id) }, [theme, team])
      await ready(page, path)
      if (path === "/" && !team) {
        await page.getByRole("button", { name: "Choose my team" }).click()
        await expect(page.getByRole("dialog", { name: "Choose my team" }).getByRole("button").first()).toBeFocused()
      }
      expect.soft((await unreadable(page)).slice(0, 3), `${theme} ${team}`).toEqual([])
      const { violations } = await new AxeBuilder({ page }).disableRules(["label-content-name-mismatch", "color-contrast"]).analyze()
      expect.soft(violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target).join(" | ")}`)).toEqual([])
    }
  })
}

test("every category of stats fits on the page of a player, with the choice of season above it", async ({ page }) => {
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await ready(page, "/players/101?view=impact")
    const box = page.locator("#stats"), tabs = box.getByRole("tab")
    await expect(box.getByRole("tab", { selected: true })).toHaveText("Impact")
    const chosen = await box.getByRole("tab", { selected: true }).evaluate((e) => { const a = e.getBoundingClientRect(), b = e.closest(".overflow-x-auto")!.getBoundingClientRect(); return a.left >= b.left && a.right <= b.right })
    expect(chosen, `the last tab is in view at ${width}`).toBe(true)
    const [season, more] = [await box.getByRole("button", { name: "This season" }).boundingBox(), await box.getByRole("combobox", { name: "Earlier seasons" }).boundingBox()]
    expect(Math.abs(season!.y + season!.height / 2 - more!.y - more!.height / 2), `one row at ${width}`).toBeLessThan(3)
    for (const tab of await tabs.all()) {
      await tab.click()
      const cut = await box.locator("li > *").evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth || e.clientHeight > 24).map((e) => e.textContent))
      expect(cut, `${await tab.textContent()} at ${width}`).toEqual([])
      expect(await box.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
    }
  }
})

test("another season leaves the choice where it was on the screen", async ({ page }) => {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await ready(page, "/players/101")
    const box = page.locator("#stats"), group = box.getByRole("group", { name: "Season" })
    await box.evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + scrollY - 300))
    const before = (await group.boundingBox())!.y
    await box.getByRole("button", { name: "Last 10 games" }).click()
    await expect(page.getByRole("region", { name: "Last 10 games" })).toBeAttached()
    await page.waitForLoadState("networkidle")
    expect(Math.abs((await group.boundingBox())!.y - before), `last ten at ${width}`).toBeLessThan(5)
    await box.getByRole("combobox", { name: "Earlier seasons" }).selectOption("2024-25")
    await expect(page.getByRole("region", { name: "2024-25", exact: true })).toBeAttached()
    await page.waitForLoadState("networkidle")
    expect(Math.abs((await group.boundingBox())!.y - before), `a season at ${width}`).toBeLessThan(5)
  }
})
