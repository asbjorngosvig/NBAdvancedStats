import { useEffect, useId, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { useApi, type Kind } from "../lib/api"
import { usePeriod } from "../lib/period"
import { TeamMark } from "./TeamMark"

type Found = { id: number; name: string; team: string | null; position?: string | null; nickname?: boolean }
type Answer = { players: Found[]; teams: Found[] }

/** Goes to the page of what is found, or with `onPick` hands it over instead. `kind` limits it to players or teams.
 *  `chosen` is the name that is replaced by the one who is picked, and stands in the box until someone types. */
export function Search({ big = false, kind, label = "Search for a player or team", onPick, exclude = [], chosen: current }: {
  big?: boolean; kind?: Kind; label?: string; onPick?: (id: number) => void; exclude?: number[]; chosen?: string
}) {
  const list = useId()
  const [text, setText] = useState("")
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const hurried = useRef(false) // Enter was pressed before the answer was there
  const navigate = useNavigate()
  // First those of the season that is chosen on the page. If there is nobody, the main search tries this season.
  const period = usePeriod(), address = `/search?q=${encodeURIComponent(query)}&limit=6`
  const chosen = useApi<Answer>(query ? period.path(address) : null)
  const nobody = chosen.error || (chosen.data && !chosen.data.teams.length && !chosen.data.players.length)
  const other = useApi<Answer>(query && nobody && period.earlier && !onPick ? address : null)
  const data = nobody && period.earlier && !onPick ? other.data : chosen.data
  const season = !other.data && period.value ? `?season=${encodeURIComponent(period.value)}` : ""
  const found = data ? [...(kind === "players" ? [] : data.teams.map((t) => ({ ...t, to: `/teams/${t.id}${season}` }))),
    ...(kind === "teams" ? [] : data.players.map((p) => ({ ...p, to: `/players/${p.id}${season}` })))] : []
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
    setText("")
    setQuery("")
    if (current) setOpen(false) // so that the new name can be seen
    if (onPick) return onPick(found.id) // and the next one can be typed at once
    navigate(found.to)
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
      <input ref={input} type="search" role="combobox" aria-label={current ? `${label}: ${current}` : label} aria-expanded={shown}
        aria-controls={list} aria-activedescendant={shown && results[active] ? `${list}-${active}` : undefined}
        placeholder={current ? (open ? "Type a name" : current) : onPick ? label : "Search player or team"} onClick={() => setOpen(true)} value={text} onChange={(e) => { hurried.current = false; setOpen(true); setText(e.target.value) }}
        className={`control w-full text-ellipsis ${current && !open ? "pr-8! font-bold! placeholder:text-ink placeholder:opacity-100" : "placeholder:text-soft"} ${big ? "h-13! border-line! px-5! text-[17px]" : "h-9!"}`}
        onKeyDown={(e) => {
          if (e.key === "Enter") enter()
          if (e.key === "Escape") { hurried.current = false; setText(""); input.current?.blur() }
          const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
          if (step && results.length) { e.preventDefault(); setActive((active + step + results.length) % results.length) }
        }} />
      {current && !open && <svg viewBox="0 0 12 12" aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-3 -translate-y-1/2" fill="none" stroke="currentColor" strokeWidth="2"><path d="m2 4 4 4 4-4" /></svg>}
      {shown && (
        <ul id={list} role="listbox" className="panel absolute inset-x-0 z-40 mt-1 overflow-hidden py-1 shadow-xl">
          {results.map((r, i) => (
            <li key={r.to} id={`${list}-${i}`} role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => { e.preventDefault(); go(r) }}
              className={`group flex cursor-pointer items-center justify-between gap-3 px-3 py-2 ${i === active ? "bg-raised" : ""}`}>
              <span className="truncate font-bold group-hover:underline">{r.name}</span>
              <span className="flex shrink-0 gap-2 text-soft">{r.position}<TeamMark letters team={r.team} className="text-ink" /></span>
            </li>
          ))}
          {!results.length && <li className="px-3 py-2 text-soft">{found.length ? "Already added" : <>No {kind === "players" ? "player" : kind === "teams" ? "team" : "player or team"} called “{query}”{onPick && period.earlier && ` in ${period.value}`}</>}</li>}
        </ul>
      )}
    </div>
  )
}
