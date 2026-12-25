import { defineConfig } from "@playwright/test"

// The finished website in a real browser, with a made-up league. Uses the Chrome that is already installed.
const API = 8099, SITE = 4174
export default defineConfig({
  testDir: "browser",
  fullyParallel: true,
  workers: 2,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://127.0.0.1:${SITE}`, channel: "chrome", timezoneId: "Europe/Copenhagen", locale: "en-GB", trace: "retain-on-failure" },
  webServer: [
    { command: `"${process.env.PYTHON ?? "python"}" ../backend/tests/demo.py ${API}`, url: `http://127.0.0.1:${API}/api/status`, timeout: 60_000 },
    { command: `npx vite preview --host 127.0.0.1 --port ${SITE} --strictPort`, url: `http://127.0.0.1:${SITE}`, env: { API_URL: `http://127.0.0.1:${API}` } },
  ],
})
