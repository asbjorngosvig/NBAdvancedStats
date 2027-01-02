import AxeBuilder from "@axe-core/playwright"
import { readFileSync } from "node:fs"
import { expect, test } from "./check"

for (const pause of [0, 30, 60, 100, 150, 250]) {
  test(`clicks ${pause} ms apart keep every choice`, async ({ page }) => {
    await page.goto("/players")
    await page.getByRole("rowheader").first().waitFor()
    await page.evaluate(async (ms) => {
      for (const text of ["Totals", "C", "Impact"]) {
        [...document.querySelectorAll("button")].find((b) => b.textContent === text)!.click()
        if (ms) await new Promise((done) => setTimeout(done, ms))
      }
    }, pause)
    await expect(page).toHaveURL(/mode=total&position=C&view=impact$/)
  })
}

test("search leads to a player, and back keeps the filter of the table", async ({ page }) => {
  await page.goto("/players")
  await page.getByLabel("Search player", { exact: true }).fill("capek")
  await expect(page).toHaveURL(/q=capek/)
  await page.getByRole("link", { name: /Čapek/ }).last().click()
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Čapek")
  await page.goBack()
  await expect(page.getByLabel("Search player", { exact: true })).toHaveValue("capek")
  await page.keyboard.press("Control+k")
  await page.keyboard.type("bartolomew") // a letter is missing
  await expect(page.getByRole("option").first()).toContainText("Bartholomew")
  await page.keyboard.press("Enter")
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Bartholomew")
})

test("back goes one tab back at a time, with the filters of that tab", async ({ page }) => {
  await page.goto("/standings")
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Players" }).click()
  const chosen = page.getByRole("tablist", { name: "Category" }).locator("[aria-selected=true]")
  for (const name of ["Shooting", "Defense"]) {
    await page.getByRole("tab", { name }).click()
    await page.getByRole("button", { name: name === "Shooting" ? "Totals" : "Per game" }).click()
  }
  await expect(page).toHaveURL(/\?view=defense$/)
  await page.goBack()
  await expect(chosen).toHaveText("Shooting")
  await expect(page).toHaveURL(/\?view=shooting&mode=total$/)
  await page.goBack()
  await expect(chosen).toHaveText("Overview")
  await page.goBack()
  await expect(page).toHaveURL(/\/standings$/)
})

test("the bar has a box for every game of the day, which can all be reached", async ({ page }) => {
  await page.goto("/standings")
  const bar = page.getByRole("region", { name: "Games by day" }), games = bar.getByRole("listitem")
  await bar.getByRole("button", { name: "Day before" }).click()
  await expect(games).toHaveCount(3)
  await expect(games.first()).toContainText("Final")
  await page.setViewportSize({ width: 360, height: 800 })
  await expect(games.last()).not.toBeInViewport()
  await games.last().getByRole("link").last().focus()
  await expect(games.last()).toBeInViewport()
})

test("the keyboard goes from the calendar back to the day", async ({ page }) => {
  await page.goto("/standings")
  const day = page.getByRole("region", { name: "Games by day" }).getByRole("button", { name: /^Calendar/ })
  await day.press("Enter")
  await expect(page.getByRole("dialog", { name: "Calendar" }).locator(":focus")).toHaveCount(1)
  for (let i = 0; i < 4; i++) await page.keyboard.press("Tab") // past the arrows, to the third day
  await page.keyboard.press("Enter")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(day).toBeFocused()
})

test("late games have the visitor's own day", async ({ page }) => {
  await page.goto("/teams/1")
  // Games start at 0:30 to 2:30 UTC, which is the next day in Copenhagen.
  const { rows } = await (await page.request.get("/api/schedule?team_id=1&status=scheduled&limit=10")).json()
  const next = rows.find((g: { start: string }) => Date.parse(g.start) > Date.now())
  const day = new Date(next.start).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "Europe/Copenhagen" })
  await expect(page.getByRole("region", { name: "Schedule" })).toContainText(day)
})

