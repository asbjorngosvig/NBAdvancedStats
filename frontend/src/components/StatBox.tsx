import { useEffect, useLayoutEffect, useRef } from "react"
import { createPortal } from "react-dom"
import { Link, useLocation } from "react-router"
import { useApi } from "../lib/api"
import { hideStat, useShown, type Shown, type Subject } from "../lib/explain"
import { format, ordinal, unit, type Format } from "../lib/format"
import { usePeriod } from "../lib/period"

/** Everyone who is ranked with their number, the best first. */
export type Spread = { average: number | null; ranked: [id: number, value: number][] }

const EDGE = 12, FAR = 60 // pixels: to the edge of the screen, and how far the page can be scrolled before the box closes
const isNumber = (value: unknown): value is number => typeof value === "number"
const shownAs = (value: unknown, as: Format) => format(value, as) + (isNumber(value) ? unit(as) : "")
const colorOf = (i: number, all: number) => (all > 1 ? `var(--series-${i + 1})` : "var(--accent)")

/** "6th of 30". Nothing while it is not known yet. */
function placeIn({ id, value, place }: Subject, spread?: Spread) {
  if (!isNumber(value)) return ""
  const own = spread?.ranked.find(([other]) => other === id)
  const rank = place ? place.rank : own && spread!.ranked.findIndex(([, v]) => v === own[1]) + 1
  if (rank) return `${ordinal(rank)} of ${place?.of ?? spread!.ranked.length}`
  return place || spread ? "Not ranked" : ""
}

/** Everyone in the league as a dot, the best to the right, with a line at the average. */
function Dots({ ranked, average, subjects }: { ranked: Spread["ranked"]; average: number; subjects: Subject[] }) {
  const best = ranked[0][1], worst = ranked[ranked.length - 1][1]
  const at = (value: number) => `${Math.min(1, Math.max(0, (value - worst) / (best - worst))) * 100}%`
  return (
    <div className="px-1.5" aria-hidden>
      <svg className="block h-5 w-full overflow-visible">
        {ranked.map(([id, value]) => <circle key={id} cx={at(value)} cy="10" r="3.5" fill="var(--bar)" opacity={ranked.length > 60 ? 0.22 : 0.5} />)}
        <line x1={at(average)} x2={at(average)} y1="0" y2="20" stroke="var(--ink)" strokeWidth="2" data-average />
        {subjects.map((s, i) => isNumber(s.value) && <circle key={s.id} data-marked cx={at(s.value)} cy="10" r="6" fill={colorOf(i, subjects.length)} stroke="var(--surface)" strokeWidth="2" />)}
      </svg>
    </div>
  )
}

function Worth({ about: { league, format: as = "one", subjects = [] } }: { about: Shown["about"] }) {
  const { path } = usePeriod()
  const { data, error } = useApi<Spread>(league ? path(`/spread/${league.kind}?stat=${league.stat}&group=${league.group}`) : null)
  const several = subjects.length > 1, ranked = data?.ranked ?? [], average = data?.average
  const spread = ranked.length > 1 && average != null
  return (
    <>
      {several ? (
        <ul className="mt-3 flex flex-col gap-1.5">
          {subjects.map((s, i) => (
            <li key={s.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto_84px] items-baseline gap-2">
              <span aria-hidden className="size-2.5 rounded-full" style={{ background: colorOf(i, subjects.length) }} />
              <span className="truncate">{s.name}</span> <strong className="text-[17px] leading-none tabular-nums">{shownAs(s.value, as)}</strong>
              {" "}<span className="text-right text-[13px] text-soft tabular-nums">{placeIn(s, data)}</span>
            </li>
          ))}
        </ul>
      ) : subjects.map((s) => (
        <p key={s.id} className="mt-3 flex items-baseline gap-2.5">
          <strong className="text-[28px] leading-none tabular-nums">{shownAs(s.value, as)}</strong> <span className="text-soft">{placeIn(s, data)}</span>
        </p>
      ))}
      {/* As high while it is loading, so that the box does not jump. */}
      {league && !error && (!data || spread) && (
        <div className="mt-3 min-h-[68px]">
          {spread && <>
            {ranked[0][1] !== ranked[ranked.length - 1][1] && <>
              <Dots ranked={ranked} average={average} subjects={subjects} />
              <p aria-hidden className="mt-0.5 flex justify-between text-[12px] text-soft tabular-nums"><span>{shownAs(ranked[ranked.length - 1][1], as)}</span><span>{shownAs(ranked[0][1], as)}</span></p>
            </>}
            <p className="mt-1">{league.kind === "teams" ? "League average" : "Average of ranked players"} <strong className="tabular-nums">{shownAs(average, as)}</strong></p>
          </>}
        </div>
      )}
    </>
  )
}

