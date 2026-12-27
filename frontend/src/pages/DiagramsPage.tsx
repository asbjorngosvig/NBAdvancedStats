import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { bars, course, radar, scatter, type Picture } from "../components/Diagrams"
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
import { useApiAll, useApiEach, type Kind, type Row, type Table } from "../lib/api"
import { localDay, showDay } from "../lib/dates"
import { choices, COUNTS, examples, inside, isRanked, LEAST_STATS, LOG_STATS, mean, MOST, MOST_STATS, nameOf, ordered, parseIds, percentileOf, rolling, show, START,
  TYPES, valueOf, WINDOWS, type DiagramType } from "../lib/diagram"
import { format, unit } from "../lib/format"
import { downloadPicture } from "../lib/picture"
import { usePeriod } from "../lib/period"
import { groupsNeeded, MODES, MODES_FOR, type Column, type Mode } from "../lib/stats"
import { teamName } from "../lib/teams"
import { RATING } from "../lib/tiers"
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

const Chip = ({ name, onRemove, disabled = false, title, children }: { name: string; onRemove: () => void; disabled?: boolean; title?: string; children: ReactNode }) => (
  <li className="flex h-[34px] items-center gap-2 rounded-md bg-raised pl-3" title={title}>{children}
    <button className="h-full rounded-md px-2.5 text-soft hover:text-ink disabled:opacity-40" aria-label={`Remove ${name}`} disabled={disabled} onClick={onRemove}>×</button>
  </li>
)

export default function DiagramsPage() {
  const [params, set] = useAddress(), kind: Kind = params.get("of") === "players" ? "players" : "teams"
  const type = TYPES.find(([id]) => id === params.get("type"))?.[0] ?? "scatter"
  usePageTitle(usePeriod().title("Diagrams"))
  // The stats of players and teams are not the same, so only the type and the season stay.
  const other = (to: Kind) => set({ ...Object.fromEntries(["ids", "x", "y", "stat", "stats", "mode", "order", "all"].map((k) => [k, null])), of: to === "teams" ? null : to }, true)
  return (
    <>
      <PageHead title="Diagrams" text="Pick players or teams and the stats you want, and download the diagram as an image."
        feature={<Choices<Kind> label="Diagram of" options={[["teams", "Teams"], ["players", "Players"]]} value={kind} onChange={other} />}
        tabs={<div role="tablist" aria-label="Type of diagram" className="flex gap-6">
          {TYPES.map(([id, name]) => <button key={id} role="tab" aria-selected={id === type} className="tab" onClick={() => set({ type: id === "scatter" ? null : id }, true)}>{name}</button>)}
        </div>} />
      <Maker key={kind} kind={kind} type={type} params={params} set={set} />
    </>
  )
}