for (const [timezoneId, moves] of [["America/Los_Angeles", false], ["Europe/Copenhagen", true], ["Pacific/Auckland", true]] as const) {
  test.describe(`in ${timezoneId}`, () => {
    test.use({ timezoneId })

    test("games are listed on the visitor's own day everywhere", async ({ page }) => {
      const { rows } = await (await page.request.get("/api/teams/1/games")).json()
      const { GAME_DATE, START_UTC } = rows[0]
      const inZone = (options: Intl.DateTimeFormatOptions) => new Date(START_UTC).toLocaleDateString("en-US", { ...options, timeZone: timezoneId })
      const own = new Date(START_UTC).toLocaleDateString("en-CA", { timeZone: timezoneId })
      expect(own !== GAME_DATE).toBe(moves) // the made-up games are at 0:30 to 2:30 UTC
      await page.goto("/teams/1")
      await expect(page.getByRole("region", { name: "Game log" }).getByRole("row").nth(1)).toContainText(inZone({ month: "short", day: "numeric" }))
      await page.goto(`/schedule?day=${own}`)
      const day = inZone({ weekday: "long", month: "long", day: "numeric" })
      await expect(page.getByRole("heading", { level: 2 }).first()).toContainText(`${day}`)
      await expect(page.getByRole("region", { name: "Games by day" }).getByRole("list", { name: `Games on ${day}` }).getByRole("listitem")).not.toHaveCount(0)
      // The front page has the best games of one of these days, with only games that the bar has on that day.
      await page.goto("/")
      const best = page.getByRole("region", { name: "Best games" })
      await expect(best.getByRole("listitem")).toHaveCount(5)
      const title = (await best.getByRole("heading").textContent())!.replace("Best games, ", "")
      const latest = await (await page.request.get("/api/best-games")).json(), days = latest.rows.map((g: { start: string }) => new Date(g.start).toLocaleDateString("en-CA", { timeZone: timezoneId })).sort()
      expect(title).toBe(new Date(`${days.at(-1)}T12:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }))
      const addresses = (within: typeof best) => within.locator("a[href^='/games/']").evaluateAll((all) => all.map((a) => a.getAttribute("href")!))
      const shown = await addresses(best)
      expect(shown).toHaveLength(5)
      await page.goto(`/schedule?day=${days.at(-1)}`)
      const bar = page.getByRole("region", { name: "Games by day" }).getByRole("list", { name: `Games on ${title}` })
      await expect(bar.getByRole("listitem")).not.toHaveCount(0)
      const inBar = await addresses(bar)
      expect(shown.filter((a) => !inBar.includes(a))).toEqual([])
    })
  })
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 800 }, hasTouch: true })

  for (const wait of [0, 1500]) test(`the menu and the sorted column are in view when the font takes ${wait} ms`, async ({ page }) => {
    await page.route(/\.woff2?$/, async (route) => {
      await new Promise((done) => setTimeout(done, wait))
      await route.continue()
    })
    await page.goto("/schedule")
    await page.evaluate(() => document.fonts.ready)
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Schedule" })).toBeInViewport({ ratio: 0.95 })
    await page.goto("/players?view=defense&sort=DWS")
    await expect(page.getByRole("button", { name: /^DWS/ })).toBeInViewport({ ratio: 0.95 })
  })
})

test("the site opens in dark mode, and remembers when light is chosen", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" }) // what the computer uses does not matter
  await page.goto("/standings")
  const theme = page.locator("html")
  await expect(theme).toHaveAttribute("data-theme", "dark")
  await page.getByRole("button", { name: "Light theme" }).click()
  await page.reload()
  await expect(theme).toHaveAttribute("data-theme", "light")
})

test("the bar on a team's page scrolls to each section, and marks it", async ({ page }) => {
  await page.goto("/teams/1")
  await page.waitForLoadState("networkidle")
  const bar = page.getByRole("navigation", { name: "On this page" }), marked = bar.locator("[aria-current]")
  await expect(bar.getByRole("button")).toHaveText(["Stats", "Schedule", "Injuries", "Roster", "Game log"])
  await expect(marked).toHaveText("Stats")
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 700 })
    for (const name of ["Game log", "Roster", "Injuries", "Schedule", "Stats"]) {
      await bar.getByRole("button", { name }).click()
      await expect(marked).toHaveText(name)
      const title = page.getByRole("heading", { level: 2, name, exact: true })
      await expect(title).toBeInViewport({ ratio: 0.98 }) // all but parts of a pixel
      await expect.poll(async () => (await title.boundingBox())!.y - (await bar.boundingBox())!.y - (await bar.boundingBox())!.height, `${name} is below the bar`).toBeGreaterThan(0)
    }
  }
})

for (const width of [375, 1280]) for (const ids of ["101,203", "101,203,305,406"]) {
  test(`the names stay at the top of a comparison of ${ids.split(",").length} at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 })
    await page.goto(`/compare/players?ids=${ids}`)
    const table = page.getByRole("table", { name: "Comparison" }), names = table.getByRole("row").first(), last = table.getByRole("row").last()
    await table.waitFor()
    await last.scrollIntoViewIfNeeded()
    await expect.poll(async () => Math.round((await names.boundingBox())!.y)).toBe(0)
    const { x, width: wide } = (await names.boundingBox())!
    // Nothing shines through or lies on top.
    expect(await page.evaluate(([at, y]) => !!document.elementFromPoint(at, y)?.closest("[role=row]")?.matches("[role=table] > :first-child"), [x + wide / 2, 12])).toBe(true)
    expect(await names.evaluate((e) => getComputedStyle(e).backgroundColor)).toMatch(/^rgb\(/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  })
}

for (const [ids, width] of [["101,203,305", 375], ["101,203,305,406", 375], ["101,203", 360]] as const) {
  test(`a comparison of ${ids.split(",").length} has numbers on the first screen of a phone ${width} wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 })
    await page.goto(`/compare/players?ids=${ids}`)
    await expect(page.getByRole("rowheader", { name: "PTS", exact: true })).toBeInViewport({ ratio: 1 })
    await page.setViewportSize({ width, height: 667 }) // a small phone has at least the first ones
    await expect(page.getByRole("rowheader", { name: "GP", exact: true })).toBeInViewport({ ratio: 1 })
    const cards = page.getByRole("button", { name: /^Remove / }), boxes = await Promise.all((await cards.all()).map(async (b) => (await b.boundingBox())!))
    expect(boxes).toHaveLength(ids.split(",").length)
    expect(new Set(boxes.map((b) => Math.round(b.y))).size).toBe(1) // one row
    expect(Math.max(...boxes.map((b) => b.x + b.width))).toBeLessThanOrEqual(width)
    await cards.first().click()
    await expect(cards).toHaveCount(ids.split(",").length - 1)
  })
}

test("the bar on a player's page scrolls to each section, and marks it also when the page ends before", async ({ page }) => {
  const TITLES = { "Game log": "Game log", Seasons: "Season by season", Shots: "Shot zones", Games: "Season highs", Stats: "Stats" }
  await page.goto("/players/101")
  await page.waitForLoadState("networkidle")
  const bar = page.getByRole("navigation", { name: "On this page" }), marked = bar.locator("[aria-current]")
  await expect(bar.getByRole("button")).toHaveText(["Stats", "Games", "Shots", "Seasons", "Game log"])
  for (const [width, height] of [[375, 700], [1280, 700], [1280, 1300]]) { // on the highest screen the last two are in view together
    await page.setViewportSize({ width, height })
    for (const [name, heading] of Object.entries(TITLES)) {
      await bar.getByRole("button", { name }).click()
      await page.waitForTimeout(700) // the page scrolls smoothly
      await expect(marked, `${name} at ${width} x ${height}`).toHaveText(name)
      const title = page.getByRole("heading", { level: 2, name: heading, exact: true })
      await expect(title).toBeInViewport({ ratio: 1 })
      expect((await title.boundingBox())!.y - (await bar.boundingBox())!.y - (await bar.boundingBox())!.height, `${name} is below the bar`).toBeGreaterThan(0)
    }
  }
})

test("a season at a glance is one stop for the keyboard, and each game opens with a click", async ({ page }) => {
  for (const [path, name] of [["/teams/1", "Every game"], ["/players/101", "Game Score"]]) for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(path)
    const card = page.getByRole("region", { name, exact: true }), range = card.getByRole("slider"), marks = card.locator("[aria-hidden] a")
    await range.focus()
    const last = await range.getAttribute("aria-valuetext")
    await page.keyboard.press("ArrowLeft")
    expect(await range.getAttribute("aria-valuetext")).not.toBe(last)
    await expect(card.getByRole("link")).toBeVisible() // the chosen game in words
    expect(await card.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
    const address = (await marks.nth(-2 + await marks.count()).getAttribute("href"))!
    await page.keyboard.press("Enter")
    await expect(page).toHaveURL(new RegExp(`${address}$`))
    await page.goBack()
    await marks.first().click()
    await expect(page).toHaveURL(/\/games\//)
  }
})

test("a chosen season survives a reload, follows links, and is undone by back", async ({ page }) => {
  await page.goto("/players")
  const choice = page.getByRole("combobox", { name: "Season" }), rows = page.getByRole("rowheader")
  await rows.first().waitFor()
  await choice.focus()
  await page.keyboard.press("ArrowDown") // the keyboard is enough
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/season=last-10/)
  await expect(choice).toHaveValue("last-10")
  await expect(choice).toBeFocused()
  await choice.selectOption("2023-24")
  await expect(page).toHaveURL(/season=2023-24/)
  await page.reload()
  await expect(choice).toHaveValue("2023-24")
  await page.getByRole("link", { name: "Olaf Retiredsen" }).last().click()
  await expect(page).toHaveURL(/\/players\/197\?season=2023-24$/)
  await expect(page.getByRole("region", { name: "2023-24", exact: true })).toBeVisible()
  await page.locator("#stats").getByRole("button", { name: "This season" }).click() // on the page of a player the choice is in the open
  await expect(page.getByText("No 2026-27 stats for Olaf Retiredsen.")).toBeVisible()
  await page.goBack()
  await expect(page.getByRole("region", { name: "2023-24", exact: true })).toBeVisible()
  await page.goBack()
  await expect(rows.first()).toBeVisible()
  await expect(choice).toHaveValue("2023-24")
})

test("the last ten games have their own numbers", async ({ page }) => {
  await page.goto("/teams/1?season=last-10")
  const log = page.getByRole("region", { name: "Game log" }).getByRole("row")
  await expect(log).toHaveCount(11) // with the names of the columns
  const { stats } = await (await page.request.get("/api/teams/1?last_10=true")).json()
  await expect(page.getByRole("heading", { level: 1 }).locator("../..")).toContainText(`${stats.W.value}-${stats.L.value}`)
  expect(stats.W.value + stats.L.value).toBe(10)
})

test("the filters of the players open and fit on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto("/players")
  await page.getByRole("rowheader").first().waitFor()
  await expect(page.getByRole("group", { name: "Conference" })).toBeHidden()
  await expect(page.getByLabel("Season")).toBeHidden()
  expect((await page.getByRole("rowheader").first().boundingBox())!.y).toBeLessThan(560) // the numbers are not far down
  await page.getByRole("button", { name: "Filters", exact: true }).click()
  await page.getByRole("group", { name: "Conference" }).getByRole("button", { name: "East" }).click()
  await page.getByLabel("Youngest").selectOption("30")
  await expect(page).toHaveURL(/conference=East&youngest=30$/)
  await expect(page.getByRole("button", { name: "Filters (2)" })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  await expect(page.getByRole("rowheader").first()).toBeVisible()
  await page.getByRole("button", { name: "Clear filters" }).click()
  await expect(page).toHaveURL(/\/players$/)
})

for (const [name, address, width] of [["scatter plot", "/diagrams?of=teams", 1280], ["bars", "/diagrams?type=bars", 360], ["radar", "/diagrams?type=radar", 1280], ["trend", "/diagrams?type=line&of=teams", 360], ["careers", "/diagrams?type=career&ids=101,203", 360], ["two players", "/diagrams?type=duel&ids=101,203", 360]] as const) {
  test(`a diagram is downloaded as a large image with everything in it: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(address)
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download image" }).click()]) // the first try has to be complete
    expect(download.suggestedFilename()).toMatch(/^thestatsmerchant-[a-z0-9-]+\.png$/)
    const image = readFileSync(await download.path())
    expect(image.subarray(1, 4).toString()).toBe("PNG")
    const seen = await page.evaluate(async (data) => {
      const picture = new Image()
      picture.src = `data:image/png;base64,${data}`
      await picture.decode()
      const canvas = document.createElement("canvas"), pen = canvas.getContext("2d")!
      Object.assign(canvas, { width: picture.width, height: picture.height })
      pen.drawImage(picture, 0, 0)
      /** How much of a part is not the background, in percent. */
      const ink = (x: number, y: number, w: number, h: number) => {
        const { data: d } = pen.getImageData(x, y, w, h)
        let n = 0
        for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 600) n++
        return (100 * n) / (w * h)
      }
      return { width: picture.width, height: picture.height, title: ink(56, 56, 300, 50), diagram: ink(56, 180, 1488, picture.height - 280), site: ink(56, picture.height - 56, 240, 36) }
    }, image.toString("base64"))
    expect(seen.width).toBeGreaterThanOrEqual(1200)
    expect(seen.height).toBeGreaterThan(600)
    expect(seen.title).toBeGreaterThan(5)
    expect(seen.diagram).toBeGreaterThan(0.5)
    expect(seen.site).toBeGreaterThan(5)
  })
}

test("the names and numbers of two players don't cover each other or leave the graphic, with the real font", async ({ page }) => {
  for (const width of [360, 375, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    for (const [ids, group] of [["101,103", "overall"], ["106,301", "scoring"], ["101,203", "defense"], ["403,205", "impact"]]) { // the longest names
      await page.goto(`/diagrams?type=duel&ids=${ids}&group=${group}`)
      const drawing = page.getByRole("img", { name: /numbers are in the table/ })
      await expect(drawing).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      const bad = await drawing.evaluate((svg) => {
        const place = svg.getBoundingClientRect()
        const boxes = [...svg.querySelectorAll("text, image")].map((e) => ({ name: e.textContent || "logo", ...(({ left, right, top, bottom }) => ({ left, right, top: top + 3, bottom: bottom - 3 }))(e.getBoundingClientRect()) }))
        return [...boxes.filter((b) => b.left < place.left - 1 || b.right > place.right + 1 || b.bottom > place.bottom).map((b) => `${b.name} is outside`),
          ...boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom).map((b) => `${a.name} and ${b.name}`))]
      })
      expect(bad, `${ids} at ${width}`).toEqual([])
    }
  }
})

test("a graphic of two players is made from the comparison, and changed with the keyboard on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto("/compare/players?ids=101,203")
  await page.getByRole("link", { name: "Make a graphic" }).click()
  await expect(page).toHaveURL(/\/diagrams\?type=duel&ids=101,203$/)
  await expect(page.getByRole("tab", { name: "Head to head" })).toBeInViewport({ ratio: 0.98 })
  const drawing = page.getByRole("img", { name: /numbers are in the table/ })
  await expect(drawing).toContainText("Ahead in")
  expect((await drawing.boundingBox())!.y).toBeLessThan(812 * 0.85)
  await page.getByRole("combobox", { name: /^Second player/ }).focus()
  await page.keyboard.type("theo")
  await expect(page.getByRole("listbox").getByRole("option").first()).toContainText("Theo")
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/ids=101%2C\d+$/)
  await expect(drawing).toContainText("Theo")
  await page.getByRole("combobox", { name: "Stats" }).selectOption("Defense")
  await page.reload()
  await expect(drawing).toContainText("Theo")
  await expect(drawing).toContainText("Personal fouls")
  await page.getByRole("tab", { name: "Careers" }).focus()
  await page.keyboard.press("Enter")
  await expect(page.getByRole("tab", { name: "Careers" })).toBeInViewport({ ratio: 0.98 })
})

