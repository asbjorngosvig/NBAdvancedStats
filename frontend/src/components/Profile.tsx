import { useApiEach, type Kind, type Player, type Stat, type Stats } from "../lib/api"
import { useAddress } from "../lib/address"
import { format, ordinal, unit } from "../lib/format"
import { careerTotal, HEADLINE, perGame, PROFILE } from "../lib/profile"
import { usePeriod, withColumns } from "../lib/period"
import { CATEGORIES, columnsOf, type Column, type Section } from "../lib/stats"
import { explain, explainNumbers, type About } from "../lib/explain"
import { tierOfStat } from "../lib/tiers"
import { Panel } from "./Page"
import { PeriodButtons } from "./PeriodChoice"
import { pressable, StatName, useStatGroup } from "./StatName"
import { Tabs } from "./Tabs"

const rankOf = (s?: Stat) => (s?.rank ? `${ordinal(s.rank)} of ${s.of}` : "Not ranked")

/** What the box says about a number of one player or team on this page. */
const worth = (kind: Kind, id: number, c: Column, stats: Stats) =>
  explainNumbers(kind, c, [{ id, value: stats[perGame(c)]?.value, place: stats[perGame(c)] }])

function Numbers({ columns, value, below, about, className }: {
  columns: Column[]; value: (c: Column) => number | null | undefined; below: (c: Column) => string; about: (c: Column) => About; className: string
}) {
  const group = useStatGroup<HTMLDListElement>()
  return (
    <dl {...group} className={`grid grid-cols-3 overflow-hidden ${className}`}>
      {columns.map((c) => (
        <div key={c.stat} {...pressable} className="group relative flex flex-col px-4 py-3 shadow-[0_0_0_0.5px_var(--line)]" title={c.title}>
          <dt className="caps"><StatName cover label={c.label} about={about(c)} className="group-hover:text-accent" /></dt>
          <dd className="relative w-fit text-[24px] leading-tight font-bold tabular-nums">{format(value(c), c.format)}</dd>
          {below(c) && <dd className="relative w-fit text-[12px] text-soft">{below(c)}</dd>}
        </div>
      ))}
    </dl>
  )
}

/** The big numbers at the top of a team's page. */
export const Headline = ({ id, stats }: { id: number; stats: Stats }) => (
  <Numbers columns={HEADLINE.teams} value={(c) => stats[perGame(c)]?.value} below={(c) => rankOf(stats[perGame(c)])} about={(c) => worth("teams", id, c, stats)}
    className="panel mb-4 sm:grid-cols-4 lg:grid-cols-7" />
)

function PlayerBar({ title, note, ...numbers }: {
  title: string; note?: string; value: (c: Column) => number | null | undefined; below: (c: Column) => string; about: (c: Column) => About
}) {
  return (
    <section className="panel mb-4 overflow-hidden" aria-label={title}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-line px-4 py-2">
        <h2>{title}</h2>
        {note && <span className="text-[13px] text-soft">{note}</span>}
      </div>
      <Numbers columns={HEADLINE.players} className="lg:grid-cols-9 lg:max-xl:*:px-2" {...numbers} />
    </section>
  )
}

/** Whether there are any stats. Someone who is injured or has left has none. */
export const played = (stats: Stats) => Object.keys(stats).length > 0

const count = (n: number, one: string) => `${format(n, "whole")} ${one}${n === 1 ? "" : "s"}`

/** "10 games, 3.8 min per game" */
function playingTime({ GP, MIN_PG }: Stats) {
  return [GP?.value != null && count(GP.value, "game"), MIN_PG?.value != null && `${format(MIN_PG.value, "one")} min per game`].filter(Boolean).join(", ")
}

/** The big numbers at the top of a player's page: this season, or what is chosen, with ranks, and the career with totals. */
export function PlayerBars({ player: { id, season, last_10, stats, career } }: { player: Player }) {
  const { earlier } = usePeriod()
  return (
    <>
      {played(stats) && <PlayerBar title={last_10 ? "Last 10 games" : season} note={playingTime(stats)} value={(c) => stats[perGame(c)]?.value} below={(c) => rankOf(stats[perGame(c)])}
        about={(c) => worth("players", id, c, stats)} />}
      {career && <PlayerBar title={earlier ? `Career through ${season}` : "Career"} note={`${count(career.seasons, "season")}, ${count(career.games, "game")}`}
        value={(c) => career.stats[perGame(c)]} below={(c) => careerTotal(c, career.stats)}
        about={(c) => ({ ...explain("players", c, "game"), format: c.format, subjects: [{ id, value: career.stats[perGame(c)] }] })} />}
    </>
  )
}

const ROW = "relative grid items-center gap-2"
const NARROW = "grid-cols-[84px_1fr_52px_40px_32px]", WIDE = "grid-cols-[100px_1fr_52px_40px_32px]" // name, bar, value, rank such as 303rd, percentile

