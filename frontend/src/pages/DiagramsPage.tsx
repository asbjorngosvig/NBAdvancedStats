import { Children, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { bars, careers, course, duel, radar, scatter, type Picture } from "../components/Diagrams"
import { DiagramView } from "../components/DiagramView"
import { Choices } from "../components/Choices"
import { NameLink } from "../components/Names"
import { Failed, Loading, PageHead, usePageTitle } from "../components/Page"
import { PeriodChoice } from "../components/PeriodChoice"
import { Search } from "../components/Search"
import type { GameRow } from "../components/Sections"
import { SmallTable, type SmallRow } from "../components/SmallTable"
import { join } from "../components/StatsTable"
import { TeamMark } from "../components/TeamMark"
import { useAddress } from "../lib/address"
import { useApiAll, useApiEach, type Careers, type Kind, type Row, type Table } from "../lib/api"
import { localDay, showDay } from "../lib/dates"
import { aheadIn, careerLine, CAREERS, choices, COUNTS, DUELS, examples, inside, isRanked, LEAST_STATS, LOG_STATS, mean, MOST, MOST_STATS, nameOf, ordered, parseIds, percentileOf, rolling, show, single as plain, START,
  typesOf, valueOf, WINDOWS, type DiagramType } from "../lib/diagram"
import { format, unit } from "../lib/format"
import { downloadPicture } from "../lib/picture"
import { share } from "../lib/share"
import { useNarrow } from "../lib/narrow"
import { usePeriod } from "../lib/period"
import { columnOf, groupsNeeded, MODES, MODES_FOR, REAL_FG3, statName, type Column, type Mode } from "../lib/stats"
import { teamName } from "../lib/teams"
import { RATING, RATINGS } from "../lib/tiers"
import { shortNames } from "./ComparePage"

type Made = Picture & { table: { head: [string, string][]; rows: SmallRow[]; sorted?: string; low?: string[] } }

const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "")

function StatChoice({ label, groups, value, first, onChange, shorter = [] }: {
  label: string; groups: { name: string; columns: Column[] }[]; value: string; first?: string; onChange: (stat: string) => void; shorter?: string[]
}) {
  return (
    <label className="flex min-w-0 items-center gap-2 max-sm:w-full">{label && <span className="shrink-0 text-soft max-sm:w-14">{label}</span>}
      <select className="control w-60 min-w-0 max-sm:flex-1" aria-label={first} value={value} onChange={(e) => onChange(e.target.value)}>
        {first && <option value="">{first}</option>}
        {groups.map((g) => ({ ...g, columns: g.columns.filter((c) => !shorter.includes(c.stat)) })).filter((g) => g.columns.length).map((g) => (
          <optgroup key={g.name} label={g.name}>{g.columns.map((c) => <option key={c.stat} value={c.stat}>{nameOf(c, "total")}</option>)}</optgroup>
        ))}
      </select>
    </label>
  )
}

/** On phones the chips are in one row that scrolls sideways, so that the diagram is not far down. The newest one is in view. */
function Chips({ label, children }: { label: string; children: ReactNode }) {
  const row = useRef<HTMLUListElement>(null), count = Children.count(children)
  useEffect(() => { if (row.current) row.current.scrollLeft = row.current.scrollWidth }, [count])
  return <ul ref={row} aria-label={label} className={count ? "sm:contents max-sm:-m-1 max-sm:flex max-sm:w-[calc(100%+8px)] max-sm:gap-2 max-sm:overflow-x-auto max-sm:p-1" : "contents"}>{children}</ul>
}

const Chip = ({ name, onRemove, disabled = false, title, children }: { name: string; onRemove: () => void; disabled?: boolean; title?: string; children: ReactNode }) => (
  <li className="flex h-[34px] shrink-0 items-center gap-2 rounded-md bg-raised pl-3 whitespace-nowrap" title={title}>{children}
    <button className="h-full rounded-md px-2.5 text-soft hover:text-ink disabled:opacity-40" aria-label={`Remove ${name}`} disabled={disabled} onClick={onRemove}>×</button>
  </li>
)

