import { expect, test } from "./check"

test("the directory leads from the players to a letter, a name and a profile", async ({ page }) => {
  // Enough players to scroll, whatever the made-up league has.
  const players = [..."ABCDEFGHIJ"].flatMap((letter, i) => Array.from({ length: 30 }, (_, n) => (
    { id: 101, name: `Player ${letter}${n}`, letter, first: "2019-20", last: "2026-27" })).map((p, n) => ({ ...p, id: i || n ? 10_000 + i * 100 + n : 101 })))
  await page.route("**/api/player-directory", (route) => route.fulfill({ json: { players } }))
  await page.goto("/players")
  await page.getByRole("link", { name: "All current and former players" }).click()
  await expect(page).toHaveURL(/\/players\/directory$/)
  await expect(page.getByRole("heading", { level: 1, name: "NBA player directory" })).toBeVisible()
  await expect(page).toHaveTitle("NBA Player Directory · TheStatsMerchant")

  const rows = page.locator('[id^="letter-"] li')
  await expect(rows).toHaveCount(300)
  for (const [width, columns] of [[360, 1], [768, 2], [1280, 3]]) {
    await page.setViewportSize({ width, height: 800 })
    const boxes = await page.locator("#letter-A li").evaluateAll((all) => all.map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), b.height] }))
    expect(new Set(boxes.map(([left]) => left)).size, `columns at ${width}`).toBe(columns)
    for (const [, height] of boxes) expect(Math.abs(height - 36)).toBeLessThan(1)
  }

  const letters = page.getByRole("navigation", { name: "Players by last name" })
  await letters.getByRole("link", { name: "E", exact: true }).click()
  await expect(page).toHaveURL(/#letter-E$/)
  await expect.poll(() => page.locator("#letter-E").evaluate((e) => Math.abs(e.getBoundingClientRect().top))).toBeLessThan(2)
  await page.reload()
  await expect.poll(() => page.locator("#letter-E").evaluate((e) => Math.abs(e.getBoundingClientRect().top))).toBeLessThan(2)

  await page.getByRole("searchbox", { name: "Find a player in the directory" }).fill("PLÁYER a0")
  await expect(rows).toHaveCount(1)
  await expect(page).toHaveURL(/\/players\/directory#letter-E$/)
  await rows.getByRole("link").click()
  await expect(page).toHaveURL(/\/players\/101$/)
  // The address changes before the profile is there.
  await expect(page.getByRole("heading", { level: 1, name: "NBA player directory" })).toHaveCount(0)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole("heading", { level: 1, name: "NBA player directory" })).toBeVisible()
  await expect(rows).toHaveCount(300)
})
