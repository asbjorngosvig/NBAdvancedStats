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
  test(`${path} fits every screen`, async ({ page }) => {
    await ready(page, path)
    for (const width of [360, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 800 })
      const tooWide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(tooWide, `pixels too wide at ${width}`).toBeLessThanOrEqual(0)
    }
  })

  for (const theme of ["dark", "light"]) {
    test(`${path} is accessible in ${theme} mode`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem("theme", t), theme)
      await page.emulateMedia({ reducedMotion: "reduce" })
      await ready(page, path)
      const { violations } = await new AxeBuilder({ page }).analyze()
      expect(violations.map((v) => `${v.id}: ${v.help} ${v.nodes.slice(0, 3).map((n) => `${n.target} ${n.any[0]?.message ?? ""}`).join(" | ")}`)).toEqual([])
    })
  }
}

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