/** Those in the diagram, and a search for more. `own` are the ones that were chosen, without examples. */
function People({ kind, chosen, own, most, full, label, onIds, onAll }: {
  kind: Kind; chosen: { id: number; name: string; team?: string }[]; own: number[]; most: number; full: boolean; label: string; onIds: (ids: number[]) => void; onAll?: () => void
}) {
  const teams = kind === "teams"
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Chips label={teams ? "Teams" : "Players"}>
        {chosen.map((r) => <Chip key={r.id} name={r.name} onRemove={() => onIds(chosen.filter((c) => c !== r).map((c) => c.id))}>
          {teams && <TeamMark team={r.team} />}<NameLink kind={kind} id={r.id} className={teams ? "max-sm:hidden" : ""}>{r.name}</NameLink>
        </Chip>)}
      </Chips>
      {full ? <span className="text-soft">{most} is the most here.</span> : (
        <div className="w-64 max-w-full max-sm:w-full"><Search kind={kind} exclude={own} onPick={(id) => onIds([...own, id])} label={label} /></div>
      )}
      {onAll && chosen.length > 1 && <button className="px-1 text-soft underline hover:text-ink" onClick={onAll}>Remove all</button>}
    </div>
  )
}

export default function DiagramsPage() {
  const [params, set] = useAddress(), kind: Kind = params.get("of") === "teams" ? "teams" : "players"
  const types = typesOf(kind), type = types.find(([id]) => id === params.get("type"))?.[0] ?? "scatter"
  const period = usePeriod()
  usePageTitle(type === "career" ? "Diagrams" : period.title("Diagrams")) // careers have all seasons
  // On phones the tabs are wider than the screen, so bring the chosen one into view.
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let gone = false
    const reveal = () => {
      const place = tabs.current?.parentElement, here = tabs.current?.querySelector<HTMLElement>("[aria-selected=true]")
      if (gone || !place || !here) return
      const box = place.getBoundingClientRect(), tab = here.getBoundingClientRect()
      if (tab.left < box.left || tab.right > box.right) place.scrollLeft += tab.left - box.left - (box.width - tab.width) / 2
    }
    reveal()
    void (document.fonts as FontFaceSet | undefined)?.ready.then(reveal) // the names get wider when the font arrives
    return () => { gone = true }
  }, [type, kind])
  // The stats of players and teams are not the same, so only the type and the season stay.
  const other = (to: Kind) => set({ ...Object.fromEntries(["ids", "x", "y", "stat", "stats", "mode", "order", "all", "group"].map((k) => [k, null])), of: to === "players" ? null : to, ...(!typesOf(to).some(([id]) => id === type) && { type: null }) }, true)
  return (
    <>
      <PageHead title="Diagrams"
        feature={<Choices<Kind> label="Diagram of" options={[["players", "Players"], ["teams", "Teams"]]} value={kind} onChange={other} />}
        tabs={<div ref={tabs} role="tablist" aria-label="Type of diagram" className="flex gap-6 max-sm:gap-3.5">
          {types.map(([id, name]) => <button key={id} role="tab" aria-selected={id === type} className="tab" onClick={() => set({ type: id === "scatter" ? null : id, ...(id === "career" && { season: null }) }, id !== type)}>{name}</button>)}
        </div>} />
      {type === "career" ? <CareerMaker params={params} set={set} /> : type === "duel" ? <DuelMaker params={params} set={set} /> : <Maker key={kind} kind={kind} type={type} params={params} set={set} />}
    </>
  )
}

