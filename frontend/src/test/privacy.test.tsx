import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"
import { address, open } from "./site"

it("opens from the bottom of every page, beside the contact", async () => {
  open("/ratings")
  await userEvent.click(within(await screen.findByRole("contentinfo")).getByRole("link", { name: "Privacy" }))
  expect(address).toBe("/privacy")
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Privacy")
  expect(document.title).toBe("Privacy · TheStatsMerchant")
})

it("has a button to the account on X, without anything from X on the page", async () => {
  open("/ratings")
  const button = within(await screen.findByRole("contentinfo")).getByRole("link", { name: "TheStatsMerchant on X" })
  expect(button.getAttribute("href")).toBe("https://x.com/ThStatsMerchant")
  expect(button.getAttribute("rel")).toBe("noopener")
  expect(button.querySelector("svg")).toBeTruthy()
  expect(document.querySelectorAll('script, iframe, img[src^="http"]')).toHaveLength(0)
})

/** All code of the website, without tests. */
const code = readdirSync("src", { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /\.(tsx?|css)$/.test(f.name) && !f.parentPath.includes("test"))
  .map((f) => [f.name, readFileSync(join(f.parentPath, f.name), "utf8")]).concat([["index.html", readFileSync("index.html", "utf8")]])

it("is still true: whoever saves more or asks other sites must change the page, and then this test", () => {
  const using = (what: RegExp) => code.filter(([, text]) => what.test(text)).map(([name]) => name).sort()
  expect(using(/localStorage/)).toEqual(["Header.tsx", "index.html", "myteam.ts", "pick.ts"])
  expect(using(/sessionStorage|indexedDB|document\.cookie|cookieStore|serviceWorker|sendBeacon|geolocation|new WebSocket|EventSource/)).toEqual([])
  expect(using(/\bfetch\(/)).toEqual(["api.ts", "live.ts", "pick.ts"])
  expect(using(/(fetch\(|src=|url\(|@import )["'`{( ]*(https?:)?\/\//)).toEqual([]) // everything comes from our own server
  // Check the exact addresses, including the site's own canonical origin and the name of the vocabulary for search engines.
  expect(code.flatMap(([name, text]) =>
    [...text.matchAll(/https?:\/\/(?!www\.w3\.org)[^"'`\s]+/g)].map(([url]) => `${name}: ${url}`)).sort())
    .toEqual(["Footer.tsx: https://x.com/ThStatsMerchant", "schema.ts: https://schema.org", "searchPages.ts: https://thestatsmerchant.com"])
})