/** One bar per stat. The length is the percentile, so a full bar always means best in the league. */
function Percentiles({ kind, id, stats, parts, wide = false }: { kind: Kind; id: number; stats: Stats; parts: Section[]; wide?: boolean }) {
  const group = useStatGroup<HTMLDivElement>(), row = `${ROW} ${wide ? WIDE : NARROW}`
  return (
    <div {...group} className="grid grid-cols-1 gap-x-10 gap-y-6 md:grid-cols-2 xl:grid-cols-3">
      {parts.map((part) => (
        <section key={part.name}>
          <div className={`${row} mb-2`}>
            <h3 className="caps col-span-3">{part.name}</h3>
            <span className="caps text-right" title="League rank" aria-hidden>Rank</span>
            <span className="caps text-right" title="Percentile" aria-hidden>Pctl</span>
          </div>
          <ul className="flex flex-col gap-1.5">
            {part.columns.map((c) => {
              const s = stats[perGame(c)]
              const p = s?.percentile
              return (
                <li key={c.stat} {...pressable} className={`group ${row}`}
                  title={`${c.title}${s?.rank ? `. ${ordinal(s.rank)} of ${s.of}` : ""}`}>
                  <StatName cover label={c.label} about={worth(kind, id, c, stats)} className="truncate group-hover:text-accent" />
                  <span className="relative h-2 rounded-full bg-raised" aria-hidden>
                    {p != null && <span className="grow-bar absolute inset-y-0 left-0 rounded-full" style={{
                      width: `${Math.max(p, 1.5)}%`,
                      background: c.plain ? "var(--bar)" : tierOfStat(c.stat, s.value, p)!.color,
                    }} />}
                  </span>
                  <span className="relative text-right font-semibold tabular-nums">{format(s?.value, c.format)}{s?.value == null ? "" : unit(c.format)}</span>
                  <span className="relative text-right text-[12px] tabular-nums">
                    <span className="sr-only">{s?.rank ? "Rank " : ""}</span>{s?.rank ? ordinal(s.rank) : <span className="text-soft">–</span>}
                  </span>
                  <span className="relative text-right text-[12px] text-soft tabular-nums">
                    {p == null ? "–" : Math.round(p)}<span className="sr-only">{p == null ? "" : " percentile"}</span>
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}

/** The bars on the page of a team, all together. */
export function ProfilePanel({ kind, id, stats }: { kind: Kind; id: number; stats: Stats }) {
  const { has } = usePeriod()
  return (
    <Panel title="Stats" className="mb-4">
      <Percentiles kind={kind} id={id} stats={stats} parts={PROFILE[kind].map((part) => ({ ...part, columns: part.columns.filter((c) => has(kind, c)) })).filter((part) => part.columns.length)} />
    </Panel>
  )
}

/** Every stat in the table of players, with the same categories, below the choice of season. */
export function PlayerStats({ player: { id, stats, qualified, seasons } }: { player: Player }) {
  const { has, path } = usePeriod(), [params, set] = useAddress()
  const chosen = CATEGORIES.players.find((c) => c.id === params.get("view")) ?? CATEGORIES.players[0]
  const { sections } = withColumns(chosen, (c) => has("players", c)), columns = columnsOf({ ...chosen, sections })
  // The page has the calculated stats. Someone without shots or drives is not in those groups, and has no numbers there.
  const groups = [...new Set(columns.map((c) => c.group))].filter((g) => g !== "calculated")
  const { data, error, loading, retry } = useApiEach<{ group: string; stats: Stats }>(groups.map((g) => path(`/players/${id}/stats/${g}`)))
  const more = loading ? undefined : data
  const all = Object.fromEntries(columns.map((c) => [perGame(c), (c.group === "calculated" ? stats : more?.find((d) => d?.group === c.group)?.stats)?.[perGame(c)]]).filter(([, s]) => s)) as Stats
  return (
    <section className="panel mb-4 min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-3 pb-1">
        <h2>Stats</h2>
        <PeriodButtons only={seasons} set={set} />
        {!qualified && <span className="text-[13px] text-soft sm:ml-auto">Too few minutes to be ranked</span>}
      </div>
      <div className="overflow-x-auto overflow-y-hidden border-b border-line px-4 [scrollbar-width:none]">
        <Tabs label="Category" options={CATEGORIES.players.map((c) => [c.id, c.name])} value={chosen.id} onChange={(view) => set({ view }, view !== chosen.id)} />
      </div>
      <div className="p-4" aria-busy={loading}>
        {error && !loading && <p role="alert" className="mb-4 flex flex-wrap items-center gap-3 text-soft">
          Some stats could not be loaded. <button className="control text-ink" onClick={retry}>Try again</button>
        </p>}
        <Percentiles key={chosen.id} wide kind="players" id={id} stats={all} parts={sections} />
      </div>
    </section>
  )
}