function Maker({ kind, type, params, set }: { kind: Kind; type: Exclude<DiagramType, "career" | "duel">; params: URLSearchParams; set: ReturnType<typeof useAddress>[1] }) {
  const period = usePeriod(), teams = kind === "teams", one = teams ? "team" : "player", start = START[kind]
  const groups = useMemo(() => choices(kind, (c) => period.has(kind, c)), [kind, period.complete, period.last10])
  const every = useMemo(() => choices(kind, () => true).flatMap((g) => g.columns), [kind])
  const known = (stat: string) => groups.flatMap((g) => g.columns).find((c) => c.stat === stat)
  const stat = (name: string, otherwise: string) => known(params.get(name) ?? "") ?? known(otherwise)!
  const x = stat("x", start.x), y = stat("y", start.y), single = stat("stat", start.stat)
  const asked = [...new Set((params.get("stats") ?? "").split(","))].map(known).filter((c) => c !== undefined).slice(0, MOST_STATS)
  const spokes = asked.length >= LEAST_STATS ? asked : start.stats.map((s) => known(s)!)
  const log = LOG_STATS[kind].find((s) => s.id === params.get("stat")) ?? LOG_STATS[kind].find((s) => s.id === start.log)!
  const columns = { scatter: [x, y], bars: [single], radar: spokes, line: [] }[type]
  const mode = MODES_FOR[kind].find((m) => m === params.get("mode")) ?? "game"
  const count = COUNTS.find((n) => n === params.get("top")) ?? "10", size = WINDOWS.find((n) => n === params.get("games")) ?? "5"
  const lowest = params.get("order") ? params.get("order") === "lowest" : !!single.low, everyone = !teams && params.get("all") === "1"
  // Stats in the address that this season does not have.
  const gone = every.filter((c) => !known(c.stat) && (type === "radar" ? (params.get("stats") ?? "").split(",") : type === "bars" ? [params.get("stat")] : type === "scatter" ? [params.get("x"), params.get("y")] : []).includes(c.stat))
  const noGames = type === "line" && !period.complete && !period.last10

  // The best ones are the example until someone is chosen. The ratings are not there for every season.
  const best = every.some((c) => c.stat === RATING && period.has(kind, c)) ? RATING : teams ? "NETRTG" : "VORP"
  const needed = groupsNeeded(columns, mode)
  const { data, error, loading, retry } = useApiAll<Table>(Object.entries({ calculated: [], ...needed }).map(([group, names]) =>
    period.path(`/${kind}?group=${group}&columns=${[...new Set(group === "calculated" ? [...names, best] : names)].join(",")}&percentiles=true`)))
  const rows = useMemo(() => (data ? join(data[0].rows, data.slice(1).map((t) => t.rows)) : []), [data])
  const wanted = parseIds(params.get("ids"), MOST[type])
  const example = type === "radar" || type === "line" ? 2 : type === "scatter" && !teams ? 6 : 0
  const key = (wanted ?? examples(rows, best, example)).join(",")
  const chosen = useMemo(() => key.split(",").flatMap((id) => rows.find((r) => String(r.id) === id) ?? []), [key, rows])
  const lost = !!data && !loading && !!wanted && wanted.length > chosen.length
  const setIds = (ids: number[]) => set({ ids: ids.join(",") || (example ? "none" : null), ...(!ids.length && params.get("top") === "chosen" && { top: null }) }, true)
  // The examples make room for the first one that is chosen.
  const own = wanted ? (data ? chosen.map((r) => r.id) : wanted) : [], add = (id: number) => setIds([...own, id])
  const full = chosen.length >= MOST[type] && !!wanted, only = type === "bars" && params.get("top") === "chosen" && !!chosen.length

  // The averages of the last ten games need the games before them too.
  const logs = useApiEach<{ rows: GameRow[] }>(type === "line" && !noGames ? chosen.map((r) => (period.last10 ? `/${kind}/${r.id}/games` : period.path(`/${kind}/${r.id}/games`))) : [])
  const failed = error ?? (type === "line" ? logs.error : undefined), waiting = loading || !data || (type === "line" && logs.loading)

  const spokeKey = spokes.map((c) => c.stat).join(",")
  const made = useMemo((): Made | string | null => {
    if (waiting) return null
    const season = data[0].season + (period.last10 ? ", last 10 games" : ""), name = (r: Row) => <NameLink kind={kind} id={r.id}>{r.name}</NameLink>
    const nothing = "There are not enough numbers for this diagram yet."
    const shortened = (some: Row[]) => (teams ? some.map((r) => teamName(r.name)[1]) : shortNames(some.map((r) => r.name)))
    const without = (absent: Row[], what: string) => (absent.length ? [`No ${what} for ${list(absent.map((r) => r.name))}.`] : [])
    const tooFew = (few: Row[]) => (few.length ? [`${list(few.map((r) => r.name))} ${few.length > 1 ? "have" : "has"} too few minutes or shots to be ranked.`] : [])
    if (type === "scatter") {
      const has = (r: Row) => valueOf(r, x, mode) !== null && valueOf(r, y, mode) !== null
      const shown = rows.filter((r) => has(r) && (everyone || chosen.includes(r) || (isRanked(kind, r, x, mode) && isRanked(kind, r, y, mode))))
      if (shown.length < 2) return nothing
      const short = shortened(shown)
      const points = shown.map((r, i) => ({ id: r.id, name: r.name, short: short[i], team: r.team, x: valueOf(r, x, mode)!, y: valueOf(r, y, mode)! }))
      return {
        title: `${nameOf(x, mode)} and ${inside(nameOf(y, mode))}`,
        subtitle: season,
        notes: without(chosen.filter((r) => !has(r)), "numbers"),
        draw: scatter({ points, marked: chosen.map((r) => r.id), x, y, mode, teams }),
        table: { head: [[teams ? "Team" : "Player", ""], [x.label, x.title], ...(x.stat === y.stat ? [] : [[y.label, y.title] as [string, string]])], sorted: x.label, low: [x, y].filter((c) => c.low).map((c) => c.label),
          rows: ordered(shown, x, mode, !!x.low).map(({ row: r }) => ({ key: r.id, values: [null, valueOf(r, x, mode), valueOf(r, y, mode)], cells: [name(r), show(valueOf(r, x, mode), x, mode), ...(x.stat === y.stat ? [] : [show(valueOf(r, y, mode), y, mode)])] })) },
      }
    }
    if (type === "bars") {
      const league = rows.filter((r) => isRanked(kind, r, single, mode)), ranking = ordered(league, single, mode, lowest)
      const best = only ? ordered(chosen, single, mode, lowest) : ranking.slice(0, Number(count))
      // The chosen ones who are not among the best come after them, with their place.
      const extra = only ? [] : ordered(chosen.filter((r) => !best.some((b) => b.row === r)), single, mode, lowest), top = [...best, ...extra]
      if (!top.length) return nothing
      const place = (row: Row, value: number) => (extra.length && league.includes(row) ? 1 + ranking.filter((o) => (lowest ? o.value < value : o.value > value)).length : undefined)
      const short = shortened(top.map((t) => t.row))
      return {
        title: nameOf(single, mode) + (only || !best.length ? "" : `: ${best.length} ${lowest ? "lowest" : "highest"}`),
        subtitle: season,
        notes: [...without(chosen.filter((r) => valueOf(r, single, mode) === null), "number"), ...tooFew(extra.map((e) => e.row).filter((r) => !league.includes(r)))],
        draw: bars({ rows: top.map(({ row, value }, i) => ({ id: row.id, name: row.name, short: short[i], team: row.team, value, rank: place(row, value) })), column: single, mode, teams, marked: only ? [] : chosen.map((r) => r.id), extra: extra.length,
          average: league.length > 1 ? mean(league.map((r) => valueOf(r, single, mode)!)) : null, averageName: teams ? "League average" : "Average of regulars" }),
        table: { head: [[teams ? "Team" : "Player", ""], [single.label, single.title]], rows: top.map(({ row, value }) => ({ key: row.id, cells: [name(row), show(value, single, mode)] })) },
      }
    }
    if (!chosen.length) return `Add a ${one} to start.`
    if (type === "radar") {
      const shapes = chosen.map((r) => ({ name: r.name, values: spokes.map((c) => valueOf(r, c, mode)), percentiles: spokes.map((c) => percentileOf(kind, rows, r, c, mode)) }))
      if (shapes.every((s) => s.percentiles.every((p) => p === null))) return nothing
      const few = chosen.filter((r) => spokes.some((c) => valueOf(r, c, mode) !== null && !isRanked(kind, r, c, mode)))
      const absent = chosen.flatMap((r) => { const no = spokes.filter((c) => valueOf(r, c, mode) === null); return no.length ? [`No ${list(no.map((c) => c.label))} for ${r.name}.`] : [] })
      return {
        title: list(chosen.map((r) => r.name)), subtitle: season + (spokes.some((c) => c.scaled) ? ` · ${MODES[mode].label}` : ""),
        notes: [...(spokes.some((c) => c.low) ? ["* Low is good"] : []),
          ...tooFew(few), ...absent],
        draw: radar({ shapes, columns: spokes, mode }),
        table: { head: [["Stat", ""], ...shortNames(chosen.map((r) => r.name)).flatMap((n): [string, string][] => [[n, `The number of ${n}`], ["Pct", `The percentile of ${n}, where 100 is best`]])],
          rows: spokes.map((c, i) => ({ key: c.stat, cells: [nameOf(c, mode), ...shapes.flatMap((s) => [show(s.values[i], c, mode), format(s.percentiles[i], "whole")])] })) },
      }
    }
    const games = Number(size), courses = chosen.map((r, i) => ({ row: r, id: r.id, name: r.name, points: period.last10 ? rolling((logs.data?.[i]?.rows ?? []).filter((g) => g.WL), log, games).slice(-10) : rolling(logs.data?.[i]?.rows ?? [], log, games) }))
    if (!courses.some((c) => c.points.some((p) => p.value !== null))) return nothing
    const few = courses.filter((c) => !c.points.some((p) => p.average !== null)), text = (v: number | null) => format(v, log.format) + (v === null ? "" : unit(log.format))
    return {
      title: list(chosen.map((r) => r.name)), subtitle: season,
      notes: few.length ? [games > 1 ? `${list(few.map((c) => c.name))} ${few.length > 1 ? "have" : "has"} not played ${games} games${log.tried ? " with shots" : ""}, so there is no line.` : `No games for ${list(few.map((c) => c.name))}.`] : [],
      draw: course({ courses: courses.filter((c) => c.points.length || courses.length > 1), stat: log, size: games }),
      table: { head: [["Date", "Your time zone"], ["Game", ""], [teams ? "Team" : "Player", ""], [log.label, log.name], ...(games > 1 ? [[`Last ${games}`, `Average of the last ${games} games`] as [string, string]] : [])], sorted: "Date",
        rows: courses.flatMap((c, n) => c.points.map((p) => ({ key: `${n} ${p.game.GAME_ID}`, values: [p.at, null, null, p.value, p.average],
          cells: [showDay(localDay(p.game.START_UTC, p.game.GAME_DATE), { month: "short", day: "numeric" }), p.game.MATCHUP, name(c.row), plain(p.value, log.format), ...(games > 1 ? [text(p.average)] : [])] }))).sort((a, b) => b.values[0]! - a.values[0]!) },
    }
  }, [waiting, data, logs.data, rows, chosen, type, x, y, single, spokeKey, log, mode, count, size, lowest, everyone, only, kind, period.last10])
  // The old diagram stays while the new one is loading.
  const [last, setLast] = useState<Made | string | null>(null)
  useEffect(() => { if (made) setLast(made) }, [made])
  const shown = made ?? last

  const scaled = columns.some((c) => c.scaled), phone = useNarrow()
  const people = <People kind={kind} chosen={chosen} own={own} most={MOST[type]} full={full} onIds={setIds} onAll={type === "bars" ? () => set({ ids: null }, true) : undefined}
    label={type === "scatter" && teams ? "Point out a team" : type === "scatter" ? "Add the name of a player" : `Add a ${one}`} />
  return (
    <>
      <section aria-label="Choices" className="panel mb-4 grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          {type === "scatter" && <>
            <StatChoice label="Across" groups={groups} value={x.stat} onChange={(s) => set({ x: s === start.x ? null : s })} />
            <StatChoice label="Up" groups={groups} value={y.stat} onChange={(s) => set({ y: s === start.y ? null : s })} />
          </>}
          {type === "bars" && <>
            <StatChoice label="Stat" groups={groups} value={single.stat} onChange={(s) => set({ stat: s === start.stat ? null : s, order: null })} />
            <select className="control" aria-label="Order" value={lowest ? "lowest" : "highest"} onChange={(e) => set({ order: e.target.value })}>
              <option value="highest">Highest first</option><option value="lowest">Lowest first</option>
            </select>
            <select className="control" aria-label="How many" value={only ? "chosen" : count} onChange={(e) => set({ top: e.target.value === "10" ? null : e.target.value })}>
              {COUNTS.map((n) => <option key={n} value={n}>{n} {one}s</option>)}
              {chosen.length > 0 && <option value="chosen">Only my {one}s</option>}
            </select>
          </>}
          {type === "line" && <>
            <label className="flex min-w-0 items-center gap-2 max-sm:w-full"><span className="text-soft max-sm:w-14">Stat</span>
              <select className="control w-60 min-w-0 max-sm:flex-1" value={log.id} onChange={(e) => set({ stat: e.target.value === start.log ? null : e.target.value })}>
                {LOG_STATS[kind].map((s) => <option key={s.id} value={s.id}>{s.name.replace(/ per game$/, "")}</option>)}
              </select>
            </label>
            <select className="control" aria-label="Average of" value={size} onChange={(e) => set({ games: e.target.value === "5" ? null : e.target.value })}>
              {WINDOWS.map((n) => <option key={n} value={n}>{n === "1" ? "Every game" : `Average of ${n} games`}</option>)}
            </select>
          </>}
          {scaled && <select className="control" aria-label="Box score numbers" value={mode} onChange={(e) => set({ mode: e.target.value === "game" ? null : e.target.value })}>
            {MODES_FOR[kind].map((m: Mode) => <option key={m} value={m}>{MODES[m].label}</option>)}
          </select>}
          <PeriodChoice set={set} />
          {type === "scatter" && !teams && <label className="flex items-center gap-2" title="Players who average at least 10 minutes per team game">
            <input type="checkbox" className="size-4 accent-(--accent)" checked={!everyone} onChange={(e) => set({ all: e.target.checked ? null : "1" })} />
            Regulars only
          </label>}
        </div>
        {type === "radar" && (
          <div className="flex flex-wrap items-center gap-2">
            <Chips label="Stats">
              {spokes.map((c) => <Chip key={c.stat} name={c.label} title={nameOf(c, mode)} disabled={spokes.length <= LEAST_STATS} onRemove={() => set({ stats: spokes.filter((s) => s !== c).map((s) => s.stat).join(",") })}>{c.label}</Chip>)}
            </Chips>
            {spokes.length < MOST_STATS && <StatChoice label="" first="Add a stat" groups={groups} value="" shorter={spokes.map((c) => c.stat)} onChange={(s) => s && set({ stats: [...spokes.map((c) => c.stat), s].join(",") })} />}
          </div>
        )}
        {!phone && people}
        {gone.length > 0 && <p role="status" className="text-[13px] text-soft">{list(gone.map((c) => nameOf(c, "total")))} can only be shown for this season.</p>}
        {lost && <p role="status" className="text-[13px] text-soft">Someone in this address has no stats for this season, and is left out.</p>}
      </section>
      {noGames ? <p className="py-16 text-center text-soft">Single games are only there for this season.</p>
        : failed ? <Failed error={failed} retry={() => { retry(); logs.retry() }} missing={period.missing("There are no stats for this part of the season yet.")} />
        : !shown ? <Loading />
        : typeof shown === "string" ? <p className="py-16 text-center text-soft">{shown}</p>
        : <Result made={shown} busy={waiting} kind={kind} marked={own} onMark={full || (type !== "scatter" && type !== "bars") ? undefined : add} />}
      {phone && <section aria-label={`${teams ? "Teams" : "Players"} in the diagram`} className="panel mt-4 p-4">{people}</section>}
    </>
  )
}

