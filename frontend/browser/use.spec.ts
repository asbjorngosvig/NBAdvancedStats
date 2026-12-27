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
  await page.getByLabel("Filter by name").fill("capek")
  await expect(page).toHaveURL(/q=capek/)
  await page.getByRole("link", { name: /Čapek/ }).last().click()
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Čapek")
  await page.goBack()
  await expect(page.getByLabel("Filter by name")).toHaveValue("capek")
  await page.keyboard.press("Control+k")
  await page.keyboard.type("bartolomew") // a letter is missing
  await expect(page.getByRole("option").first()).toContainText("Bartholomew")
  await page.keyboard.press("Enter")
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Bartholomew")
})

test("the bar shows games with the keyboard, and gives the focus back", async ({ page }) => {
  await page.goto("/standings")
  const day = page.getByRole("region", { name: "Games by day" }).getByRole("button", { name: /, 3 games/ }).nth(2) // near the middle, so the days stay where they are
  await day.focus()
  await page.keyboard.press("Enter")
  await expect(page.getByRole("group", { name: "Scores" }).getByRole("link", { name: /Final|:|\d-\d|\d\d/ })).toHaveCount(3)
  await page.keyboard.press("Tab")
  await page.keyboard.press("Escape")
  await expect(day).toBeFocused()
})

test("the days in the bar only move when the chosen one is not in view", async ({ page }) => {
  await page.goto("/standings")
  const days = page.getByRole("region", { name: "Games by day" }).locator("[data-day]")
  const first = () => days.first().getAttribute("data-day")
  const before = await first()
  await days.nth(2).click()
  await expect(days.nth(2)).toHaveAttribute("aria-expanded", "true")
  expect(await first()).toBe(before)
  await page.goto("/games?day=2027-01-20")
  await expect(days.nth(3)).toHaveAttribute("data-day", "2027-01-20")
})

test("the keyboard goes from the calendar to the chosen day", async ({ page }) => {
  await page.goto("/standings")
  const bar = page.getByRole("region", { name: "Games by day" })
  await bar.getByRole("button", { name: /^Calendar/ }).press("Enter")
  await expect(page.getByRole("dialog", { name: "Calendar" }).locator(":focus")).toHaveCount(1)
  for (let i = 0; i < 4; i++) await page.keyboard.press("Tab") // past the arrows, to the third day
  await page.keyboard.press("Enter")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(bar.locator("[data-day]:focus")).toHaveCount(1)
})

test("late games have the visitor's own day", async ({ page }) => {
  await page.goto("/teams/1")
  // Games start at 0:30 to 2:30 UTC, which is the next day in Copenhagen.
  const { rows } = await (await page.request.get("/api/schedule?team_id=1&status=scheduled&limit=10")).json()
  const next = rows.find((g: { start: string }) => Date.parse(g.start) > Date.now())
  const day = new Date(next.start).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "Europe/Copenhagen" })
  await expect(page.getByRole("region", { name: "Next games" })).toContainText(day)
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
      await page.goto(`/games?day=${own}`)
      const day = inZone({ weekday: "long", month: "long", day: "numeric" })
      await expect(page.getByRole("heading", { level: 2 }).first()).toContainText(`${day}`)
      await expect(page.getByRole("region", { name: "Games by day" }).getByRole("button", { name: new RegExp(`^${day}, [1-9]`) })).toHaveAttribute("aria-pressed", "true")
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
    await page.goto("/games")
    await page.evaluate(() => document.fonts.ready)
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Games" })).toBeInViewport({ ratio: 0.95 })
    await page.goto("/players?view=defense&sort=DWS")
    await expect(page.getByRole("button", { name: /^DWS/ })).toBeInViewport({ ratio: 0.95 })
  })
})
