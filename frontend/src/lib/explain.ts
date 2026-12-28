import { useSyncExternalStore } from "react"
import type { Kind, Stat } from "./api"
import type { Format } from "./format"
import { FULL_NAMES, OTHER_STATS } from "./names"
import { CATEGORIES, columnsOf, formatOf, statName, STOCKS, type Column, type Mode } from "./stats"

/** A player or team with its number. `place` is the rank if the page has it, and otherwise it is looked up in the league. */
export type Subject = { id: number; name?: string; value: unknown; place?: Pick<Stat, "rank" | "of"> }
/** What the box says about a stat. With `league` also the average, and where the numbers of `subjects` are among all others. */
export type About = {
  name: string; text?: string; entry?: string // the place in the glossary
  format?: Format; subjects?: Subject[]; league?: { kind: Kind; stat: string; group: string }
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
export const entryOf = (kind: Kind, stat: string) => (stat === STOCKS.stat ? otherEntry(STOCKS.label) : `${kind}-${stat}`)
export const otherEntry = (label: string) => `other-${label.replaceAll(" ", "-")}`
const PER: Record<Mode, string> = { game: " per game", 36: " per 36 minutes", 100: " per 100 possessions", total: "" }

/** The explanation of a stat. `mode` is what the numbers are per, and is left out where they are from a single game. */
export function explain(kind: Kind, c: Column, mode?: Mode): About {
  const name = FULL_NAMES[c.stat] ?? (c === STOCKS ? "Steals plus blocks" : c.label)
  const text = [!same(name, c.title) && c.title, c.low && "Lower is better"].filter(Boolean).join(". ")
  return { name: name + (c.scaled && mode ? PER[mode] : ""), text, entry: entryOf(kind, c.stat) }
}

/** The same with what the numbers of some players or teams are worth, in the season that the page is about. */
export const explainNumbers = (kind: Kind, c: Column, subjects: Subject[], mode: Mode = "game"): About =>
  ({ ...explain(kind, c, mode), format: formatOf(c, mode), subjects, league: { kind, stat: statName(c, mode), group: c.group } })

/** For the small tables, which only have the name and the hover text of a column. */
export function explainHead(label: string, title: string): About & { known: boolean } {
  const all = (["players", "teams"] as const).flatMap((kind) => CATEGORIES[kind].flatMap(columnsOf).map((c) => ({ kind, c })))
  const found = all.find(({ c }) => c.title === title) ?? all.find(({ c }) => c.label === label)
  const other = found ? undefined : OTHER_STATS.find((s) => s.label === label)
  const name = found ? FULL_NAMES[found.c.stat] ?? found.c.label : other?.name ?? label
  return { name, text: same(name, title) ? undefined : title, known: !!found || !!other,
    entry: found ? entryOf(found.kind, found.c.stat) : other && otherEntry(other.label) }
}

/** The one box that is open, and the element it belongs to. */
export type Shown = { about: About; anchor: HTMLElement; id?: string }
let shown: Shown | null = null
const listeners = new Set<() => void>()
const watch = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const change = (next: Shown | null) => { shown = next; listeners.forEach((l) => l()) }

/** Opens the box, or closes it if it is open for the same element. */
export const showStat = (about: About, anchor: HTMLElement, id?: string) => (shown?.anchor === anchor ? hideStat() : change({ about, anchor, id }))
/** With `back` the keyboard goes on from where the box was opened. */
export function hideStat(back = true) {
  const from = shown?.anchor
  if (!shown) return
  change(null)
  if (back) from?.closest<HTMLElement>("button, [tabindex]")?.focus({ preventScroll: true })
}
export const useShown = () => useSyncExternalStore(watch, () => shown)
export const useIsShown = (id: string) => useSyncExternalStore(watch, () => shown?.id === id)

const HOLD_MS = 500, STILL = 10 // pixels that a finger can move
let hold: { timer: number; x: number; y: number } | null = null, held = false, byTouch = false
const release = () => { if (hold) clearTimeout(hold.timer); hold = null }

/** For a button that does something else when it is pressed, such as sorting: holding it opens the box instead, and so do Shift and Enter. */
export const onHold = (about: () => About) => ({
  "aria-keyshortcuts": "Shift+Enter",
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
    release()
    held = false
    byTouch = e.pointerType === "touch"
    if (e.button) return
    const anchor = e.currentTarget
    hold = { x: e.clientX, y: e.clientY, timer: window.setTimeout(() => { hold = null; held = true; if (anchor.isConnected) showStat(about(), anchor) }, HOLD_MS) }
  },
  onPointerMove: (e: React.PointerEvent) => { if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > STILL) release() },
  onPointerUp: release, onPointerCancel: release, onPointerLeave: release,
  onContextMenu: (e: React.MouseEvent) => { if (byTouch) e.preventDefault() }, // the menu of the phone comes after as long
  onClickCapture: (e: React.MouseEvent) => {
    if (held && e.detail) { e.preventDefault(); e.stopPropagation() } // the end of holding is not a press
    held = false
  },
  onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Enter" || !e.shiftKey) return
    e.preventDefault()
    showStat(about(), e.currentTarget)
  },
})
/** Added to the name of a table where columns can be held, for those who use a keyboard. */
export const HOLD_HINT = "Press Shift and Enter on the name of a column to see what it means"