// The stats that are stored for every season.
const CAREER_STATS = choices("players", (c) => c.group === "calculated" && ![...RATINGS, REAL_FG3.stat].includes(c.stat))

/** A stat in every season of a few players, side by side from the first one. It has all seasons, so there is no choice of season. */
function CareerMaker({ params, set }: { params: URLSearchParams; set: ReturnType<typeof useAddress>[1] }) {
  const known = (stat: string | null) => CAREER_STATS.flatMap((g) => g.columns).find((c) => c.stat === stat)
  const column = known(params.get("stat")) ?? known(START.players.stat)!, mode: Mode = column.scaled && params.get("mode") === "total" ? "total" : "game"
  const wanted = parseIds(params.get("ids"), MOST.career), ids = wanted ?? CAREERS, stat = statName(column, mode)
  const { data, error, loading, retry } = useApiAll<Careers>(ids.length ? [`/careers?ids=${ids.join(",")}&columns=${[...new Set([stat, "GP"])].join(",")}`] : [])
  const answer = data?.[0], found = ids.length ? answer?.players ?? [] : []
  const own = wanted ? (answer && !loading ? found.map((p) => p.id) : wanted) : []
  const setIds = (next: number[]) => set({ ids: next.join(",") || "none" }, true)
  const made = useMemo((): Made | string | null => {
    if (!ids.length) return "Add a player to start."
    if (loading || !answer) return null
    const lines = found.filter((p) => p.complete && p.rows.length).map((p) => ({ id: p.id, name: p.name, points: careerLine(p.rows, stat, mode === "total") }))
    const notes = found.filter((p) => !p.complete).map((p) => p.began ? `${p.name} began in ${p.began}, and not every season since then is here, so there is no line.` : `It is not known when ${p.name} began, so there is no line.`)
    const drawn = lines.filter((l) => l.points.some((p) => p.value !== null)), title = mode === "total" ? `Career ${inside(nameOf(column, mode))}` : nameOf(column, mode)
    if (!drawn.length) return notes.join(" ") || (found.length ? "There are not enough numbers for this diagram yet." : "Add a player to start.")
    const most = Math.max(...drawn.flatMap((l) => l.points.map((p) => p.number))), short = shortNames(drawn.map((l) => l.name))
    return {
      title: `${title}, season by season`, subtitle: column.low ? "Low is good" : "",
      notes: [...notes, ...lines.filter((l) => !drawn.includes(l)).map((l) => `No numbers for ${l.name}.`)],
      draw: careers({ lines: drawn, column, mode, title, unfinished: answer.unfinished }),
      table: { head: [["Season", "The number of the season in the career"], ...short.map((n, i): [string, string] => [n, `${title}, ${drawn[i].name}`])],
        rows: Array.from({ length: most }, (_, i) => ({ key: i + 1, cells: [i + 1, ...drawn.map((l) => show(l.points.find((p) => p.number === i + 1)?.value ?? null, column, mode))] })) },
    }
  }, [answer, loading, stat, mode, ids.join()])
  const [last, setLast] = useState<Made | string | null>(null)
  useEffect(() => { if (made) setLast(made) }, [made])
  const shown = made ?? last, phone = useNarrow(), lost = !!wanted && !!answer && !loading && found.length < wanted.length
  const people = <People kind="players" chosen={found} own={own} most={MOST.career} full={!!wanted && found.length >= MOST.career} onIds={setIds} label="Add a player" />
  return (
    <>
      <section aria-label="Choices" className="panel mb-4 grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <StatChoice label="Stat" groups={CAREER_STATS} value={column.stat} onChange={(s) => set({ stat: s === START.players.stat ? null : s })} />
          {column.scaled && <select className="control" aria-label="Box score numbers" value={mode} onChange={(e) => set({ mode: e.target.value === "game" ? null : e.target.value })}>
            <option value="game">Per game</option><option value="total">Career total</option>
          </select>}
        </div>
        {!phone && people}
        {lost && <p role="status" className="text-[13px] text-soft">Someone in this address has not played in these seasons, and is left out.</p>}
      </section>
      {error ? <Failed error={error} retry={retry} missing="There are no careers yet." /> : !shown ? <Loading />
        : typeof shown === "string" ? <p className="py-16 text-center text-soft">{shown}</p> : <Result made={shown} busy={!made} kind="players" marked={own} />}
      {phone && <section aria-label="Players in the diagram" className="panel mt-4 p-4">{people}</section>}
    </>
  )
}