function Maker({ kind, type, params, set }: { kind: Kind; type: DiagramType; params: URLSearchParams; set: ReturnType<typeof useAddress>[1] }) {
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
  const setIds = (ids: number[]) => set({ ids: ids.join(",") || (example ? "none" : null) }, true)

  const logs = useApiEach<{ rows: GameRow[] }>(type === "line" && !noGames ? chosen.map((r) => period.path(`/${kind}/${r.id}/games`)) : [])
  const failed = error ?? (type === "line" ? logs.error : undefined), waiting = loading || !data || (type === "line" && logs.loading)

  const spokeKey = spokes.map((c) => c.stat).join(",")
  const made = useMemo((): Made | string | null => {
    if (waiting) return null
    const season = data[0].season + (period.last10 ? ", last 10 games" : ""), name = (r: Row) => <NameLink kind={kind} id={r.id}>{r.name}</NameLink>
    const nothing = "There are not enough numbers for this diagram yet."
    const shortened = (some: Row[]) => (teams ? some.map((r) => teamName(r.name)[1]) : shortNames(some.map((r) => r.name)))
    const without = (absent: Row[], what: string) => (absent.length ? [`No ${what} for ${list(absent.map((r) => r.name))}.`] : [])
    if (type === "scatter") {
      const has = (r: Row) => valueOf(r, x, mode) !== null && valueOf(r, y, mode) !== null
      const shown = rows.filter((r) => has(r) && (everyone || chosen.includes(r) || (isRanked(kind, r, x, mode) && isRanked(kind, r, y, mode))))
      if (shown.length < 2) return nothing
      const short = shortened(shown)
      const points = shown.map((r, i) => ({ id: r.id, name: r.name, short: short[i], team: r.team, x: valueOf(r, x, mode)!, y: valueOf(r, y, mode)! }))
      return {
        title: `${nameOf(x, mode)} and ${inside(nameOf(y, mode))}`,
        subtitle: `${season} · ${teams ? `${shown.length} teams` : everyone ? `All ${shown.length} players` : `${shown.length} players with enough minutes and shots to be ranked`}`,
        notes: without(chosen.filter((r) => !has(r)), "numbers"),
        draw: scatter({ points, marked: chosen.map((r) => r.id), x, y, mode, teams }),
        table: { head: [[teams ? "Team" : "Player", ""], [x.label, x.title], ...(x.stat === y.stat ? [] : [[y.label, y.title] as [string, string]])], sorted: x.label, low: [x, y].filter((c) => c.low).map((c) => c.label),
          rows: ordered(shown, x, mode, !!x.low).map(({ row: r }) => ({ key: r.id, values: [null, valueOf(r, x, mode), valueOf(r, y, mode)], cells: [name(r), show(valueOf(r, x, mode), x, mode), ...(x.stat === y.stat ? [] : [show(valueOf(r, y, mode), y, mode)])] })) },
      }
    }
    if (type === "bars") {
      const league = rows.filter((r) => isRanked(kind, r, single, mode)), top = ordered(chosen.length ? chosen : league, single, mode, lowest).slice(0, chosen.length || Number(count))
      if (!top.length) return nothing
      const short = shortened(top.map((t) => t.row))
      return {
        title: nameOf(single, mode) + (chosen.length ? "" : `: ${top.length} ${lowest ? "lowest" : "highest"}`),
        subtitle: `${season} · ${single.title}`,
        notes: [...(single.low ? ["A low number is good."] : []), ...without(chosen.filter((r) => valueOf(r, single, mode) === null), "number")],
        draw: bars({ rows: top.map(({ row, value }, i) => ({ id: row.id, name: row.name, short: short[i], team: row.team, value })), column: single, mode, teams,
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
        title: list(chosen.map((r) => r.name)), subtitle: `${season} · ${spokes.some((c) => c.scaled) ? `${MODES[mode].label}. ` : ""}Percentiles, where 100 is the best in the league`,
        notes: ["Further out is always better.", ...(spokes.some((c) => c.low) ? ["* Low is good, so further out means a lower number."] : []),
          ...(few.length ? [`${list(few.map((r) => r.name))} ${few.length > 1 ? "have" : "has"} too few minutes or shots to be ranked. The shape shows where the numbers would be.`] : []), ...absent],
        draw: radar({ shapes, columns: spokes, mode }),
        table: { head: [["Stat", ""], ...shortNames(chosen.map((r) => r.name)).flatMap((n): [string, string][] => [[n, `The number of ${n}`], ["Pct", `The percentile of ${n}, where 100 is best`]])],
          rows: spokes.map((c, i) => ({ key: c.stat, cells: [nameOf(c, mode), ...shapes.flatMap((s) => [show(s.values[i], c, mode), format(s.percentiles[i], "whole")])] })) },
      }
    }
    const games = Number(size), courses = chosen.map((r, i) => ({ row: r, name: r.name, points: rolling(logs.data?.[i]?.rows ?? [], log, games) }))
    if (!courses.some((c) => c.points.some((p) => p.value !== null))) return nothing
    const few = courses.filter((c) => !c.points.some((p) => p.average !== null)), text = (v: number | null) => format(v, log.format) + (v === null ? "" : unit(log.format))
    return {
      title: list(chosen.map((r) => r.name)), subtitle: `${season} · ${log.name}${games > 1 ? `, average of the last ${games} games` : ""}`,
      notes: [...(games > 1 ? ["Every dot is one game."] : []), ...(few.length ? [games > 1 ? `${list(few.map((c) => c.name))} ${few.length > 1 ? "have" : "has"} not played ${games} games${log.tried ? " with shots" : ""}, so there is no line.` : `No games for ${list(few.map((c) => c.name))}.`] : [])],
      draw: course({ courses: courses.filter((c) => c.points.length || courses.length > 1), stat: log, size: games }),
      table: { head: [["Date", "Your time zone"], ["Game", ""], [teams ? "Team" : "Player", ""], [log.label, log.name], ...(games > 1 ? [[`Last ${games}`, `Average of the last ${games} games`] as [string, string]] : [])], sorted: "Date",
        rows: courses.flatMap((c, n) => c.points.map((p) => ({ key: `${n} ${p.game.GAME_ID}`, values: [p.at, null, null, p.value, p.average],
          cells: [showDay(localDay(p.game.START_UTC, p.game.GAME_DATE), { month: "short", day: "numeric" }), p.game.MATCHUP, name(c.row), text(p.value), ...(games > 1 ? [text(p.average)] : [])] }))).sort((a, b) => b.values[0]! - a.values[0]!) },
    }
  }, [waiting, data, logs.data, rows, chosen, type, x, y, single, spokeKey, log, mode, count, size, lowest, everyone, kind, period.last10])
  // The old diagram stays while the new one is loading.
  const [last, setLast] = useState<Made | string | null>(null)
  useEffect(() => { if (made) setLast(made) }, [made])
  const shown = made ?? last

  const scaled = columns.some((c) => c.scaled), full = chosen.length >= MOST[type]
  return (
    <>
      <section aria-label="Choices" className="panel mb-4 grid gap-3 p-4">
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
            {!chosen.length && <select className="control" aria-label="How many" value={count} onChange={(e) => set({ top: e.target.value === "10" ? null : e.target.value })}>
              {COUNTS.map((n) => <option key={n} value={n}>{n} {teams ? "teams" : "players"}</option>)}
            </select>}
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
            <ul aria-label="Stats" className="contents">
              {spokes.map((c) => <Chip key={c.stat} name={c.label} title={nameOf(c, mode)} disabled={spokes.length <= LEAST_STATS} onRemove={() => set({ stats: spokes.filter((s) => s !== c).map((s) => s.stat).join(",") })}>{c.label}</Chip>)}
            </ul>
            {spokes.length < MOST_STATS && <StatChoice label="" first="Add a stat" groups={groups} value="" shorter={spokes.map((c) => c.stat)} onChange={(s) => s && set({ stats: [...spokes.map((c) => c.stat), s].join(",") })} />}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <ul aria-label={teams ? "Teams" : "Players"} className="contents">
            {chosen.map((r) => <Chip key={r.id} name={r.name} onRemove={() => setIds(chosen.filter((c) => c !== r).map((c) => c.id))}>
              {teams && <TeamMark team={r.team} />}<NameLink kind={kind} id={r.id} className={teams ? "max-sm:hidden" : ""}>{r.name}</NameLink>
            </Chip>)}
          </ul>
          {full ? <span className="text-soft">{MOST[type]} is the most here.</span> : (
            <div className="w-64 max-w-full max-sm:w-full"><Search kind={kind} exclude={chosen.map((r) => r.id)} onPick={(id) => setIds([...(data ? chosen.map((r) => r.id) : wanted ?? []), id])}
              label={type === "bars" && !chosen.length ? `Choose ${one}s yourself` : type === "scatter" && teams ? "Point out a team" : type === "scatter" ? "Add the name of a player" : `Add a ${one}`} /></div>
          )}
          {type === "bars" && chosen.length > 1 && <button className="px-1 text-soft underline hover:text-ink" onClick={() => set({ ids: null }, true)}>Remove all</button>}
        </div>
        {gone.length > 0 && <p role="status" className="text-[13px] text-soft">{list(gone.map((c) => nameOf(c, "total")))} can only be shown for this season.</p>}
        {lost && <p role="status" className="text-[13px] text-soft">Someone in this address has no stats for this season, and is left out.</p>}
      </section>
      {noGames ? <p className="py-16 text-center text-soft">Single games are only there for this season.</p>
        : failed ? <Failed error={failed} retry={() => { retry(); logs.retry() }} missing={period.missing("There are no stats for this part of the season yet.")} />
        : !shown ? <Loading />
        : typeof shown === "string" ? <p className="py-16 text-center text-soft">{shown}</p>
        : <Result made={shown} busy={waiting} />}
    </>
  )
}

function Result({ made, busy }: { made: Made; busy: boolean }) {
  const [state, setState] = useState<"" | "working" | "failed">(""), [open, setOpen] = useState(false), gone = useRef(false)
  useEffect(() => { gone.current = false; return () => { gone.current = true } }, [])
  const save = async () => {
    setState("working")
    const result = await downloadPicture(made).then(() => "" as const, () => "failed" as const)
    if (!gone.current) setState(result)
  }
  return (
    <section aria-label={made.title} aria-busy={busy} className={`panel p-4 sm:p-6 ${busy ? "opacity-60" : ""}`}>
      <div className="mx-auto mb-4 flex max-w-[960px] flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-[260px]"><h2 className="text-[20px]! leading-tight">{made.title}</h2><p className="mt-1 text-soft">{made.subtitle}</p></div>
        <button className="h-[38px] rounded-md bg-accent px-4 font-bold text-on-accent hover:brightness-110 disabled:opacity-60" disabled={busy || state === "working"} onClick={() => void save()}>
          {state === "working" ? "Making the image…" : "Download image"}
        </button>
      </div>
      {state === "failed" && <p role="alert" className="mx-auto mb-3 max-w-[960px] text-bad">The image could not be made. Check your connection and try again.</p>}
      <div className="mx-auto max-w-[960px]">
        <DiagramView draw={made.draw} label={`${made.title}. ${made.subtitle}. The numbers are in the table below.`} />
        {made.notes.length > 0 && <div className="mt-3 text-[13px] text-soft">{made.notes.map((n) => <p key={n}>{n}</p>)}</div>}
      <button className="mt-4 text-soft underline hover:text-ink" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide the numbers" : "Show the numbers"}</button>
      {open && <div className="mt-3"><SmallTable key={made.title + made.table.head.join()} tall label="The numbers in the diagram" {...made.table} /></div>}
      </div>
    </section>
  )
}
