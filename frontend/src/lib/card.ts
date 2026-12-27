// What a player card says. How it is drawn is in `draw.ts`.
import type { GameDetails, Player } from "./api"
import { localDay, showDay } from "./dates"
import { format, type Format } from "./format"
import PHOTOS from "./photos.json"
import { teamName } from "./teams"

/** A photo with a free license, and what the license asks to be shown with it. */
export type Photo = { src: string; by: string; license: string; license_url: string | null; page: string }
type Number = [label: string, value: string]
export type Card = {
  name: [first: string, last: string]; team: string | null
  /** In the place of a missing photo: the number of the player, or the initials. */
  mark: string; photo: Photo | null
  /** What the numbers are from. The first line is the most important. */
  about: string[]; big: Number[]; small: Number[]
}

export function photoOf(id: number): Photo | null {
  const credit = (PHOTOS as Record<string, Omit<Photo, "src">>)[id]
  return credit ? { ...credit, src: `/photos/${id}.webp` } : null
}

const split = (name: string): [string, string] => {
  const [first, ...rest] = name.split(" ")
  return rest.length ? [first, rest.join(" ")] : ["", first]
}
const initials = (name: string) => name.split(" ").filter((word) => !/^(Jr\.?|Sr\.?|[IV]+)$/.test(word)).map((word) => word[0]).join("").slice(0, 3).toUpperCase()

const AVERAGES: [label: string, stat: string, as: Format][] = [["PTS", "PTS_PG", "one"], ["REB", "REB_PG", "one"], ["AST", "AST_PG", "one"],
  ["STL", "STL_PG", "one"], ["BLK", "BLK_PG", "one"], ["FG%", "FG_PCT", "share"], ["3P%", "FG3_PCT", "share"], ["FT%", "FT_PCT", "share"], ["TS%", "TS_PCT", "share"]]

/** The average of a season, or of the last ten games. Null without any stats. */
export function averageCard(player: Player): Card | null {
  const { name, stats, season } = player, games = stats.GP?.value
  if (!Object.keys(stats).length) return null
  const numbers = AVERAGES.map(([label, stat, as]): Number => [label, format(stats[stat]?.value, as)])
  return {
    name: split(name), team: player.team, mark: player.number || initials(name), photo: photoOf(player.id),
    about: player.last_10 ? ["Last 10 games", "Average", season] : [season, "Season average", ...(games ? [`${games} ${games === 1 ? "game" : "games"}`] : [])],
    big: numbers.slice(0, 3), small: numbers.slice(3),
  }
}

/** One game of a player. Null if the player has no stats in it. `player` only gives the number, which can have changed with the team. */
export function gameCard(game: GameDetails, id: number, player: Player | null): Card | null {
  const home = game.home.players.some((p) => p.id === id), [own, other] = home ? [game.home, game.away] : [game.away, game.home]
  const line = own.players.find((p) => p.id === id)
  if (!line) return null
  const s = line.stats, whole = (stat: string): Number => [stat, format(s[stat], "whole")]
  const shots = (label: string, made: string, tried: string): Number => [label, s[made] == null && s[tried] == null ? "–" : `${format(s[made], "whole")}-${format(s[tried], "whole")}`]
  const score = own.score != null && other.score != null && `${own.score > other.score ? "Won" : "Lost"} ${own.score}–${other.score}`
  return {
    name: split(line.name), team: own.team, photo: photoOf(id),
    mark: (player?.team === own.team && player?.number) || initials(line.name),
    about: [`${home || game.neutral ? "vs." : "at"} ${teamName(other.name)[1] || other.team || "TBD"}`, score || "",
      showDay(localDay(game.start, game.date), { month: "short", day: "numeric", year: "numeric" })].filter(Boolean),
    big: ["PTS", "REB", "AST"].map(whole),
    small: [whole("STL"), whole("BLK"), shots("FG", "FGM", "FGA"), shots("3P", "FG3M", "FG3A"), shots("FT", "FTM", "FTA"), ["+/−", format(s.PLUS_MINUS, "signed").replace(".0", "")]],
  }
}

/** The lines on the card about the photo, with the address of the license, since links don't work in a picture. */
export const creditLines = ({ by, license, license_url }: Photo) =>
  [`Photo: ${by}, ${license}, cropped`, ...(license_url ? [license_url.replace(/^https:\/\/|\/$/g, "")] : [])]

/** Everything on the card, for those who can't see it. */
export const describe = (card: Card) => [`${card.name.join(" ").trim()}, ${card.about.join(", ")}`,
  [...card.big, ...card.small].map((n) => n.join(" ")).join(", "), ...(card.photo ? [creditLines(card.photo)[0]] : [])].join(". ")

/** For example "luka-doncic-dec-25-2026.png". */
export const fileName = ({ name, about }: Card) => `${[...name, about[0].startsWith("Last") || /^\d/.test(about[0]) ? about[0] : about.at(-1)].join(" ")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}.png`
