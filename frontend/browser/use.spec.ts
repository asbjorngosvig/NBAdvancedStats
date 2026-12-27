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

test("the site opens in light mode, and remembers when dark is chosen", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" }) // what the computer uses does not matter
  await page.goto("/standings")
  const theme = page.locator("html")
  await expect(theme).toHaveAttribute("data-theme", "light")
  await page.getByRole("button", { name: "Dark theme" }).click()
  await page.reload()
  await expect(theme).toHaveAttribute("data-theme", "dark")
})

test("the bar on a team's page scrolls to each section, and marks it", async ({ page }) => {
  await page.goto("/teams/1")
  await page.waitForLoadState("networkidle")
  const bar = page.getByRole("navigation", { name: "On this page" }), marked = bar.locator("[aria-current]")
  await expect(bar.getByRole("button")).toHaveText(["Stats", "Schedule", "Injuries", "Depth", "Roster", "Game log"])
  await expect(marked).toHaveText("Stats")
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 700 })
    for (const name of ["Game log", "Roster", "Depth", "Injuries", "Schedule", "Stats"]) {
      await bar.getByRole("button", { name }).click()
      await expect(marked).toHaveText(name)
      const title = page.getByRole("heading", { level: 2, name, exact: true })
      await expect(title).toBeInViewport({ ratio: 1 })
      await expect.poll(async () => (await title.boundingBox())!.y - (await bar.boundingBox())!.y - (await bar.boundingBox())!.height, `${name} is below the bar`).toBeGreaterThan(0)
    }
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
  await choice.selectOption({ label: "This season" })
  await expect(page.getByText("Olaf Retiredsen has not played this season.")).toBeVisible()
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
  await expect(page.getByRole("heading", { level: 1 }).locator("..")).toContainText(`${stats.W.value}-${stats.L.value}`)
  expect(stats.W.value + stats.L.value).toBe(10)
})

test("the filters of the players open and fit on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto("/players")
  await page.getByRole("rowheader").first().waitFor()
  await expect(page.getByRole("group", { name: "Conference" })).toBeHidden()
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
