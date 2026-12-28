import { defineConfig } from "@playwright/test"

// The finished website in a real browser, with a made-up league. Uses the Chrome that is already installed.
const API = Number(process.env.TEST_API_PORT ?? 8099), SITE = Number(process.env.TEST_SITE_PORT ?? 4174)
const [part, parts] = (process.env.BROWSER_PART ?? "1/1").split("/").map(Number) // such as 2/4, for GitHub
export default defineConfig({
  testDir: "browser",
  fullyParallel: true,
  workers: 2,
  shard: { current: part, total: parts },
  timeout: 60_000, // a busy computer is no mistake in the website
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://127.0.0.1:${SITE}`, channel: "chrome", timezoneId: "Europe/Copenhagen", locale: "en-GB", screenshot: "only-on-failure",
    trace: process.env.CI ? "retain-on-failure" : "off" },
  webServer: [
    { command: `"${process.env.PYTHON ?? "python"}" ../backend/tests/demo.py ${API}`, url: `http://127.0.0.1:${API}/api/status`, timeout: 60_000 },
    { command: `npx vite preview --host 127.0.0.1 --port ${SITE} --strictPort`, url: `http://127.0.0.1:${SITE}`, env: { API_URL: `http://127.0.0.1:${API}` } },
  ],
})
