import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { FONT, PictureSvg, type Picture } from "../components/Diagrams"

/** The drawing is 800 wide and twice as many pixels, so the text can be read when the image is shown on a phone. */
export const WIDTH = 800, SCALE = 2
const COLORS = ["--ink", "--soft", "--line", "--surface", "--accent", "--on-accent", "--bar", "--series-1", "--series-2", "--series-3", "--series-4"]

async function imageFrom(url: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.src = url
  await image.decode()
  return image
}
const amount = (element: Element, name: string, otherwise = 0) => Number(element.getAttribute(name) ?? otherwise)

/** The diagram as an image. Lines and shapes are drawn by the browser from the SVG, and logos and texts one by one on top.
 *  They can't be in the SVG, because browsers do not wait for fonts and pictures inside such an image, and leave some out. */
export async function picturePng(picture: Picture): Promise<Blob> {
  const styles = getComputedStyle(document.documentElement), colors = Object.fromEntries(COLORS.map((c) => [c, styles.getPropertyValue(c).trim()]))
  const host = document.createElement("div"), root = createRoot(host)
  Object.assign(host.style, { position: "fixed", left: "-9999px", top: "0", visibility: "hidden" })
  host.ariaHidden = "true"
  let url = ""
  document.body.append(host) // places and colours are only known for what is in the page
  try {
    flushSync(() => root.render(<PictureSvg picture={picture} width={WIDTH} scale={SCALE} colors={colors} />))
    const svg = host.querySelector("svg")!, copy = svg.cloneNode(true) as SVGSVGElement
    const texts = [...svg.querySelectorAll("text")].map((t) => ({ text: t.textContent, at: t.getCTM()!, x: amount(t, "x"), y: amount(t, "y"), font: `${t.getAttribute("font-weight")} ${t.getAttribute("font-size")}px ${FONT}`,
      align: { start: "left", middle: "center", end: "right" }[t.getAttribute("text-anchor")!] as CanvasTextAlign, color: getComputedStyle(t).fill, halo: amount(t, "stroke-width") }))
    const logos = [...svg.querySelectorAll("image")].map((i) => ({ url: i.getAttribute("href")!, at: i.getCTM()!, x: amount(i, "x"), y: amount(i, "y"), size: amount(i, "width"), opacity: amount(i, "opacity", 1) }))
    copy.querySelectorAll("text, image").forEach((e) => e.remove())
    url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml" }))
    const [shapes, ...pictures] = await Promise.all([imageFrom(url), ...logos.map((l) => imageFrom(l.url))])
    await Promise.all(texts.map((t) => document.fonts.load(t.font, t.text)))

    const canvas = document.createElement("canvas"), pen = canvas.getContext("2d")!
    canvas.width = amount(svg, "width")
    canvas.height = amount(svg, "height")
    pen.drawImage(shapes, 0, 0, canvas.width, canvas.height)
    logos.forEach((l, i) => {
      pen.setTransform(l.at)
      pen.globalAlpha = l.opacity
      pen.drawImage(pictures[i], l.x, l.y, l.size, l.size)
    })
    pen.globalAlpha = 1
    pen.lineJoin = "round"
    pen.strokeStyle = colors["--surface"]
    for (const t of texts) {
      pen.setTransform(t.at)
      Object.assign(pen, { font: t.font, textAlign: t.align, fillStyle: t.color, lineWidth: t.halo })
      if (t.halo) pen.strokeText(t.text, t.x, t.y)
      pen.fillText(t.text, t.x, t.y)
    }
    return await new Promise((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error("No image"))), "image/png"))
  } finally {
    root.unmount()
    host.remove()
    URL.revokeObjectURL(url)
  }
}

export const fileName = (title: string) =>
  `thestatsmerchant-${title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60).replace(/^-|-$/g, "")}.png`

export async function downloadPicture(picture: Picture) {
  const url = URL.createObjectURL(await picturePng(picture)), link = document.createElement("a")
  link.href = url
  link.download = fileName(picture.title)
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
