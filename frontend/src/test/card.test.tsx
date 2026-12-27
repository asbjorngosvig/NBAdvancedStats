import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { GameDetails, Player } from "../lib/api"
import { averageCard, creditLines, describe as inWords, fileName, gameCard, type Card } from "../lib/card"
import { background, drawCard, HEIGHT, WIDTH } from "../lib/draw"
import { address, fake, open } from "./site"

vi.mock("../lib/photos.json", () => ({ default: {
  11: { by: "Pat Photographer", license: "CC BY-SA 4.0", license_url: "https://creativecommons.org/licenses/by-sa/4.0/", page: "https://commons.wikimedia.org/wiki/File:Ann.jpg" },
  13: { by: "U.S. Embassy", license: "Public domain", license_url: null, page: "https://commons.wikimedia.org/wiki/File:Cy.jpg" },
} }))

const person = (changes: object = {}) => ({ id: 12, name: "Bo Berg", team: "POR", number: "7", season: "2026-27", stats: {
  GP: { value: 24 }, PTS_PG: { value: 18.083 }, REB_PG: { value: 6.625 }, AST_PG: { value: 6.5 }, STL_PG: { value: 1.04 }, BLK_PG: { value: 0 },
  FG_PCT: { value: 0.5142 }, FT_PCT: { value: 1 }, TS_PCT: { value: 0.612 } }, ...changes }) as unknown as Player
const match = (stats: object = {}, changes: object = {}) => ({ id: "g", season: "2026-27", date: "2026-12-25", start: null, neutral: false,
  home: { team: "LAL", name: "Los Angeles Lakers", score: 104, players: [{ id: 2, name: "Al Home", stats: { PTS: 3 } }] },
  away: { team: "POR", name: "Portland Trail Blazers", score: 126, players: [{ id: 12, name: "Bo Berg", stats: { PTS: 24, REB: 12, AST: 6, STL: 1, BLK: 0, FGM: 8, FGA: 14, FG3M: 2, FG3A: 3, FTM: 0, FTA: 0, PLUS_MINUS: 8, ...stats } }] }, ...changes }) as unknown as GameDetails

describe("what a card says", () => {
  it("has the averages of the season", () => {
    const card = averageCard(person())!
    expect(card.about).toEqual(["2026-27", "Season average", "24 games"])
    expect(card.big).toEqual([["PTS", "18.1"], ["REB", "6.6"], ["AST", "6.5"]])
    expect(card.small).toEqual([["STL", "1.0"], ["BLK", "0.0"], ["FG%", "51.4"], ["3P%", "–"], ["FT%", "100.0"], ["TS%", "61.2"]]) // never took a three
  })

  it("says when the averages are from one game, or the last ten", () => {
    expect(averageCard(person({ stats: { GP: { value: 1 } } }))!.about[2]).toBe("1 game")
    expect(averageCard(person({ last_10: true }))!.about).toEqual(["Last 10 games", "Average", "2026-27"])
  })

  it("does not exist without stats", () => {
    expect(averageCard(person({ stats: {} }))).toBeNull()
    expect(gameCard(match(), 99, null)).toBeNull()
  })

  it("has the numbers, opponent, result and day of a game", () => {
    const card = gameCard(match(), 12, null)!
    expect(card.team).toBe("POR")
    expect(card.about).toEqual(["at Lakers", "Won 126–104", "Dec 25, 2026"])
    expect(card.big).toEqual([["PTS", "24"], ["REB", "12"], ["AST", "6"]])
    expect(card.small).toEqual([["STL", "1"], ["BLK", "0"], ["FG", "8-14"], ["3P", "2-3"], ["FT", "0-0"], ["+/−", "+8"]])
    expect(gameCard(match(), 2, null)!.about.slice(0, 2)).toEqual(["vs. Trail Blazers", "Lost 104–126"])
    expect(gameCard(match({}, { neutral: true }), 12, null)!.about[0]).toBe("vs. Lakers")
  })

  it("has dashes for what is missing in a game", () => {
    const card = gameCard(match({ REB: null, FG3M: null, FG3A: null, PLUS_MINUS: null }), 12, null)!
    expect(card.big[1]).toEqual(["REB", "–"])
    expect(card.small[3]).toEqual(["3P", "–"])
    expect(card.small[5]).toEqual(["+/−", "–"])
  })

  it("has the number, or the initials when the number is unknown or from another team", () => {
    expect(averageCard(person())!.mark).toBe("7")
    expect(averageCard(person({ number: null, name: "Bo van Berg Jr." }))!.mark).toBe("BVB")
    expect(gameCard(match(), 12, person())!.mark).toBe("7")
    expect(gameCard(match(), 12, person({ team: "BOS" }))!.mark).toBe("BB")
    expect(gameCard(match(), 12, null)!.mark).toBe("BB")
  })

  it("splits names, also those of one word", () => {
    expect(averageCard(person({ name: "Shai Gilgeous-Alexander" }))!.name).toEqual(["Shai", "Gilgeous-Alexander"])
    expect(averageCard(person({ name: "Nene" }))!.name).toEqual(["", "Nene"])
  })

  it("credits the photographer with the license and its address", () => {
    expect(creditLines(averageCard(person({ id: 11 }))!.photo!)).toEqual(["Photo: Pat Photographer, CC BY-SA 4.0, cropped", "creativecommons.org/licenses/by-sa/4.0"])
    expect(creditLines(averageCard(person({ id: 13 }))!.photo!)).toEqual(["Photo: U.S. Embassy, Public domain, cropped"])
  })

  it("names the file after the player and what it is about", () => {
    expect(fileName(averageCard(person({ name: "Luka Dončić" }))!)).toBe("luka-doncic-2026-27.png")
    expect(fileName(averageCard(person({ last_10: true }))!)).toBe("bo-berg-last-10-games.png")
    expect(fileName(gameCard(match(), 12, null)!)).toBe("bo-berg-dec-25-2026.png")
  })
})

