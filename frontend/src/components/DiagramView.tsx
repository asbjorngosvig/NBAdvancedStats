import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react"
import type { Kind } from "../lib/api"
import { FONT, type Draw, type Spot } from "./Diagrams"
import { GameLink, NameLink } from "./Names"

const REACH = 40 // how close to something the mouse must be

/** How far a place is from something. Bars are hit anywhere in their row. A game is hit at its dot and on the line below it. */
function distance({ x, y, also, area }: Spot, px: number, py: number): { far: number; second: boolean } {
  if (area && px >= area.x && px <= area.x + area.w && py >= area.y && py <= area.y + area.h) return { far: 0, second: false }
  const first = Math.hypot(x - px, y - py), other = also ? Math.hypot(also.x - px, also.y - py) : Infinity
  return { far: Math.min(first, other), second: other < first }
}

/** A diagram as wide as its place, with what is under the mouse, a finger or, with the arrow keys, the keyboard. A click or
 *  Enter keeps that open, with links. `onMark` points out a player or team who is not in `marked` yet. */
export function DiagramView({ draw, label, kind = "players", marked: known = [], onMark }: {
  draw: Draw; label: string; kind?: Kind; marked?: number[]; onMark?: (id: number) => void
}) {
  const place = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(800)
  // What is marked belongs to one drawing, so it is gone when there is a new one.
  const [marked, setMarked] = useState({ draw, at: -1, second: false, kept: false })
  const { at, second, kept } = marked.draw === draw ? marked : { at: -1, second: false, kept: false }
  const setAt = (at: number, second = false, kept = false) => setMarked({ draw, at, second, kept: kept && at >= 0 })
  useEffect(() => {
    const element = place.current!
    const measure = () => element.clientWidth && setWidth(Math.round(element.clientWidth))
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(element)
    return () => watch.disconnect()
  }, [])
  useEffect(() => {
    if (!kept) return
    const close = (e: Event) => { if (!place.current?.contains(e.target as Node)) setMarked((m) => ({ ...m, at: -1, kept: false })) }
    document.addEventListener("pointerdown", close)
    return () => document.removeEventListener("pointerdown", close)
  }, [kept])
  const { height, body, spots } = draw(width), found = spots[at], spot = found && { ...found, ...(second && found.also) }

  const point = (e: MouseEvent, keep = false) => {
    if (kept && !keep) return
    const box = place.current!.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top
    let best = -1, least = REACH, other = false
    spots.forEach((s, i) => { const { far, second } = distance(s, x, y); if (far <= least) { best = i; least = far; other = second } })
    setAt(best, other, keep)
  }
  const press = (e: KeyboardEvent) => {
    if (e.key === "Escape") { place.current!.focus(); return setAt(-1) }
    if (e.target !== e.currentTarget) return // a link in the box
    if (e.key === "Enter" && found) return setAt(at, second, true)
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!step || !spots.length) return
    e.preventDefault()
    setAt(at < 0 ? (step > 0 ? 0 : spots.length - 1) : (at + step + spots.length) % spots.length)
  }
  return (
    <div ref={place} className={`relative ${spot ? "cursor-pointer" : ""}`} role="group" aria-label="Diagram. The arrow keys go through the numbers, and Enter keeps one open." tabIndex={0}
      onPointerMove={point} onPointerDown={point} onClick={(e) => point(e, true)} onPointerLeave={(e) => e.pointerType === "mouse" && !kept && setAt(-1)}
      onKeyDown={press} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setAt(-1)}>
      <svg role="img" aria-label={label} viewBox={`0 0 ${width} ${height}`} fontFamily={FONT} className="block w-full">
        {body}
        {spot && (spot.row && spot.area ? <rect x={1} y={spot.area.y + 1} width={spot.area.w - 2} height={spot.area.h - 2} rx={6} fill="none" stroke="var(--ink)" strokeWidth={2} /> : <circle cx={spot.x} cy={spot.y} r={11} fill="none" stroke="var(--ink)" strokeWidth={2} />)}
      </svg>
      {/* The mouse does not take the focus from the diagram, because the box closes without it. */}
      <div className={spot ? `panel absolute z-20 w-max cursor-default px-3 py-2 text-[13px] shadow-lg ${kept ? "" : "pointer-events-none"}` : "sr-only"}
        onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.preventDefault()} onClick={(e) => e.stopPropagation()}
        style={spot && { maxWidth: Math.min(280, width), left: Math.max(0, Math.min(spot.x - 90, width - 280)), ...(spot.y > 130 ? { bottom: height - spot.y + 16 } : { top: spot.y + 16 }) }}>
        <div role="status">
          {spot && <><strong className="block text-[14px]">{kept && spot.id ? <NameLink kind={kind} id={spot.id} className="underline">{spot.name}</NameLink> : spot.name}</strong>
            {spot.text.map((t) => <span key={t} className="block text-soft">{t}</span>)}</>}
        </div>
        {kept && spot?.game && <GameLink id={spot.game} className="mt-1.5 inline-block font-semibold text-accent after:hidden">See the game</GameLink>}
        {kept && spot?.id && !spot.game && onMark && !known.includes(spot.id) && (
          <button className="control mt-2 h-9! w-full" onClick={() => { place.current!.focus(); onMark(spot.id!) }}>Point out</button>
        )}
      </div>
    </div>
  )
}
