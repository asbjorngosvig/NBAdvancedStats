// The list that the server sends stays while the interactive one is loading, and when it cannot be loaded.
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"
import { fake, open } from "./site"

// Before the website is loaded, like in a browser.
vi.hoisted(() => {
  history.replaceState(null, "", "/players/directory")
  document.title = "From the server"
  document.body.innerHTML = '<div id="profile-summary"><h1>NBA player directory</h1><ul><li><a href="/players/11">From the server</a></li></ul></div>'
})

it("keeps the players from the server until the list is there", async () => {
  fake.replies["/api/player-directory"] = { players: [{ id: 11, name: "Ann Čapek", letter: "C", first: "2020-21", last: "2026-27" }] }
  fake.broken = /player-directory/
  const working = fetch
  let answer = () => {}
  const pending = new Promise<void>((done) => { answer = done })
  vi.stubGlobal("fetch", async (url: string, options?: RequestInit) => {
    if (url.includes("player-directory")) await pending
    return working(url, options)
  })
  const kept = () => {
    expect(screen.getByRole("link", { name: "From the server" })).toBeTruthy()
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1)
    expect(document.title).toBe("From the server")
  }
  open("/players/directory")
  await waitFor(() => expect(document.querySelector('#main [role="status"] #profile-summary')).toBeTruthy())
  kept()
  answer()
  const again = await screen.findByRole("button", { name: "Try again" })
  kept()
  fake.broken = /^$/
  await userEvent.click(again)
  expect(await screen.findByRole("link", { name: /^Ann Čapek/ })).toBeTruthy()
  await waitFor(() => expect(document.title).toBe("NBA Player Directory · TheStatsMerchant"))
  expect(document.getElementById("profile-summary")).toBeNull()
  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1)
})