type Written = { text: string; size: number; x: number; y: number; align: string }
/** A canvas that remembers what is drawn. Every letter is 0.6 as wide as it is high. */
function paper() {
  const written: Written[] = [], pictures: unknown[] = [], c = {
    font: "", textAlign: "left", fillStyle: "", createLinearGradient: () => ({ addColorStop() {} }), fillRect() {}, save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, clip() {},
    measureText: (text: string) => ({ width: text.length * 0.6 * size() }), drawImage: (picture: unknown) => { pictures.push(picture) },
    fillText: (text: string, x: number, y: number) => { written.push({ text, x, y, size: size(), align: c.textAlign }) },
  }
  const size = () => Number(/(\d+)px/.exec(c.font)![1])
  return { c: c as unknown as CanvasRenderingContext2D, written, pictures }
}
const drawn = (card: Card, photo: CanvasImageSource | null = null) => {
  const p = paper()
  drawCard(p.c, card, { photo, logo: null })
  return p
}

describe("the drawing", () => {
  it("has every number, the credit and the photo", () => {
    const card = averageCard(person({ id: 11 }))!, photo = {} as CanvasImageSource, { written, pictures } = drawn(card, photo), texts = written.map((w) => w.text)
    expect(texts).toEqual(expect.arrayContaining([...card.about, ...card.big.flat(), ...card.small.flat(), ...creditLines(card.photo!), "BO", "BERG", "NBAdvancedStats"]))
    expect(texts).not.toContain("7") // only in the place of a photo
    expect(pictures).toEqual([photo])
    expect(Math.min(...written.map((w) => w.size))).toBeGreaterThanOrEqual(23) // about 8 on a phone
  })

  it("has the number and no credit without a photo", () => {
    const texts = drawn(averageCard(person())!).written.map((w) => w.text)
    expect(texts).toContain("7")
    expect(texts.filter((t) => t.startsWith("Photo"))).toEqual([])
  })

  it("keeps long names and credits inside the card", () => {
    const card = { ...averageCard(person({ id: 11, name: "Bartholomew Featherstonehaugh-Smith-Antetokounmpo" }))!, about: ["vs. Trail Blazers and more", "Won 126–104"] }
    card.photo = { ...card.photo!, by: "A photographer with a name that goes on and on, cropped by somebody else" }
    for (const { text, x, size, align } of drawn(card).written) {
      const width = text.length * 0.6 * size, left = align === "left" ? x : align === "right" ? x - width : x - width / 2
      expect(left, text).toBeGreaterThanOrEqual(0)
      expect(left + width, text).toBeLessThanOrEqual(WIDTH)
    }
  })

  it("is dark enough for white text in the colour of every team", () => {
    const light = (hex: string) => [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
      const v = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255
      return sum + weight * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    }, 0)
    const teams = "ATL BOS BKN CHA CHI CLE DAL DEN DET GSW HOU IND LAC LAL MEM MIA MIL MIN NOP NYK OKC ORL PHI PHX POR SAC SAS TOR UTA WAS SEA".split(" ")
    for (const team of [...teams, null]) for (const color of background(team)) {
      expect(color).toMatch(/^#[0-9a-f]{6}$/)
      expect(1.05 / (light(color) + 0.05), `${team}`).toBeGreaterThan(4.5)
    }
  })
})

