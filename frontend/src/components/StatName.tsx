import { useEffect, useId, useRef } from "react"
import { showStat, useIsShown, type About } from "../lib/explain"

/** The name of a stat as a button that explains it. With `cover` it can be pressed anywhere in the box around it, which must be `relative`. */
export function StatName({ label, about, cover = false, className = "" }: { label: string; about: About; cover?: boolean; className?: string }) {
  const id = useId(), open = useIsShown(id)
  const name = about.name.toLowerCase().startsWith(label.toLowerCase()) ? about.name : `${label}, ${about.name}`
  return (
    <button type="button" data-stat-name data-cover={cover || undefined} aria-haspopup="dialog" aria-expanded={open} aria-label={name} onClick={(e) => showStat(about, e.currentTarget, id)}
      className={`[letter-spacing:inherit] [text-align:inherit] [text-transform:inherit] hover:text-accent aria-expanded:text-accent ${cover ? "after:absolute after:inset-0" : ""} ${className}`}>{label}</button>
  )
}

/** For the box around a name with `cover`, where the parts that can be selected are `relative` and so above the cover. A press on them opens the explanation too, but not dragging or a double press, which select. */
let from = { x: 0, y: 0 }
export const pressable = {
  onMouseDown: (e: React.MouseEvent) => { from = { x: e.clientX, y: e.clientY } },
  onClick: (e: React.MouseEvent<HTMLElement>) => {
    if ((e.target as Element).closest("a, button") || e.detail > 1 || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 4) return
    e.currentTarget.querySelector<HTMLElement>("[data-cover]")?.click()
  },
}

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

/** Makes the names of stats in an element one stop for the Tab key. The arrows, Home and End go through them. */
export function useStatGroup<T extends HTMLElement>() {
  const ref = useRef<T>(null), last = useRef<HTMLElement>(null)
  const all = () => [...(ref.current?.querySelectorAll<HTMLElement>("[data-stat-name]") ?? [])]
  const choose = (one?: HTMLElement) => all().forEach((e, _, names) => { e.tabIndex = e === (one && names.includes(one) ? one : names[0]) ? 0 : -1 })
  useEffect(() => choose(last.current ?? undefined)) // the names can change with every render
  return {
    ref,
    onFocus: (e: React.FocusEvent) => { if (e.target instanceof HTMLElement && "statName" in e.target.dataset) choose(last.current = e.target) },
    onKeyDown: (e: React.KeyboardEvent) => {
      const names = all(), at = names.indexOf(e.target as HTMLElement)
      const to = e.key === "Home" ? 0 : e.key === "End" ? names.length - 1 : STEP[e.key] ? at + STEP[e.key] : -1
      if (at < 0 || !names[to] || e.ctrlKey || e.altKey || e.metaKey) return
      e.preventDefault()
      names[to].focus()
    },
  }
}
