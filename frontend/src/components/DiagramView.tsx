import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { FONT, type Draw } from "./Diagrams"

const REACH = 40 // how close to something the mouse must be

/** A diagram as wide as its place, with what is under the mouse, a finger or, with the arrow keys, the keyboard. */
export function DiagramView({ draw, label }: { draw: Draw; label: string }) {
  const place = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(800)
  // What is marked belongs to one drawing, so it is gone when there is a new one.
  const [marked, setMarked] = useState({ draw, at: -1 }), at = marked.draw === draw ? marked.at : -1
  const setAt = (at: number) => setMarked({ draw, at })
  useEffect(() => {
    const element = place.current!
    const measure = () => element.clientWidth && setWidth(Math.round(element.clientWidth))
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(element)
    return () => watch.disconnect()
  }, [])
  const { height, body, spots } = draw(width), spot = spots[at]

  const point = (e: PointerEvent) => {
    const box = place.current!.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top
    let best = -1, least = REACH
    spots.forEach((s, i) => { const far = Math.hypot(s.x - x, s.y - y); if (far <= least) { best = i; least = far } })
    setAt(best)
  }
  const press = (e: KeyboardEvent) => {
    if (e.key === "Escape") setAt(-1)
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!step || !spots.length) return
    e.preventDefault()
    setAt(at < 0 ? (step > 0 ? 0 : spots.length - 1) : (at + step + spots.length) % spots.length)
  }
  return (
    <div ref={place} className="relative" role="group" aria-label="Diagram. The arrow keys go through the numbers." tabIndex={0}
      onPointerMove={point} onPointerDown={point} onPointerLeave={(e) => e.pointerType === "mouse" && setAt(-1)} onKeyDown={press} onBlur={() => setAt(-1)}>
      <svg role="img" aria-label={label} viewBox={`0 0 ${width} ${height}`} fontFamily={FONT} className="block w-full">
        {body}
        {spot && <circle cx={spot.x} cy={spot.y} r={11} fill="none" stroke="var(--ink)" strokeWidth={2} />}
      </svg>
      <div role="status" className={spot ? "panel pointer-events-none absolute z-20 w-max px-3 py-2 text-[13px] shadow-lg" : "sr-only"}
        style={spot && { maxWidth: Math.min(280, width), left: Math.max(0, Math.min(spot.x - 90, width - 280)), ...(spot.y > 110 ? { bottom: height - spot.y + 16 } : { top: spot.y + 16 }) }}>
        {spot && <><strong className="block text-[14px]">{spot.name}</strong>{spot.text.map((t) => <span key={t} className="block text-soft">{t}</span>)}</>}
      </div>
    </div>
  )
}