describe("the page of a card", () => {
  let sizes: number[][], photoFails: boolean, asked: string[]
  beforeEach(() => {
    sizes = []; photoFails = false; asked = []
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => paper().c) as never)
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, done) {
      sizes.push([this.width, this.height])
      done(new Blob(["picture"], { type: "image/png" }))
    })
    vi.stubGlobal("Image", class { src = ""; decode() { asked.push(this.src); return photoFails ? Promise.reject(new Error("no photo")) : Promise.resolve() } })
    let n = 0
    URL.createObjectURL = () => `blob:${++n}`
    URL.revokeObjectURL = () => {}
  })
  const picture = () => screen.findByRole("img", { name: /PTS/ })

  it("has the season average, a download and the links of the credit", async () => {
    open("/players/11/card")
    expect((await picture()).getAttribute("alt")).toMatch(/^Ann Čapek, 2026-27, Season average, 30 games\. PTS 20\.0.*Photo: Pat Photographer, CC BY-SA 4\.0, cropped$/)
    const download = screen.getByRole("link", { name: "Download image" })
    expect(download.getAttribute("download")).toBe("ann-capek-2026-27.png")
    expect(download.getAttribute("href")).toBe((await picture()).getAttribute("src"))
    expect(sizes[0]).toEqual([WIDTH, HEIGHT])
    expect(asked).toEqual(["/photos/11.webp"])
    expect(screen.getByRole("link", { name: "Pat Photographer" }).getAttribute("href")).toContain("commons.wikimedia.org")
    expect(screen.getByRole("heading", { level: 1, name: "Ann Čapek" })).toBeTruthy()
    expect(document.title).toContain("Ann Čapek, player card")
  })

  it("goes to a game and back, and the address follows", async () => {
    fake.game = { ...fake.game!, id: "2" }
    open("/players/11/card")
    await picture()
    const choice = screen.getByRole("combobox", { name: "Stats from" })
    await within(choice).findByRole("option", { name: "Dec 23: T1 vs. T2, 31 PTS" })
    fireEvent.change(choice, { target: { value: "game 2" } })
    expect(address).toBe("/players/11/card?game=2")
    const line = [fake.game.home, fake.game.away].flatMap((s) => s.players).find((p) => p.id === 11)!
    await waitFor(async () => expect((await picture()).getAttribute("alt")).toMatch(new RegExp(`(Won|Lost) .*PTS ${line.stats.PTS}, REB 9, AST 4`)))
    fireEvent.change(screen.getByRole("combobox", { name: "Stats from" }), { target: { value: "last-10" } })
    expect(address).toBe("/players/11/card?season=last-10")
    await waitFor(async () => expect((await picture()).getAttribute("alt")).toContain("Last 10 games, Average, 2026-27. PTS 41.0"))
  })

  it("has no credit without a photo", async () => {
    open("/players/12/card")
    await picture()
    expect(screen.queryByText(/Photo:/)).toBeNull()
    expect(asked).toEqual([])
  })

  it("can try again when the photo does not load, and offers no download until then", async () => {
    photoFails = true
    open("/players/11/card")
    expect(await screen.findByText(/The card could not be made/)).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Download image" })).toBeNull()
    photoFails = false
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    await picture()
  })

  it("can try again when the stats do not load", async () => {
    fake.broken = /players\/11/
    open("/players/11/card")
    const again = await screen.findByRole("button", { name: "Try again" })
    fake.broken = /^$/
    fireEvent.click(again)
    await picture()
  })

  it("makes the card of a game without the page of the player", async () => {
    const game = fake.game!, side = { ...game.home, players: [{ id: 77, name: "Gone Guy", stats: { PTS: 5 } }] }
    fake.game = { ...game, home: side }
    open(`/players/77/card?game=${game.id}`)
    expect((await picture()).getAttribute("alt")).toMatch(/^Gone Guy, vs\. .*PTS 5, REB –/)
  })

  it("says when there is nothing to show", async () => {
    const { unmount } = open("/players/14/card")
    expect(await screen.findByText(/There are no stats to put on a card here/)).toBeTruthy()
    expect(screen.getByRole("option", { name: "2025-26" })).toBeTruthy()
    unmount()
    const other = open(`/players/14/card?game=${fake.game!.id}`)
    expect(await screen.findByText("There are no stats for this player in this game.")).toBeTruthy()
    other.unmount()
    const third = open("/players/11/card?game=nope")
    expect(await screen.findByText("There is no game here.")).toBeTruthy()
    third.unmount()
    open("/players/999/card")
    expect(await screen.findByText("This player has not played this season.")).toBeTruthy()
  })
})

describe("the ways to a card", () => {
  it("are on the page of the player, for the chosen period and for each game", async () => {
    const { unmount } = open("/players/11")
    expect((await screen.findByRole("link", { name: "Make a card" })).getAttribute("href")).toBe("/players/11/card")
    expect((await screen.findByRole("link", { name: "Make a card of the game on Dec 21" })).getAttribute("href")).toBe("/players/11/card?game=1")
    unmount()
    open("/players/11?season=last-10")
    expect((await screen.findByRole("link", { name: "Make a card" })).getAttribute("href")).toBe("/players/11/card?season=last-10")
  })

  it("are beside each player in the box score", async () => {
    open(`/games/${fake.game!.id}`)
    expect((await screen.findByRole("link", { name: "Make a card for Ann Čapek" })).getAttribute("href")).toBe(`/players/11/card?game=${fake.game!.id}`)
  })

  it("are not in the game log of a team", async () => {
    open("/teams/1")
    await screen.findByRole("region", { name: "Game log" })
    expect(screen.queryByRole("link", { name: /Make a card/ })).toBeNull()
  })
})

it("the words for a card leave out a missing first name", () => {
  expect(inWords(averageCard(person({ name: "Nene" }))!)).toMatch(/^Nene, 2026-27/)
})
