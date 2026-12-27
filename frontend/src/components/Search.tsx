import { useEffect, useId, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { useApi, type Kind } from "../lib/api"
import { TeamMark } from "./TeamMark"

type Found = { id: number; name: string; team: string | null; position?: string | null; nickname?: boolean }

/** Goes to the page of what is found, or with `onPick` hands it over instead. `kind` limits it to players or teams. */
export function Search({ big = false, kind, label = "Search for a player or team", onPick, exclude = [] }: {
  big?: boolean; kind?: Kind; label?: string; onPick?: (id: number) => void; exclude?: number[]
}) {
  const list = useId()
  const [text, setText] = useState("")
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const hurried = useRef(false) // Enter was pressed before the answer was there
  const navigate = useNavigate()
  const { data } = useApi<{ players: Found[]; teams: Found[] }>(query ? `/search?q=${encodeURIComponent(query)}&limit=6` : null)
  const found = data ? [...(kind === "players" ? [] : data.teams.map((t) => ({ ...t, to: `/teams/${t.id}` }))),
    ...(kind === "teams" ? [] : data.players.map((p) => ({ ...p, to: `/players/${p.id}` })))] : []
  // Teams come first, but not before a player who is called exactly this.
  const results = found.filter((r) => !exclude.includes(r.id)).sort((a, b) => Number(!!b.nickname) - Number(!!a.nickname))

  useEffect(() => {
    const timer = setTimeout(() => { setQuery(text.trim().slice(0, 50)); setActive(0) }, 150)
    return () => clearTimeout(timer)
  }, [text])
  useEffect(() => {
    if (onPick) return // the shortcuts belong to the main search
    const focus = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, select, textarea")
      if ((e.key === "/" && !typing) || (e.key === "k" && (e.ctrlKey || e.metaKey))) { e.preventDefault(); input.current?.focus() }
    }
    window.addEventListener("keydown", focus)
    return () => window.removeEventListener("keydown", focus)
  }, [onPick])

  const go = (found?: (typeof results)[number]) => {
    if (!found) return
    if (onPick) onPick(found.id); else navigate(found.to)
    setText("")
    setQuery("")
    input.current?.blur()
  }
  const wanted = text.trim().slice(0, 50), ready = !!data && query === wanted
  const enter = () => {
    if (ready) go(results[active])
    else if (wanted) { hurried.current = true; setQuery(wanted); setActive(0) }
  }
  useEffect(() => {
    if (!hurried.current || !ready) return
    hurried.current = false
    go(results[0])
  })
  const shown = open && !!query && !!data
  return (
    <div className="relative w-full min-w-0 text-left" onFocus={() => setOpen(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <input ref={input} type="search" role="combobox" aria-label={label} aria-expanded={shown}
        aria-controls={list} aria-activedescendant={shown && results[active] ? `${list}-${active}` : undefined}
        placeholder={onPick ? label : "Search player or team"} value={text} onChange={(e) => { hurried.current = false; setText(e.target.value) }}
        className={`control w-full ${onPick ? "" : "pr-16!"} placeholder:text-soft ${big ? "h-13! border-line! px-5! text-[17px]" : "h-9!"}`}
        onKeyDown={(e) => {
          if (e.key === "Enter") enter()
          if (e.key === "Escape") { hurried.current = false; setText(""); input.current?.blur() }
          const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
          if (step && results.length) { e.preventDefault(); setActive((active + step + results.length) % results.length) }
        }} />
      {!onPick && <kbd aria-hidden className={`pointer-events-none absolute right-3 rounded bg-ground px-1.5 py-0.5 text-[11px] text-soft max-sm:hidden ${big ? "top-4" : "top-2"}`}>Ctrl+K</kbd>}
      {shown && (
        <ul id={list} role="listbox" className="panel absolute inset-x-0 z-40 mt-1 overflow-hidden py-1 shadow-xl">
          {results.map((r, i) => (
            <li key={r.to} id={`${list}-${i}`} role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => { e.preventDefault(); go(r) }}
              className={`group flex cursor-pointer items-center justify-between gap-3 px-3 py-2 ${i === active ? "bg-raised" : ""}`}>
              <span className="truncate font-semibold group-hover:underline">{r.name}</span>
              <span className="flex shrink-0 gap-2 text-soft">{r.position}<TeamMark team={r.team} className="text-ink" /></span>
            </li>
          ))}
          {!results.length && <li className="px-3 py-2 text-soft">{found.length ? "Already added" : <>No {kind === "players" ? "player" : kind === "teams" ? "team" : "player or team"} called “{query}”</>}</li>}
        </ul>
      )}
    </div>
  )
}
