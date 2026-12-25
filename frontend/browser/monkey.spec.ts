import { expect, PAGES, test } from "./check"

/** Always the same numbers for the same start, so that a failure can be repeated. */
function dice(seed: number) {
  return (below: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return Math.floor((seed / 2147483648) * below)
  }
}

for (const seed of [1, 2, 3, 4]) {
  test(`survives a monkey, number ${seed}`, async ({ page }) => {
    const roll = dice(seed)
    await page.setViewportSize(seed % 2 ? { width: 1280, height: 800 } : { width: 375, height: 800 })
    await page.goto(PAGES[roll(PAGES.length)])
    const done: string[] = []
    for (let i = 0; i < 60; i++) {
      const what = roll(12)
      if (what === 0) { await page.goBack(); done.push("back") }
      else if (what === 1) { await page.keyboard.press(["Escape", "Tab", "Enter", "ArrowDown", "/"][roll(5)]); done.push("key") }
      else if (what === 2) { await page.goto(PAGES[roll(PAGES.length)]); done.push("goto") }
      else {
        // Clicks through the page itself, also on what is outside the screen. Links to other sites are left alone.
        done.push(await page.evaluate((n) => {
          const all = [...document.querySelectorAll<HTMLElement>("button:not(:disabled), a[href^='/'], input[type=checkbox], [role=option]")]
          const one = all[n % all.length]
          one?.click()
          return one?.getAttribute("aria-label") ?? one?.textContent?.slice(0, 30) ?? "nothing"
        }, roll(100_000)))
      }
      await page.waitForTimeout(roll(3) * 40)
    }
    await page.waitForLoadState("networkidle")
    await expect(page.getByRole("heading", { level: 1 }), done.slice(-8).join(" > ")).toBeVisible()
    await expect(page.getByRole("alert")).toHaveCount(0)
  })
}
