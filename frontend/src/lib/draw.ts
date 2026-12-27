// Draws a player card and makes a picture of it. A canvas and not an SVG, so that every browser has the font and the photo in the file.
import { creditLines, describe, type Card } from "./card"
import { hasLogo, teamColor } from "./teams"

export const WIDTH = 1080, HEIGHT = 1350
const EDGE = 60, PHOTO = { width: 680, height: 748, slant: 150 }, FAMILY = '"Figtree Variable", system-ui, sans-serif'
const DARK = "#0c0e14", UNKNOWN = "#6a7280" // for teams that no longer exist, and players without a team
export type Pictures = { photo: CanvasImageSource | null; logo: CanvasImageSource | null }

/** `amount` of the second colour in the first. */
export function mix(a: string, b: string, amount: number): string {
  const part = (hex: string, i: number) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16)
  return `#${[0, 1, 2].map((i) => Math.round(part(a, i) * (1 - amount) + part(b, i) * amount).toString(16).padStart(2, "0")).join("")}`
}

/** The colours behind the text, from the top to the bottom. Dark enough for white text on every team's colour. */
export function background(team: string | null): [top: string, bottom: string] {
  const color = teamColor(team), hex = color.startsWith("#") ? color : UNKNOWN
  return [mix(hex, DARK, 0.42), mix(hex, DARK, 0.84)]
}

/** Writes a line, smaller if it does not fit. */
function write(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, weight: number, width: number, align: CanvasTextAlign = "left", color = "#ffffff") {
  const font = (px: number) => { c.font = `${weight} ${px}px ${FAMILY}` }
  font(size)
  const wide = c.measureText(text).width
  if (wide > width) font(Math.floor(size * width / wide))
  c.textAlign = align
  c.fillStyle = color
  c.fillText(text, x, y)
}

export function drawCard(c: CanvasRenderingContext2D, card: Card, { photo, logo }: Pictures) {
  const [top, bottom] = background(card.team), soft = mix(bottom, "#ffffff", 0.76), inside = WIDTH - 2 * EDGE, right = WIDTH - EDGE
  const fill = c.createLinearGradient(0, 0, 0, HEIGHT)
  fill.addColorStop(0, top)
  fill.addColorStop(0.75, bottom)
  c.fillStyle = fill
  c.fillRect(0, 0, WIDTH, HEIGHT)
  c.textBaseline = "alphabetic"
  c.imageSmoothingQuality = "high"

  // The photo, on the slanted panel that the pages of players have too.
  c.save()
  c.beginPath()
  c.moveTo(0, 0)
  c.lineTo(PHOTO.width, 0)
  c.lineTo(PHOTO.width - PHOTO.slant, PHOTO.height)
  c.lineTo(0, PHOTO.height)
  c.closePath()
  c.clip()
  if (photo) c.drawImage(photo, 0, 0, PHOTO.width, PHOTO.height)
  else {
    c.fillStyle = mix(top, "#ffffff", 0.14)
    c.fillRect(0, 0, PHOTO.width, PHOTO.height)
    write(c, card.mark, 295, 500, 380, 900, 460, "center")
  }
  c.restore()

  if (logo) c.drawImage(logo, right - 230, EDGE, 230, 230)
  const [title, ...more] = card.about, first = PHOTO.height - 12 - 50 * more.length
  write(c, title, right, first, 52, 800, 410, "right")
  more.forEach((line, i) => write(c, line, right, first + 54 + 50 * i, 36, 500, 420, "right"))

  write(c, card.name[0].toUpperCase(), EDGE, 850, 56, 450, inside)
  write(c, card.name[1].toUpperCase(), EDGE, 950, 112, 800, inside)

  card.big.forEach(([label, value], i) => {
    const x = EDGE + inside * (i + 0.5) / card.big.length
    write(c, value, x, 1100, 124, 800, 290, "center")
    write(c, label, x, 1140, 28, 650, 290, "center", soft)
  })
  c.fillStyle = mix(bottom, "#ffffff", 0.22)
  c.fillRect(EDGE, 1164, inside, 2)
  card.small.forEach(([label, value], i) => {
    const x = EDGE + inside * (i + 0.5) / card.small.length
    write(c, value, x, 1218, 44, 700, 150, "center")
    write(c, label, x, 1249, 23, 650, 150, "center", soft)
  })

  const credit = card.photo ? creditLines(card.photo) : []
  credit.forEach((line, i) => write(c, line, EDGE, HEIGHT - 28 - 30 * (credit.length - 1 - i), 23, 500, i === credit.length - 1 ? 640 : inside, "left", soft))
  write(c, "NBAdvancedStats", right, HEIGHT - 28, 27, 750, 300, "right")
}

const picture = async (src: string) => {
  const image = new Image()
  image.src = src
  await image.decode()
  return image
}

/** Our drawings have no size of their own, which some browsers need to draw them, and to draw them sharp. */
async function loadLogo(team: string) {
  const answer = await fetch(`/logos/${team}.svg`)
  if (!answer.ok) throw new Error("The logo could not be loaded")
  return picture(`data:image/svg+xml;charset=utf-8,${encodeURIComponent((await answer.text()).replace("<svg ", '<svg width="460" height="460" '))}`)
}

/** The finished card as a PNG. Fails if the photo or the logo can't be loaded, rather than leaving them out. */
export async function makePicture(card: Card): Promise<Blob> {
  const words = `${card.name.join("").toUpperCase()}${describe(card)}${card.mark}NBAdvancedStats`
  const [photo, logo] = await Promise.all([
    card.photo && picture(card.photo.src), hasLogo(card.team) ? loadLogo(card.team!) : null,
    document.fonts?.load(`800 100px ${FAMILY}`, words).catch(() => {}), // without the font, the one of the computer is used as on the rest of the page
  ])
  const canvas = document.createElement("canvas")
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const c = canvas.getContext("2d")
  if (!c) throw new Error("This browser can't draw")
  drawCard(c, card, { photo, logo })
  return new Promise((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error("The picture is empty"))), "image/png"))
}
