import { useEffect, useMemo, useState } from "react"
import { useSearchParams } from "react-router"
import { Failed, Loading, usePageTitle } from "../components/Page"
import { join, StatsTable } from "../components/StatsTable"
import { useApi, useApiAll, type Kind, type Season, type Table } from "../lib/api"
import { showMoment } from "../lib/dates"
import { CATEGORIES, columnsOf, groupsNeeded, MODES, MODES_FOR, type Mode } from "../lib/stats"

function Choices<T extends string>({ label, options, value, onChange }: {
  label: string; options: [T, string][]; value: T; onChange: (v: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex h-[34px] overflow-hidden rounded-md border border-line bg-surface">
      {options.map(([id, name]) => (
        <button key={id} aria-pressed={id === value} onClick={() => onChange(id)}
          className={`px-3 whitespace-nowrap -outline-offset-2 ${id === value ? "bg-raised font-semibold" : "text-soft hover:text-ink"}`}>
          {name}
        </button>
      ))}
    </div>
  )
}

export function StatsPage({ kind }: { kind: Kind }) {
  const isPlayers = kind === "players"
  usePageTitle(isPlayers ? "Player stats" : "Team stats")
  const [params, setParams] = useSearchParams()
  const [name, setName] = useState("")
  const [numbers, setNumbers] = useState(false)

  // Everything that changes the table is in the address, so a view can be shared.
  const category = CATEGORIES[kind].find((c) => c.id === params.get("view")) ?? CATEGORIES[kind][0]
  const mode = MODES_FOR[kind].find((m) => m === params.get("mode")) ?? "game"
  const team = params.get("team") ?? "", position = params.get("position") ?? "", everyone = params.get("all") === "1"
  const sorted = columnsOf(category).find((c) => c.stat === params.get("sort")) ?? columnsOf(category).find((c) => c.stat === category.sort)!
  const order = params.get("order")
  const sorting = [{ id: sorted.stat, desc: order ? order === "desc" : !sorted.low }]
  const set = (changes: Record<string, string | null>) => setParams((old) => {
    for (const [k, v] of Object.entries(changes)) if (v) old.set(k, v); else old.delete(k)
    return old
  }, { replace: true })

  const filters = new URLSearchParams({ percentiles: "true" })
  if (isPlayers && !everyone) filters.set("qualified", "true")
  if (/^\d+$/.test(team)) filters.set("team_id", team)
  if (/^[GFC]$/.test(position)) filters.set("position", position)
  const { data, error, loading, retry } = useApiAll<Table>(
    // "calculated" comes first, because it decides who is in the table.
    Object.entries({ calculated: [] as string[], ...groupsNeeded(category, mode) })
      .map(([group, columns]) => `/${kind}?group=${group}&columns=${columns.join(",")}&${filters}`))
  const teams = useApi<Table>(isPlayers ? "/teams?columns=W" : null)
  const status = useApi<{ seasons: Season[] }>("/status")
  const season = status.data?.seasons.find((s) => s.season === data?.[0].season && s.season_type === data[0].season_type)

  const rows = useMemo(() => {
    if (!data) return []
    const all = join(data[0].rows, data.slice(1).map((t) => t.rows))
    const words = plain(name).split(" ").filter(Boolean)
    return all.filter((r) => words.every((w) => plain(`${r.name} ${r.team}`).includes(w)))
  }, [data, name])
  useEffect(() => setName(""), [kind])

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <h1>{isPlayers ? "Player stats" : "Team stats"}</h1>
        {season && <p className="text-soft">
          {season.season} {season.season_type.toLowerCase()}, {season.games} games. Updated {showMoment(season.updated_at)}
        </p>}
      </div>
      <div role="tablist" aria-label="Category" className="mb-3 flex gap-5 overflow-x-auto overflow-y-hidden border-b border-line">
        {CATEGORIES[kind].map((c) => (
          <button key={c.id} role="tab" aria-selected={c === category} onClick={() => set({ view: c.id, sort: null, order: null })}
            className={`border-b-2 py-2 text-[15px] font-semibold whitespace-nowrap ${c === category ? "border-hot" : "border-transparent text-soft hover:text-ink"}`}>
            {c.name}
          </button>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input className="control w-44 placeholder:text-soft" type="search" value={name} onChange={(e) => setName(e.target.value)}
          placeholder={isPlayers ? "Filter by name" : "Filter by team"} aria-label={isPlayers ? "Filter by name" : "Filter by team"} />
        <Choices<Mode> label="Box score numbers" options={MODES_FOR[kind].map((m) => [m, MODES[m].label])} value={mode}
          onChange={(m) => set({ mode: m === "game" ? null : m })} />
        {isPlayers && <>
          <Choices label="Position" options={[["", "All"], ["G", "G"], ["F", "F"], ["C", "C"]]} value={position}
            onChange={(p) => set({ position: p || null })} />
          <select className="control" aria-label="Team" value={team} onChange={(e) => set({ team: e.target.value || null })}>
            <option value="">All teams</option>
            {teams.data?.rows.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <label className="flex items-center gap-2 px-1" title="Regulars average at least 10 minutes per team game. Only they get percentiles.">
            <input type="checkbox" className="size-4 accent-(--hot)" checked={!everyone} onChange={(e) => set({ all: e.target.checked ? null : "1" })} />
            Regulars only
          </label>
        </>}
        <label className="flex items-center gap-2 px-1">
          <input type="checkbox" className="size-4 accent-(--hot)" checked={numbers} onChange={(e) => setNumbers(e.target.checked)} />
          Show percentiles
        </label>
        <Legend />
      </div>
      {error ? <Failed error={error} retry={retry} missing="There are no stats for this part of the season yet." />
        : !data || (loading && !rows.length && !name) ? <Loading />
        : <div className={loading ? "opacity-60" : ""} aria-busy={loading}>
            <StatsTable key={kind} kind={kind} rows={rows} category={category} mode={mode} sorting={sorting} colors numbers={numbers}
              onSort={([s]) => set({ sort: s.id, order: s.desc ? "desc" : "asc" })} />
          </div>}
    </>
  )
}

const plain = (text: string) => text.toLowerCase().normalize("NFKD").replace(/đ/g, "d").replace(/[^a-z0-9 ]/g, "")

function Legend() {
  return (
    <span className="ml-auto flex items-center gap-2 text-[13px] text-soft">
      Weaker
      <span aria-hidden className="h-2.5 w-28 rounded-sm" style={{ background:
        "linear-gradient(90deg, color-mix(in oklab, var(--cold) 60%, var(--ground)), var(--raised), color-mix(in oklab, var(--hot) 60%, var(--ground)))" }} />
      Stronger than others
    </span>
  )
}