test("names in a scatter plot don't cover each other, with the real font", async ({ page }) => {
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    for (const address of ["/diagrams?of=teams", "/diagrams?ids=101,203,305,406,102,204"]) {
      await page.goto(address)
      const drawing = page.getByRole("img", { name: /numbers are in the table/ })
      await expect(drawing).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      const covered = await drawing.locator("text[paint-order=stroke]").evaluateAll((all) => {
        const boxes = all.map((e) => ({ name: e.textContent, ...(({ left, right, top, bottom }) => ({ left, right, top: top + 3, bottom: bottom - 3 }))(e.getBoundingClientRect()) })) // letters are less tall than their box
        return boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom).map((b) => `${a.name} and ${b.name}`))
      })
      expect(covered, `${address} at ${width}`).toEqual([])
    }
  }
})

test("a phone shows the diagram on the first screen, where a tap opens someone with a link", async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })).newPage()
  await page.goto("/diagrams?type=bars")
  const drawing = page.getByRole("img", { name: /numbers are in the table/ })
  await expect(drawing).toBeVisible()
  const { y, x } = (await drawing.boundingBox())!
  expect(y).toBeLessThan(812 * 0.85)
  await page.touchscreen.tap(x + 20, y + 20) // on the name of the first one
  const link = page.getByRole("group", { name: /^Diagram\./ }).getByRole("link"), name = await link.textContent()
  await link.tap()
  await expect(page).toHaveURL(/\/players\/\d+$/)
  await expect(page.getByRole("heading", { level: 1 })).toContainText(name!)
  await page.context().close()
})

