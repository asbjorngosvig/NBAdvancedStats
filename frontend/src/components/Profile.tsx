import type { ReactNode } from "react"
import { Link } from "react-router"
import type { Kind, Player, Stat, Stats } from "../lib/api"
import { format, ordinal, unit } from "../lib/format"
import { careerTotal, HEADLINE, perGame, PROFILE } from "../lib/profile"
import { cardAddress } from "../lib/card-address"
import { usePeriod, usePeriodLink } from "../lib/period"
import type { Column } from "../lib/stats"
import { tierOfStat } from "../lib/tiers"
import { CardIcon } from "./CardLink"
import { Panel } from "./Page"

const rankOf = (s?: Stat) => (s?.rank ? `${ordinal(s.rank)} of ${s.of}` : "Not ranked")

function Numbers({ columns, value, below, className }: {
  columns: Column[]; value: (c: Column) => number | null | undefined; below: (c: Column) => string; className: string
}) {
  return (
    <dl className={`grid grid-cols-3 overflow-hidden ${className}`}>
      {columns.map((c) => (
        <div key={c.stat} className="flex flex-col px-4 py-3 shadow-[0_0_0_0.5px_var(--line)]" title={c.title}>
          <dt className="caps">{c.label}</dt>
          <dd className="text-[24px] leading-tight font-bold tabular-nums">{format(value(c), c.format)}</dd>
          {below(c) && <dd className="text-[12px] text-soft">{below(c)}</dd>}
        </div>
      ))}
    </dl>
  )
}

/** The big numbers at the top of a team's page. */
export const Headline = ({ stats }: { stats: Stats }) => (
  <Numbers columns={HEADLINE.teams} value={(c) => stats[perGame(c)]?.value} below={(c) => rankOf(stats[perGame(c)])}
    className="panel mb-4 sm:grid-cols-4 lg:grid-cols-7" />
)

function PlayerBar({ title, note, ...numbers }: {
  title: string; note?: ReactNode; value: (c: Column) => number | null | undefined; below: (c: Column) => string
}) {
  return (
    <section className="panel mb-4 overflow-hidden" aria-label={title}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-line px-4 py-2">
        <h2>{title}</h2>
        {note && <span className="text-[13px] text-soft">{note}</span>}
      </div>
      <Numbers columns={HEADLINE.players} className="lg:grid-cols-9 lg:max-xl:*:px-3" {...numbers} />
    </section>
  )
}

/** Whether there are any stats. Someone who is injured or has left has none. */
export const played = (stats: Stats) => Object.keys(stats).length > 0

const count = (n: number, one: string) => `${format(n, "whole")} ${one}${n === 1 ? "" : "s"}`

/** The big numbers at the top of a player's page: this season, or what is chosen, with ranks, and the career with totals. */
export function PlayerBars({ player: { id, season, stats, career } }: { player: Player }) {
  const { last10, earlier } = usePeriod(), link = usePeriodLink()
  return (
    <>
      {played(stats) && <PlayerBar title={last10 ? "Last 10 games" : season}
        note={<Link to={link(cardAddress(id))} className="inline-flex items-center gap-1.5 hover:text-accent hover:underline"><CardIcon />Make a card</Link>} value={(c) => stats[perGame(c)]?.value} below={(c) => rankOf(stats[perGame(c)])} />}
      {career && <PlayerBar title={earlier ? `Career through ${season}` : "Career"} note={`${count(career.seasons, "season")}, ${count(career.games, "game")}`}
        value={(c) => career.stats[perGame(c)]} below={(c) => careerTotal(c, career.stats)} />}
    </>
  )
}

const ROW = "grid grid-cols-[84px_1fr_52px_40px_32px] items-center gap-2" // name, bar, value, rank such as 303rd, percentile

/** One bar per stat. The length is the percentile, so a full bar always means best in the league. */
export function Percentiles({ kind, stats }: { kind: Kind; stats: Stats }) {
  const { has } = usePeriod()
  const parts = PROFILE[kind].map((part) => ({ ...part, columns: part.columns.filter((c) => has(kind, c)) })).filter((part) => part.columns.length)
  return (
    <div className="grid grid-cols-1 gap-x-10 gap-y-6 md:grid-cols-2 xl:grid-cols-3">
      {parts.map((part) => (
        <section key={part.name}>
          <div className={`${ROW} mb-2`}>
            <h3 className="caps col-span-3">{part.name}</h3>
            <span className="caps text-right" title="League rank" aria-hidden>Rank</span>
            <span className="caps text-right" title="Percentile" aria-hidden>Pctl</span>
          </div>
          <ul className="flex flex-col gap-1.5">
            {part.columns.map((c) => {
              const s = stats[perGame(c)]
              const p = s?.percentile
              return (
                <li key={c.stat} className={ROW}
                  title={`${c.title}${s?.rank ? `. ${ordinal(s.rank)} of ${s.of}` : ""}`}>
                  <span className="truncate">{c.label}</span>
                  <span className="relative h-2 rounded-full bg-raised" aria-hidden>
                    {p != null && <span className="grow-bar absolute inset-y-0 left-0 rounded-full" style={{
                      width: `${Math.max(p, 1.5)}%`,
                      background: tierOfStat(c.stat, s.value, p)!.color,
                    }} />}
                  </span>
                  <span className="text-right font-semibold tabular-nums">{format(s?.value, c.format)}{s?.value == null ? "" : unit(c.format)}</span>
                  <span className="text-right text-[12px] tabular-nums">
                    <span className="sr-only">{s?.rank ? "Rank " : ""}</span>{s?.rank ? ordinal(s.rank) : <span className="text-soft">–</span>}
                  </span>
                  <span className="text-right text-[12px] text-soft tabular-nums">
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

export function ProfilePanel({ kind, stats, note }: { kind: Kind; stats: Stats; note?: string }) {
  return (
    <Panel title="Stats" className="mb-4" note={note ?? "Per game, with the rank in the league and the percentile, where 100 is best."}>
      <Percentiles kind={kind} stats={stats} />
    </Panel>
  )
}
