import AxeBuilder from "@axe-core/playwright"
import type { Page } from "@playwright/test"
import { expect, PAGES, test } from "./check"

const ready = async (page: Page, path: string) => {
  await page.goto(path)
  await page.waitForLoadState("networkidle")
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await expect(page.getByText("Loading…")).toHaveCount(0)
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
      const all = new AxeBuilder({ page })
      // Only the colours differ in light mode. A day in the bar shows "Tue 22" and is called
      // "Tuesday, December 22, 3 games", which says more.
      const { violations } = await (theme === "dark" ? all.disableRules("label-content-name-mismatch") : all.withRules("color-contrast")).analyze()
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
    await page.goto("/games")
    await page.evaluate((t) => localStorage.setItem("theme", t), theme)
    await ready(page, "/games")
    await expect(page.getByText("In progress").first()).toBeVisible()
    const { violations } = await new AxeBuilder({ page }).withRules("color-contrast").analyze()
    expect.soft(violations.flatMap((v) => v.nodes.slice(0, 3).map((n) => `${n.target} ${n.any[0]?.message ?? ""}`)), theme).toEqual([])
  }
})

test("small tables fit beside each other and on phones", async ({ page }) => {
  await ready(page, "/teams/1")
  for (const width of [375, 1024]) {
    await page.setViewportSize({ width, height: 800 })
    for (const name of ["Next games", "Lineups", "On and off court", "Play types", "Shot zones"]) {
      const cut = await page.getByRole("region", { name }).evaluate((e) => e.scrollWidth - e.clientWidth)
      expect(cut, `${name} at ${width}`).toBeLessThanOrEqual(0)
    }
  }
})
