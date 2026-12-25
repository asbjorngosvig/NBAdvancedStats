import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy: { "/api": process.env.API_URL ?? "http://127.0.0.1:8000" } },
  test: {
    include: ["src/**/*.test.{ts,tsx}"], // the browser tests have their own program
    environment: "jsdom", globals: false, restoreMocks: true, unstubGlobals: true,
    testTimeout: 20_000, // a busy computer is no mistake in the website
    coverage: { include: ["src/**/*.{ts,tsx}"], exclude: ["src/test/**", "src/main.tsx"], reporter: [["text", { skipFull: true }]] },
  },
})
