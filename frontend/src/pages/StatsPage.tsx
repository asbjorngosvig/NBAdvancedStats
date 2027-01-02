import { useEffect, useMemo, useState } from "react"
import { Link } from "react-router"
import { AgeChoice } from "../components/AgeChoice"
import { AwardsToggle } from "../components/AwardsToggle"
import { Choices } from "../components/Choices"
import { PeriodChoice } from "../components/PeriodChoice"
import { Failed, Loading, PageHead, usePageTitle } from "../components/Page"
import { join, StatsTable } from "../components/StatsTable"
import { NameLink } from "../components/Names"
import { Tabs } from "../components/Tabs"
import { TeamMark } from "../components/TeamMark"
import { useApi, useApiAll, type Kind, type StandingRow, type Table } from "../lib/api"
import { useAddress } from "../lib/address"
import { usePeriod, withColumns } from "../lib/period"
import { RATING } from "../lib/tiers"
import { format, unit } from "../lib/format"
import { columnFor } from "../lib/leaders"
import { plain } from "../lib/plain"
import { DIRECTORY } from "../lib/searchPages"
import { CATEGORIES, columnsOf, formatOf, groupsNeeded, MODES, MODES_FOR, statName, type Mode } from "../lib/stats"

export function StatsPage({ kind }: { kind: Kind }) {
  const isPlayers = kind === "players"
  const period = usePeriod(), { complete, last10 } = period
  usePageTitle(period.title(isPlayers ? "Player stats" : "Team stats"))
  const [params, set] = useAddress((p) => setName(p.get("q") ?? ""))
  const [name, setName] = useState(params.get("q") ?? "")
  const [open, setOpen] = useState(false) // only small screens hide the filters

  // Everything that changes the table is in the address, so a view can be shared.
  const chosen = CATEGORIES[kind].find((c) => c.id === params.get("view")) ?? CATEGORIES[kind][0]
  // Only the stats that exist for these games. What they are follows from complete and last10.
  const category = useMemo(() => (complete ? chosen : withColumns(chosen, (c) => period.has(kind, c))), [chosen, kind, complete, last10])
  const rated = period.has(kind, columnFor(kind, "overview", RATING))
  const mode = MODES_FOR[kind].find((m) => m === params.get("mode")) ?? "game"
  const team = params.get("team") ?? "", position = params.get("position") ?? "", everyone = params.get("all") === "1", numbers = params.get("percentiles") === "1"
  // These need the game logs, standings and ages, which only this season has.
  const thisSeason = isPlayers && (complete || last10), awards = thisSeason && params.get("awards") === "1"
  const standings = useApi<{ rows: StandingRow[] }>(thisSeason ? (last10 ? "/standings" : period.path("/standings")) : null)
  const conferenceOf = new Map(standings.data?.rows.map((t) => [String(t.id), t.conference]))
  const hasConferences = thisSeason && !standings.error && (!standings.data || conferenceOf.size > 0)
  const wanted = hasConferences && /^(East|West)$/.test(params.get("conference") ?? "") ? params.get("conference")! : ""
  // An address can have a team and the other conference. The team says more, so it wins.
  const conference = conferenceOf.has(team) && conferenceOf.get(team) !== wanted ? "" : wanted
  const [youngest, oldest] = ["youngest", "oldest"].map((k) => (thisSeason && /^[1-9]\d$/.test(params.get(k) ?? "") ? params.get(k)! : ""))
  const hiding = [team, position, conference, youngest || oldest, awards].filter(Boolean).length
  const active = hiding + Number(everyone)
  const hidden = active + [period.value, mode !== "game", numbers].filter(Boolean).length // what the button on phones covers
  const filtered = isPlayers && (hiding > 0 || !everyone) // also by "Regulars only", which is on to begin with
  const sorted = columnsOf(category).find((c) => c.stat === params.get("sort")) ?? columnsOf(category).find((c) => c.stat === category.sort)
    ?? columnsOf(category).find((c) => c.stat === "PTS") ?? columnsOf(category)[0]
  const order = params.get("order")
  const sorting = [{ id: sorted.stat, desc: order ? order === "desc" : !sorted.low }]
  /** A tab is a step for the back button, unless it is the open one. The search stays with the tab it was typed in. */
  const openTab = (id: string) => {
    set({ q: name.trim() || null })
    set({ view: id, sort: null, order: null }, id !== chosen.id)
  }
  // Browsers limit how often the address may change, so wait until the typing stops.
  useEffect(() => {
    const timer = setTimeout(() => set({ q: name.trim() || null }), 300)
    return () => clearTimeout(timer)
  }, [name, set])

  const filters = new URLSearchParams({ percentiles: "true" })
  if (isPlayers && !everyone) filters.set("qualified", "true")
  if (awards) filters.set("award_eligible_only", "true")
  if (/^\d+$/.test(team)) filters.set("team_id", team)
  if (/^[GFC]$/.test(position)) filters.set("position", position)
  if (conference) filters.set("conference", conference)
  if (youngest) filters.set("min_age", youngest)
  if (oldest) filters.set("max_age", oldest)
  const needed: Record<string, string[]> = groupsNeeded(columnsOf(category), mode)
  const { data, error, loading, retry } = useApiAll<Table>(
    // "calculated" comes first, because it decides who is in the table.
    Object.entries({ calculated: [], ...needed }).map(([group, columns]) => {
      const names = group === "calculated" ? [...new Set([...columns, ...(rated ? [RATING] : [])])] : columns
      return period.path(`/${kind}?group=${group}&columns=${names.join(",")}&${filters}`)
    }))
  const teams = useApi<Table>(isPlayers ? period.path("/teams?columns=W") : null)

  const all = useMemo(() => (data ? join(data[0].rows, data.slice(1).map((t) => t.rows)) : []), [data])
  const exact = useMemo(() => {
    const words = plain(name).split(" ").filter(Boolean)
    if (name.trim() && !words.length) return [] // only signs that no name has
    const teamNames = new Map(teams.data?.rows.map((t) => [t.id, t.name]))
    return all.filter((r) => {
      const text = plain(`${r.name} ${r.team} ${teamNames.get(r.team_id as number) ?? ""}`)
      return words.every((w) => text.includes(w))
    })
  }, [all, name, teams.data])
  // The search also knows nicknames and forgives typing mistakes. Ask it only when the typing has stopped.
  const asked = name.trim(), guess = useApi<Record<Kind, { id: number }[]>>(
    data && plain(asked) && !exact.length && params.get("q") === asked ? period.path(`/search?q=${encodeURIComponent(asked.slice(0, 50))}&limit=20`) : null)
  const rows = useMemo(() => {
    if (!guess.data) return exact
    const ids = guess.data[kind].map((g) => g.id), teamIds = guess.data.teams.map((t) => t.id)
    // Nobody with that name may mean a team: "sixers" among the players.
    return all.filter((r) => ids.length ? ids.includes(r.id) : isPlayers && teamIds.includes(r.team_id as number))
  }, [all, exact, guess.data, kind, isPlayers])
  // Only those who are ranked can be featured, so nobody is the best with a few lucky shots.
  const first = useMemo(() => {
    const stat = statName(sorted, mode), sign = sorting[0].desc ? -1 : 1
    const known = rows.filter((r) => typeof r[stat] === "number" && r.percentiles?.[stat] != null)
    return known.length ? known.reduce((a, b) => (sign * ((b[stat] as number) - (a[stat] as number)) < 0 ? b : a)) : undefined
  }, [rows, sorted, mode, sorting[0].desc])

  return (
    <>
      <PageHead title={isPlayers ? "Player stats" : "Team stats"}
        text={isPlayers && <Link to={DIRECTORY} className="text-accent hover:underline">All current and former players</Link>}
        feature={first && (
          <div title={sorted.title} className="relative text-right max-sm:hidden">
            <span className="caps block">{sorted.plain ? (sorting[0].desc ? "Highest" : "Lowest") : sorting[0].desc === !sorted.low ? "Best in" : "Last in"} {sorted.label}</span>
            <span className="mt-1 flex items-center gap-2.5">
              <TeamMark letters={kind === "players"} team={first.team} id={kind === "teams" ? first.id : first.team_id} />
              <NameLink row kind={kind} id={first.id} className="font-bold">{first.name}</NameLink>
              <strong className="text-[22px] leading-none tabular-nums">{format(first[statName(sorted, mode)], formatOf(sorted, mode))}{unit(sorted.format)}</strong>
            </span>
          </div>
        )}
        tabs={<Tabs label="Category" options={CATEGORIES[kind].map((c) => [c.id, c.name])} value={chosen.id} onChange={openTab} />} />
      <div className="panel overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <input className="control placeholder:text-soft max-sm:min-w-0 max-sm:flex-1 sm:w-44" type="search" value={name} onChange={(e) => setName(e.target.value)}
          placeholder={isPlayers ? "Search player" : "Search team"} aria-label={isPlayers ? "Search player" : "Search team"} />
        <button className="control sm:hidden" aria-expanded={open} aria-controls="filters" onClick={() => setOpen(!open)}>Filters{hidden > 0 && ` (${hidden})`}</button>
        <div id="filters" className={`flex w-full flex-wrap items-center gap-2 sm:contents ${open ? "" : "max-sm:hidden"}`}>
          <div className="sm:-order-1"><PeriodChoice set={set} /></div>
          <Choices<Mode> label="Box score numbers" options={MODES_FOR[kind].map((m) => [m, MODES[m].label])} value={mode}
            onChange={(m) => set({ mode: m === "game" ? null : m })} />
          {isPlayers && <>
          <Choices label="Position" options={[["", "All"], ["G", "G"], ["F", "F"], ["C", "C"]]} value={position}
            onChange={(p) => set({ position: p || null })} />
          {hasConferences && <Choices label="Conference" options={[["", "All"], ["East", "East"], ["West", "West"]]} value={conference}
            onChange={(c) => set({ conference: c || null, ...(c && conferenceOf.has(team) && conferenceOf.get(team) !== c && { team: null }) })} />}
          <select className="control" aria-label="Team" value={team} onChange={(e) => set({ team: e.target.value || null })}>
            <option value="">All teams</option>
            {team && teams.data?.rows.every((t) => String(t.id) !== team) && <option value={team}>Unknown team</option>}
            {teams.data?.rows.filter((t) => !conference || !conferenceOf.size || conferenceOf.get(String(t.id)) === conference).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          {thisSeason && <AgeChoice youngest={youngest} oldest={oldest} set={set} />}
          <label className="flex items-center gap-2 px-1" title="Players who average at least 10 minutes per team game">
            <input type="checkbox" className="size-4 accent-(--accent)" checked={!everyone} onChange={(e) => set({ all: e.target.checked ? null : "1" })} />
            Regulars only
          </label>
          {thisSeason && <AwardsToggle on={awards} change={(value) => set({ awards: value })} />}
          </>}
          <label className="flex items-center gap-2 px-1">
            <input type="checkbox" className="size-4 accent-(--accent)" checked={numbers} onChange={(e) => set({ percentiles: e.target.checked ? "1" : null })} />
            Show percentiles
          </label>
        </div>
        {isPlayers && active > 0 && <button className="px-1 text-soft underline hover:text-ink" onClick={() => set(NO_FILTERS)}>Clear filters</button>}
      </div>
      {error ? <Failed error={error} retry={retry} missing={period.missing("There are no stats for this part of the season yet.")} />
        : !data || (loading && !rows.length && !name) ? <Loading />
        : <div className={loading ? "opacity-60" : ""} aria-busy={loading}>
            <StatsTable key={kind} kind={kind} rows={rows} category={category} mode={mode} sorting={sorting} numbers={numbers} tiers={rated}
              empty={<>
                <p>No {kind} match {name.trim() ? `“${name.trim()}”${filtered ? " with these filters" : ""}` : "these filters"}.</p>
                {/* Someone who is searched for may not be a regular, and then that has to go too. */}
                {filtered && <button className="control mt-3 text-ink" onClick={() => set({ ...NO_FILTERS, ...((name.trim() || !hiding) && { all: "1" }) })}>Clear filters</button>}
              </>}
              onSort={([s]) => set({ sort: s.id, order: s.desc ? "desc" : "asc" })} />
          </div>}
      </div>
    </>
  )
}

const NO_FILTERS = Object.fromEntries(["team", "position", "conference", "youngest", "oldest", "awards", "all"].map((k) => [k, null]))
