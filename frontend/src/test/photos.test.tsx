import { screen, within } from "@testing-library/react"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import { open } from "./site"

vi.mock("../lib/photos.json", () => ({ default: {
  11: { by: "Pat Photographer", license: "CC BY-SA 4.0", license_url: "https://creativecommons.org/licenses/by-sa/4.0", page: "https://commons.wikimedia.org/wiki/File:Ann.jpg" },
  13: { by: "U.S. Embassy", license: "Public domain", license_url: null, page: "https://commons.wikimedia.org/wiki/File:Cy.jpg" },
} }))

type Entry = { by: string; license: string; license_url: string | null; page: string }
const FOLDER = "public/photos/", MAX_BYTES = 60_000
const photos = Object.entries(JSON.parse(readFileSync("src/lib/photos.json", "utf8")) as Record<string, Entry>)
const files = readdirSync(FOLDER)

describe("the photos of players", () => {
  it("each have a file, and each file is used", () => {
    expect(photos.length).toBeGreaterThan(0)
    expect(files.sort()).toEqual(photos.map(([id]) => `${id}.webp`).sort())
  })

  it("have a photographer in plain text", () => {
    expect(photos.filter(([id, p]) => !/^\d+$/.test(id) || !p.by.trim() || /[<>\n]|https?:|&\w+;/.test(p.by))).toEqual([])
  })

  it("come from Wikimedia Commons", () => {
    expect(photos.filter(([, p]) => !p.page.startsWith("https://commons.wikimedia.org/wiki/File:"))).toEqual([])
  })

  it("have a license that allows this use, with a link to it if it asks for credit", () => {
    const allowed = (p: Entry) => /^(Public domain|CC0)$/.test(p.license)
      || (/^CC BY(-SA)? [1-4]\.\d( [a-z]{2})?$/.test(p.license) && /^https:\/\/creativecommons\.org\/licenses\/by(-sa)?\/\d/.test(p.license_url ?? "")
        && p.license.includes("-SA") === p.license_url!.includes("/by-sa/"))
    expect(photos.filter(([, p]) => !allowed(p))).toEqual([])
  })

  it("are small webp pictures of 400 x 440", () => {
    const wrong = files.filter((f) => {
      const b = readFileSync(FOLDER + f)
      return statSync(FOLDER + f).size > MAX_BYTES || b.toString("latin1", 8, 16) !== "WEBPVP8 " || (b.readUInt16LE(26) & 0x3fff) !== 400 || (b.readUInt16LE(28) & 0x3fff) !== 440
    })
    expect(wrong).toEqual([])
  })
})

describe("the card of a player", () => {
  const picture = () => document.querySelector("header.panel img")

  it("shows the photo, who took it and the license", async () => {
    open("/players/11")
    const by = await screen.findByRole("link", { name: "Pat Photographer" })
    expect(by.getAttribute("href")).toBe("https://commons.wikimedia.org/wiki/File:Ann.jpg")
    expect(within(by.parentElement!).getByRole("link", { name: "CC BY-SA 4.0" }).getAttribute("href")).toBe("https://creativecommons.org/licenses/by-sa/4.0")
    expect(by.parentElement!.textContent).toContain("cropped")
    expect(picture()!.getAttribute("src")).toBe("/photos/11.webp")
  })

  it("shows a license without an address as text", async () => {
    open("/players/13")
    const by = await screen.findByRole("link", { name: "U.S. Embassy" })
    expect(by.parentElement!.textContent).toContain("Public domain")
    expect(within(by.parentElement!).getAllByRole("link")).toEqual([by])
  })

  it("has the panel with the team and no credit without a photo", async () => {
    open("/players/12")
    await screen.findByRole("heading", { name: "Bo Berg" })
    expect(picture()).toBeNull()
    expect(screen.queryByText(/Photo:/)).toBeNull()
    expect(document.querySelector("[data-behind=T2]")).not.toBeNull()
  })
})
