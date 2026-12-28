import { expect, test } from "./check"

test("a stat, a season and a player keep matching addresses and structured data", async ({ page }) => {
  const path = "/leaders/players/true-shooting-percentage"
  const past = `${path}/2024-25`
  const origin = "https://thestatsmerchant.com"
  const schema = page.locator('script[data-schema="leaders"]')
  await page.goto("/leaders/players")
  await page.getByRole("navigation", { name: "Leaders by stat" }).locator(`a[href="${path}"]`).click()
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", origin + path)
  await page.getByRole("navigation", { name: "Seasons" }).getByText("2024-25").click()
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", origin + past)
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", origin + past)
  await expect(schema).toHaveCount(1)
  const graph = JSON.parse((await schema.textContent())!)["@graph"]
  expect(graph.map((part: { "@type": string }) => part["@type"])).toEqual(["BreadcrumbList", "ItemList"])
  expect(graph[1].url).toBe(origin + past)
  const first = page.locator("tbody th a").first()
  const target = await first.getAttribute("href")
  expect(target).toMatch(/^\/players\/\d+\?season=2024-25$/)
  expect(graph[1].itemListElement[0].url).toBe(origin + target)
  await first.click()
  await expect(page).toHaveURL(target!)
  await expect(schema).toHaveCount(0)
  await page.goBack()
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", origin + past)
})
