import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"

const GAP = 12
const at = (name: string) => document.getElementById(name.toLowerCase().replaceAll(" ", "-"))
const atEnd = () => window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2

/** A part of a page that the bar can scroll to, below the bar itself. */
export const Section = ({ id, children }: { id: string; children: ReactNode }) => <div id={id} tabIndex={-1} className="scroll-mt-15 outline-none">{children}</div>

/** Buttons that scroll to the sections of a page, which have the same ids: "Game log" is "game-log". It stays at the top
 *  of the screen, and marks the section that is being read. At the end of the page several short sections can be in view:
 *  then it is the one whose button was pressed, or else the last. */
export function SectionBar({ names }: { names: string[] }) {
  const [here, setHere] = useState(names[0])
  const asked = useRef<string>(undefined), key = names.join()
  const look = useCallback(() => {
    const all = key.split(",")
    const passed = all.filter((n) => { const e = at(n); return e && e.getBoundingClientRect().top <= parseFloat(getComputedStyle(e).scrollMarginTop || "0") + GAP })
    setHere(atEnd() ? all.find((n) => n === asked.current) ?? all[all.length - 1] : passed[passed.length - 1] ?? all[0])
  }, [key])
  useEffect(() => {
    const stopped = () => { if (!atEnd()) asked.current = undefined }
    window.addEventListener("scroll", look, { passive: true })
    window.addEventListener("scrollend", stopped)
    return () => { window.removeEventListener("scroll", look); window.removeEventListener("scrollend", stopped) }
  }, [look])
  const go = (name: string) => {
    const section = at(name), calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    section?.scrollIntoView({ behavior: calm ? "auto" : "smooth" })
    section?.focus({ preventScroll: true }) // so that the Tab key goes on from there
    asked.current = name
    look() // nothing scrolls when the page is at its end already
  }
  const marked = names.includes(here) ? here : names[0] // a section can disappear when another season is chosen
  return (
    <nav aria-label="On this page" className="panel sticky top-0 z-30 mb-4 flex gap-6 overflow-x-auto px-4 [scrollbar-width:none]">
      {names.map((n) => <button key={n} className="tab" aria-current={n === marked ? "location" : undefined} onClick={() => go(n)}>{n}</button>)}
    </nav>
  )
}