function Box({ shown }: { shown: Shown }) {
  const { about, anchor } = shown, box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    // Beside everything that can be pressed, so that the number stays in view.
    const pressable = (anchor.dataset.cover && anchor.offsetParent) || anchor
    const element = box.current!, start = pressable.getBoundingClientRect()
    const put = () => {
      const from = pressable.getBoundingClientRect(), { clientWidth: width, clientHeight: height } = document.documentElement
      const own = element.getBoundingClientRect(), below = from.bottom + 8, above = from.top - 8 - own.height
      const top = below + own.height <= height - EDGE || above < EDGE ? Math.min(below, height - EDGE - own.height) : above
      element.style.left = `${Math.max(EDGE, Math.min(from.left, width - EDGE - own.width))}px`
      element.style.top = `${Math.max(EDGE, top)}px`
    }
    // The names above a table stay in place while its rows scroll, so how far it was scrolled counts too.
    const around = new Map<Element, [number, number]>()
    for (let e: Element | null = anchor; e; e = e.parentElement) around.set(e, [e.scrollTop, e.scrollLeft])
    const scrolled = (e: Event) => {
      if (e.target instanceof Node && element.contains(e.target)) return
      const from = e.target instanceof Element && around.get(e.target)
      if (from && Math.hypot(e.target.scrollTop - from[0], e.target.scrollLeft - from[1]) > FAR) return hideStat()
      const now = pressable.getBoundingClientRect()
      if (!anchor.isConnected || Math.hypot(now.top - start.top, now.left - start.left) > FAR) hideStat()
      else put()
    }
    const pressed = (e: Event) => { if (![element, pressable].some((own) => own.contains(e.target as Node))) hideStat() }
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") hideStat() }
    put()
    element.focus({ preventScroll: true })
    const sizes = new ResizeObserver(put) // the league comes later
    sizes.observe(element)
    window.addEventListener("resize", put)
    window.addEventListener("scroll", scrolled, { capture: true, passive: true })
    window.addEventListener("pointerdown", pressed, true)
    window.addEventListener("keydown", key)
    return () => {
      sizes.disconnect()
      window.removeEventListener("resize", put)
      window.removeEventListener("scroll", scrolled, true)
      window.removeEventListener("pointerdown", pressed, true)
      window.removeEventListener("keydown", key)
    }
  }, [anchor])
  /** The box is at the end of the page, so the Tab key goes back to where it was opened instead of out of the page. */
  const tab = (e: React.KeyboardEvent) => {
    if (e.key !== "Tab") return
    const link = box.current!.querySelector("a")
    if (!e.shiftKey && link && e.target !== link) return
    e.preventDefault()
    hideStat()
  }
  return (
    <div ref={box} role="dialog" aria-label={about.name} aria-describedby={about.text ? "stat-text" : undefined} tabIndex={-1} onKeyDown={tab}
      className="panel fixed z-50 max-h-[calc(100dvh-24px)] w-[min(330px,calc(100vw-24px))] overflow-y-auto p-4 text-left shadow-xl outline-none">
      <h2>{about.name}</h2>
      {about.text && <p id="stat-text" className="mt-1 text-soft">{about.text}</p>}
      <Worth about={about} />
      {about.entry && <p className="mt-3"><Link to={`/glossary#${encodeURIComponent(about.entry)}`} className="text-[13px] text-soft underline hover:text-ink">See the glossary</Link></p>}
    </div>
  )
}

/** The one small box that explains a stat, wherever it was opened. It closes when another page or view is opened. */
export function StatBox() {
  const shown = useShown(), { pathname, search } = useLocation()
  useEffect(() => () => hideStat(false), [pathname, search])
  return shown && createPortal(<Box key={shown.about.name} shown={shown} />, document.body)
}
