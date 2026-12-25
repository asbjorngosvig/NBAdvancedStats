import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { useApi } from "../lib/api"
import { TeamMark } from "./TeamMark"

type Found = { id: number; name: string; team: string | null; position?: string | null }

export function Search({ big = false }: { big?: boolean }) {
  const [text, setText] = useState("")
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()
  const { data } = useApi<{ players: Found[]; teams: Found[] }>(query ? `/search?q=${encodeURIComponent(query)}&limit=6` : null)
  const results = data ? [...data.teams.map((t) => ({ ...t, to: `/teams/${t.id}` })),
    ...data.players.map((p) => ({ ...p, to: `/players/${p.id}` }))] : []

  useEffect(() => {
    const timer = setTimeout(() => { setQuery(text.trim().slice(0, 50)); setActive(0) }, 150)
    return () => clearTimeout(timer)
  }, [text])
  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, select, textarea")
      if ((e.key === "/" && !typing) || (e.key === "k" && (e.ctrlKey || e.metaKey))) { e.preventDefault(); input.current?.focus() }
    }
    window.addEventListener("keydown", focus)
    return () => window.removeEventListener("keydown", focus)
  }, [])

  const go = (to?: string) => {
    if (!to) return
    navigate(to)
    setText("")
    setQuery("")
    input.current?.blur()
  }
  const shown = open && !!query && !!data
  return (
    <div className="relative w-full min-w-0 text-left" onFocus={() => setOpen(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <input ref={input} type="search" role="combobox" aria-label="Search for a player or team" aria-expanded={shown}
        aria-controls="found" aria-activedescendant={shown && results[active] ? `found-${active}` : undefined}
        placeholder="Search player or team" value={text} onChange={(e) => setText(e.target.value)}
        className={`control w-full pr-16! placeholder:text-soft ${big ? "h-13! border-line! px-5! text-[17px]" : "h-9!"}`}
        onKeyDown={(e) => {
          if (e.key === "Enter") go(results[active]?.to)
          if (e.key === "Escape") { setText(""); input.current?.blur() }
          const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
          if (step && results.length) { e.preventDefault(); setActive((active + step + results.length) % results.length) }
        }} />
      <kbd aria-hidden className={`pointer-events-none absolute right-3 rounded bg-ground px-1.5 py-0.5 text-[11px] text-soft max-sm:hidden ${big ? "top-4" : "top-2"}`}>Ctrl+K</kbd>
      {shown && (
        <ul id="found" role="listbox" className="panel absolute inset-x-0 z-40 mt-1 overflow-hidden py-1 shadow-xl">
          {results.map((r, i) => (
            <li key={r.to} id={`found-${i}`} role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => { e.preventDefault(); go(r.to) }}
              className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-2 ${i === active ? "bg-raised" : ""}`}>
              <span className="truncate font-semibold">{r.name}</span>
              <span className="flex shrink-0 gap-2 text-soft">{r.position}<TeamMark team={r.team} className="text-ink" /></span>
            </li>
          ))}
          {!results.length && <li className="px-3 py-2 text-soft">No player or team called “{query}”</li>}
        </ul>
      )}
    </div>
  )
}