/** Two players against each other. Each has a box with the name, where another one can be found. */
function DuelMaker({ params, set }: { params: URLSearchParams; set: ReturnType<typeof useAddress>[1] }) {
  const period = usePeriod(), group = DUELS.find((g) => g.id === params.get("group")) ?? DUELS[0], mode: Mode = "game"
  const columns = useMemo(() => group.stats.map((s) => columnOf("players", s)), [group])
  const best = period.has("players", columnOf("players", RATING)) ? RATING : "VORP"
  const { data, error, loading, retry } = useApiAll<Table>([period.path(`/players?group=calculated&columns=${[...new Set([...columns.map((c) => statName(c, mode)), best])].join(",")}&percentiles=true`)])
  const rows = data?.[0].rows ?? [], wanted = parseIds(params.get("ids"), MOST.duel), ids = wanted ?? examples(rows, best, 2)
  const sides = [0, 1].map((i) => rows.find((r) => r.id === ids[i])), lost = !!data && !loading && ids.some((id, i) => id && !sides[i])
  const pick = (i: number, id: number) => set({ ids: (i ? [ids[0], id] : [id, ids[1]]).filter(Boolean).join(",") }, true)
  const made = useMemo((): Made | string | null => {
    if (loading || !data) return null
    const [a, b] = sides
    if (!a || !b) return a || b ? `Choose another player to compare with ${(a ?? b)!.name}.` : "Choose two players to start."
    const pair: [Row, Row] = [a, b], numbers = columns.map((c) => ({ column: c, values: pair.map((r) => valueOf(r, c, mode)), percentiles: pair.map((r) => percentileOf("players", rows, r, c, mode)), ahead: aheadIn("players", pair, c, mode) }))
    if (numbers.every((n) => n.values.every((v) => v === null))) return "There are not enough numbers for this diagram yet."
    // Without enough minutes nothing is ranked, and without enough shots only the percentages of those are not.
    const notes = pair.flatMap((r, i) => {
      const has = columns.filter((c) => valueOf(r, c, mode) !== null), few = has.filter((c) => !isRanked("players", r, c, mode)), alone = few.some((c) => isRanked("players", pair[1 - i], c, mode))
      return !few.length ? [] : few.length === has.length ? [`${r.name} has too few minutes to be ranked${alone ? ", so nobody is ahead" : ""}.`]
        : [`${r.name} has too few shots to be ranked in ${list(few.map((c) => c.label))}${alone ? ", so nobody is ahead there" : ""}.`]
    })
    const short = shortNames(pair.map((r) => r.name))
    return {
      title: `${a.name} vs. ${b.name}`, named: true, notes, draw: duel({ sides: pair, rows: numbers, mode }),
      subtitle: data[0].season + (period.last10 ? ", last 10 games" : "") + (columns.some((c) => c.scaled) ? " · Per game" : ""),
      table: { head: [["Stat", ""], ...short.flatMap((n): [string, string][] => [[n, `The number of ${n}`], ["Pct", `The percentile of ${n}, where 100 is best`]])],
        rows: numbers.map((n) => ({ key: n.column.stat, cells: [nameOf(n.column, mode), ...n.values.flatMap((v, i) => [show(v, n.column, mode), format(n.percentiles[i], "whole")])] })) },
    }
  }, [data, loading, ids.join(), group, period.last10])
  const [last, setLast] = useState<Made | string | null>(null)
  useEffect(() => { if (made) setLast(made) }, [made])
  const shown = made ?? last
  return (
    <>
      <section aria-label="Choices" className="panel mb-4 grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
          {["First player", "Second player"].map((label, i) => (
            <div key={label} className="w-60 max-sm:w-full"><Search kind="players" label={label} chosen={sides[i]?.name} exclude={sides.flatMap((s) => s?.id ?? [])} onPick={(id) => pick(i, id)} /></div>
          ))}
          <select className="control max-sm:flex-1" aria-label="Stats" value={group.id} onChange={(e) => set({ group: e.target.value === DUELS[0].id ? null : e.target.value })}>
            {DUELS.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <PeriodChoice set={set} />
        </div>
        {lost && <p role="status" className="text-[13px] text-soft">Someone in this address has no stats for this season, and is left out.</p>}
      </section>
      {error ? <Failed error={error} retry={retry} missing={period.missing("There are no stats for this part of the season yet.")} /> : !shown ? <Loading />
        : typeof shown === "string" ? <p className="py-16 text-center text-soft">{shown}</p> : <Result made={shown} busy={!made} kind="players" marked={[]} />}
    </>
  )
}

function Result({ made, busy, kind, marked, onMark }: { made: Made; busy: boolean; kind: Kind; marked: number[]; onMark?: (id: number) => void }) {
  const [shared, setShared] = useState<"" | "copied" | "failed">("")
  useEffect(() => {
    if (shared !== "copied") return
    const timer = setTimeout(() => setShared(""), 2500)
    return () => clearTimeout(timer)
  }, [shared])
  const [state, setState] = useState<"" | "working" | "failed">(""), [open, setOpen] = useState(false), gone = useRef(false), phone = useNarrow()
  useEffect(() => { gone.current = false; return () => { gone.current = true } }, [])
  const save = async () => {
    setState("working")
    const result = await downloadPicture(made).then(() => "" as const, () => "failed" as const)
    if (!gone.current) setState(result)
  }
  const problems = <>
    {shared === "failed" && <p role="alert" className="mx-auto mb-3 max-w-[960px] text-bad">The link could not be copied. Copy the address of this page instead.</p>}
    {state === "failed" && <p role="alert" className="mx-auto mb-3 max-w-[960px] text-bad">The image could not be made. Check your connection and try again.</p>}
  </>
  const buttons = (
    <div className="flex gap-2">
      <button className="control h-[38px]! px-4! font-bold" onClick={() => void share(made.title).then(setShared)}><span aria-live="polite">{shared === "copied" ? "Link copied" : "Share"}</span></button>
      <button className="h-[38px] rounded-md bg-accent px-4 font-bold text-on-accent hover:brightness-110 disabled:opacity-60" disabled={busy || state === "working"} onClick={() => void save()}>
        {state === "working" ? "Making the image…" : "Download image"}
      </button>
    </div>
  )
  return (
    <section aria-label={made.title} aria-busy={busy} className={`panel p-4 sm:p-6 ${busy ? "opacity-60" : ""}`}>
      <div className="mx-auto mb-4 flex max-w-[960px] flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-[260px]"><h2 className={made.named ? "sr-only" : "text-[20px]! leading-tight"}>{made.title}</h2>{made.subtitle && <p className="mt-1 text-soft">{made.subtitle}</p>}</div>
        {!phone && buttons}
      </div>
      {!phone && problems}
      <div className="mx-auto max-w-[960px]">
        <DiagramView kind={kind} marked={marked} onMark={onMark} draw={made.draw} label={`${made.title}. ${made.subtitle && `${made.subtitle}. `}The numbers are in the table below.`} />
        {made.notes.length > 0 && <div className="mt-3 text-[13px] text-soft">{made.notes.map((n) => <p key={n}>{n}</p>)}</div>}
        {phone && <div className="mt-4">{buttons}{problems}</div>}
      <button className="mt-4 text-soft underline hover:text-ink" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide the numbers" : "Show the numbers"}</button>
      {open && <div className="mt-3"><SmallTable key={made.title + made.table.head.join()} tall label="The numbers in the diagram" {...made.table} /></div>}
      </div>
    </section>
  )
}
