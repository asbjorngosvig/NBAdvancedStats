import { readFile } from "node:fs/promises"
import { expect, test } from "./check"

/** The size of a PNG, and how many colours a part of it has. */
const look = async (page: import("@playwright/test").Page, png: Buffer, [x, y, w, h]: number[]) => page.evaluate(async ([data, x, y, w, h]) => {
  const image = new Image()
  image.src = `data:image/png;base64,${data}`
  await image.decode()
  const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }), c = canvas.getContext("2d")!
  c.drawImage(image, 0, 0)
  return new Set(new Uint32Array(c.getImageData(x, y, w, h).data.buffer)).size
}, [png.toString("base64"), x, y, w, h] as const)
const PHOTO = [100, 100, 400, 400], NAME = [60, 780, 700, 180], CREDIT = [60, 1265, 600, 60]

for (const [what, id] of [["a photo", 2544], ["no photo", 101]] as const) {
  test(`the image of a card with ${what} has the right size and is not empty`, async ({ page }) => {
    // The players of the made-up league have no photos, so one of them borrows the number of a real player.
    if (id !== 101) await page.route(new RegExp(`/api/players/${id}`), async (route) => {
      const response = await route.fetch({ url: route.request().url().replace(`/players/${id}`, "/players/101") }), body = await response.json()
      await route.fulfill({ response, json: "stats" in body ? { ...body, id } : body })
    })
    await page.goto(`/players/${id}/card`)
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download image" }).click()])
    expect(download.suggestedFilename()).toMatch(/^[a-z0-9-]+-2026-27\.png$/)
    const png = await readFile(await download.path())
    expect(png.toString("latin1", 1, 4)).toBe("PNG")
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1350])
    expect(await look(page, png, NAME)).toBeGreaterThan(20)
    const [photo, credit] = [await look(page, png, PHOTO), await look(page, png, CREDIT)]
    if (id === 101) expect(photo).toBeLessThan(1000) // one colour and the edges of the number
    else expect(photo).toBeGreaterThan(5000)
    if (id === 101) expect(credit).toBeLessThan(10); else expect(credit).toBeGreaterThan(20)
    expect(await page.evaluate(() => document.fonts.check('800 100px "Figtree Variable"', "BERG"))).toBe(true)
  })
}

test("a game in the log and in the box score leads to its card", async ({ page }) => {
  await page.goto("/players/101")
  await page.getByRole("region", { name: "Game log" }).getByRole("link", { name: /^Make a card/ }).first().click()
  await expect(page).toHaveURL(/\/players\/101\/card\?game=/)
  await expect(page.getByRole("img", { name: /(Won|Lost)/ })).toBeVisible()
  const game = new URL(page.url()).searchParams.get("game")
  await page.goto(`/games/${game}`)
  await page.getByRole("link", { name: /^Make a card for/ }).first().click()
  await expect(page).toHaveURL(new RegExp(`/card\\?game=${game}$`))
  await expect(page.getByRole("link", { name: "Download image" })).toBeVisible()
})