test("a diagram can be made with the keyboard, and its address shows the same", async ({ page }) => {
  await page.goto("/diagrams?type=bars")
  await page.getByRole("combobox", { name: "Add a player" }).focus()
  await page.keyboard.type("bartholomew")
  await expect(page.getByRole("listbox").getByRole("option").first()).toContainText("Bartholomew")
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/ids=\d+$/)
  await expect(page.getByRole("img", { name: /10 highest/ })).toContainText("Bartholomew") // beside the best ones
  await page.getByRole("combobox", { name: "How many" }).selectOption("Only my players")
  await expect(page.getByRole("img", { name: /10 highest/ })).toHaveCount(0)
  await page.getByRole("group", { name: /^Diagram\./ }).focus()
  await page.keyboard.press("ArrowDown")
  const said = page.getByRole("group", { name: /^Diagram\./ }).getByRole("status")
  await expect(said).toContainText("Bartholomew")
  await page.reload()
  await expect(page.getByRole("img", { name: /numbers are in the table/ })).toContainText("Bartholomew")
})

test("Pick a player can be played with the keyboard on a phone, keeps the count, and shows what others picked", async ({ page }) => {
  // The list depends on the date, and a very long name moves the table. So the pair with the shortest names is first.
  await page.route("**/api/pairs", async (route) => {
    const response = await route.fetch(), body = await response.json()
    const long = (pair: number[]) => Math.max(...pair.map((id) => body.players.find((p: { id: number }) => p.id === id).name.length))
    await route.fulfill({ response, json: { ...body, pairs: body.pairs.toSorted((a: number[], b: number[]) => long(a) - long(b)) } })
  })
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto("/blind-test") // its old address
  await expect(page).toHaveURL("/pick-a-player")
  await expect(page.getByRole("link", { name: "Pick a player" })).toBeInViewport({ ratio: 0.98 }) // all but parts of a pixel
  const first = page.getByRole("button", { name: "Player A" }), main = page.locator("main"), table = main.getByRole("table")
  await first.waitFor()
  await expect(main.getByRole("link")).toHaveCount(0)
  expect(await main.innerText()).not.toMatch(/\d%|answer/)
  const top = (await table.boundingBox())!.y
  await first.press("Enter")
  await expect(main.getByRole("heading", { name: /^Our rating (agrees|prefers)/ })).toBeFocused()
  await expect(main.locator('a[href^="/players/"]')).toHaveCount(2)
  await expect(main.getByRole("status")).toContainText(/first to answer|\d answers?\./) // from the real API, which other tests ask too
  expect(Math.abs((await table.boundingBox())!.y - top)).toBeLessThanOrEqual(8) // only a long name moves it a little
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  expect(await main.getByRole("region").evaluateAll((all) => all.filter((e) => e.scrollHeight > e.clientHeight).length)).toBe(0)
  await page.keyboard.press("Tab")
  await page.keyboard.press("Enter")
  await expect(first).toBeVisible()
  await page.reload()
  await expect(main.getByText(/^[01] of 1$/)).toBeVisible()
  await expect(first).toBeVisible() // the pairs are loaded again, before the test ends
})

test("what others picked in Pick a player fits and is readable in both themes", async ({ page }) => {
  let total = 0
  await page.route("**/api/pairs/answers", async (route) => {
    const [a, b] = route.request().postDataJSON().pair
    await route.fulfill({ json: { counted: true, answers: { [a]: total ? total - 1 : 0, [b]: 1 } } })
  })
  for (const theme of ["dark", "light"]) for (const [width, all, text] of [[360, 0, "You are the first"], [360, 12345, "12,345 answers"], [1280, 3, "3 answers"]] as const) {
    total = all
    await page.setViewportSize({ width, height: 800 })
    await page.goto("/pick-a-player")
    await page.evaluate((t) => { localStorage.clear(); localStorage.setItem("theme", t) }, theme)
    await page.reload()
    await page.getByRole("button", { name: "Player A" }).click()
    const status = page.locator("main").getByRole("status")
    await expect(status).toContainText(text)
    expect(await status.evaluate((e) => [e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight])).toEqual([0, 0])
    const { violations } = await new AxeBuilder({ page }).disableRules(["label-content-name-mismatch"]).include("main").analyze()
    expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target}`)), `${theme} ${width}`).toEqual([])
  }
})

test("the bottom of the page leads to the privacy page, and has a button to X that is easy to press", async ({ page, baseURL }) => {
  const others: string[] = []
  page.on("request", (r) => { if (!r.url().startsWith(baseURL!) && !r.url().startsWith("data:")) others.push(r.url()) })
  await page.setViewportSize({ width: 375, height: 800 })
  await page.goto("/players/101")
  await page.waitForLoadState("networkidle")
  const footer = page.getByRole("contentinfo"), box = (await footer.getByRole("link", { name: "TheStatsMerchant on X" }).boundingBox())!
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(40)
  await footer.getByRole("link", { name: "Privacy" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible()
  await page.goto("/pick-a-player")
  await page.getByRole("button", { name: "Player A" }).click()
  await page.waitForLoadState("networkidle")
  // What the privacy page says: no cookies, nothing from other sites, and only these things in the browser.
  expect([others, await page.context().cookies(), await page.evaluate(() => Object.keys(localStorage))]).toEqual([[], [], ["pick-a-player"]])
})

test("the whole menu fits from a tablet up", async ({ page }) => {
  await page.goto("/glossary")
  for (const width of [768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    const cut = await page.getByRole("navigation", { name: "Main" }).evaluate((e) => e.scrollWidth - e.clientWidth)
    expect(cut, String(width)).toBeLessThanOrEqual(0)
  }
})

test("my team is chosen on the front page, follows in another tab, and is removed with the star", async ({ page, context }) => {
  await page.goto("/")
  const other = await context.newPage(), card = page.getByRole("region", { name: "My team" })
  await other.goto("/")
  await page.getByRole("button", { name: "Choose my team" }).press("Enter")
  const teams = page.getByRole("dialog", { name: "Choose my team" }).getByRole("button")
  await expect(teams.first()).toBeFocused()
  const name = (await teams.nth(1).getAttribute("aria-label"))!
  await page.keyboard.press("Tab")
  await page.keyboard.press("Enter")
  await expect(card).toBeFocused()
  await expect(card).toContainText(name)
  await expect(other.getByRole("region", { name: "My team" })).toContainText(name)
  await expect(other.getByRole("button", { name: "Choose my team" })).toHaveCount(0)
  await page.reload()
  await card.getByRole("link", { name }).click()
  const star = page.getByRole("button", { name: `Make ${name} my team` })
  await expect(star).toHaveAttribute("aria-pressed", "true")
  await star.press("Space")
  await expect(star).toHaveAttribute("aria-pressed", "false")
  await expect(other.getByRole("region", { name: "My team" })).toHaveCount(0)
  await other.getByRole("button", { name: "Never ask for my team" }).click()
  await other.reload()
  await expect(other.getByRole("combobox")).toBeVisible()
  await expect(other.getByRole("button", { name: "Choose my team" })).toHaveCount(0)
})

test("the front page does not move while the card of my team loads", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("my-team", "1"))
  let answer = () => {}, wait = Promise.resolve()
  await page.route(/\/api\/(standings|schedule)/, async (route) => { await wait; await route.continue() })
  for (const width of [375, 1280]) {
    wait = new Promise((done) => { answer = done })
    await page.setViewportSize({ width, height: 800 })
    await page.goto("/")
    const card = page.getByRole("region", { name: "My team" }), next = page.getByRole("region", { name: "Best games" })
    await expect(next.getByRole("listitem").first()).toBeVisible()
    const before = [await card.boundingBox(), await next.boundingBox()]
    await expect(card.getByRole("link")).toHaveCount(0)
    answer()
    await expect(card.getByRole("link")).toHaveCount(2)
    expect([await card.boundingBox(), await next.boundingBox()]).toEqual(before)
  }
})

test("the name of the site and its logo fit on narrow phones", async ({ page }) => {
  await page.goto("/")
  const heading = page.getByRole("heading", { level: 1, name: "TheStatsMerchant" })
  for (const width of [320, 360, 375, 1280]) {
    await page.setViewportSize({ width, height: 700 })
    expect((await heading.locator("svg").boundingBox())!.width, String(width)).toBe(width < 640 ? 40 : 52)
    expect(await heading.evaluate((h) => h.scrollWidth - h.clientWidth), String(width)).toBe(0)
  }
})

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true })

  for (const theme of ["dark", "light"]) test(`pressing a stat explains it, on the screen and readable in ${theme} mode`, async ({ page }) => {
    const box = page.getByRole("dialog")
    await page.addInitScript((t) => localStorage.setItem("theme", t), theme)
    for (const [path, ...names] of [["/players/101", "TS%, True shooting percentage", "PER, Player Efficiency Rating"], ["/teams/1", "OPP PTS, Opponents' points per game"],
      ["/compare/players?ids=101,203,305,406", "TOV, Turnovers per game"], ["/games/g000", "Rebounds"]]) {
      await page.goto(path, { waitUntil: "networkidle" }) // parts that come later push the others down
      for (const name of names) {
        const button = page.getByRole("button", { name }).last()
        await button.tap()
        if (!path.startsWith("/games")) await expect(box).toContainText(/average/i)
        await expect(box).toBeInViewport({ ratio: 1 })
        const own = (await box.boundingBox())!, cell = await button.evaluate((b) => { const { top, bottom } = (b as HTMLElement).offsetParent!.getBoundingClientRect(); return { top, bottom } })
        expect(own.y >= cell.bottom || own.y + own.height <= cell.top, `${name} covers its own number`).toBe(true)
        expect(await box.evaluate((b) => b.scrollWidth - b.clientWidth)).toBe(0)
      }
      const { violations } = await new AxeBuilder({ page }).include("[role=dialog]").analyze()
      expect(violations.map((v) => `${path} ${v.id}: ${v.nodes[0].any[0]?.message}`)).toEqual([])
      await page.touchscreen.tap(3, 300)
      await expect(box).toHaveCount(0)
    }
  })

  test("in a table a press sorts, and holding explains", async ({ page }) => {
    await page.goto("/players", { waitUntil: "networkidle" })
    const name = page.getByRole("button", { name: "AST", exact: true }), box = page.getByRole("dialog", { name: "Assists per game" })
    await name.evaluate((e) => e.scrollIntoView({ inline: "center", block: "center" }))
    const { x, y, width } = (await name.boundingBox())!, touch = await page.context().newCDPSession(page)
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x + width - 8, y: y + 12 }] })
    await expect(box).toBeInViewport({ ratio: 1 })
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await page.waitForTimeout(400) // it stays, and nothing is sorted
    await expect(box).toBeVisible()
    expect(page.url()).not.toContain("sort=")
    await page.keyboard.press("Escape")
    await name.tap()
    await expect(page).toHaveURL(/sort=AST/)
    await expect(box).toHaveCount(0)
    await page.locator('td[data-stat="AST"]').first().tap()
    await expect(box).toContainText(/1st of \d+/)
    await page.mouse.wheel(0, 600)
    await expect(box).toHaveCount(0)
  })
})

test("the numbers of a profile can be selected, and pressing them explains the stat", async ({ page }) => {
  await page.goto("/teams/1", { waitUntil: "networkidle" })
  const box = page.getByRole("dialog"), selected = () => page.evaluate(() => getSelection()!.toString().trim())
  const headline = page.locator("dl div", { has: page.getByRole("button", { name: "OPP PTS, Opponents' points per game" }) }).locator("dd").first()
  const row = page.locator("li:has(> [data-cover]) > span:nth-of-type(2)").first()
  for (const number of [headline, row]) {
    await number.scrollIntoViewIfNeeded()
    const { x, y, width, height } = (await number.boundingBox())!, text = (await number.innerText()).trim()
    await page.mouse.move(x + width - 1, y + height / 2)
    await page.mouse.down()
    await page.mouse.move(x - 2, y + height / 2, { steps: 5 })
    await page.mouse.up()
    expect(await selected()).toContain(text.slice(1, -1))
    await expect(box).toHaveCount(0)
    await number.click()
    await expect(box).toBeVisible()
    await number.click()
    await expect(box).toHaveCount(0)
  }
})
