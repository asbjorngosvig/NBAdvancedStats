import type { Kind, Stats } from "../lib/api"
import { format, ordinal, unit } from "../lib/format"
import { HEADLINE, perGame, PROFILE } from "../lib/profile"
import { tierOfStat } from "../lib/tiers"
import { Panel } from "./Page"
import { TierLegend } from "./Tier"

export function Headline({ kind, stats }: { kind: Kind; stats: Stats }) {
  return (
    <dl className="panel mb-4 grid grid-cols-3 overflow-hidden sm:grid-cols-4 lg:grid-cols-7">
      {HEADLINE[kind].map((c) => {
        const s = stats[perGame(c)]
        return (
          <div key={c.stat} className="flex flex-col px-4 py-3 shadow-[0_0_0_0.5px_var(--line)]" title={c.title}>
            <dt className="caps">{c.label}</dt>
            <dd className="text-[24px] leading-tight font-bold tabular-nums">{format(s?.value, c.format)}</dd>
            <dd className="text-[12px] text-soft">{s?.rank ? `${ordinal(s.rank)} of ${s.of}` : "Not ranked"}</dd>
          </div>
        )
      })}
    </dl>
  )
}

/** One bar per stat. The length is the percentile, so a full bar always means best in the league. */
export function Percentiles({ kind, stats }: { kind: Kind; stats: Stats }) {
  return (
    <div className="grid grid-cols-1 gap-x-10 gap-y-6 md:grid-cols-2 xl:grid-cols-3">
      {PROFILE[kind].map((part) => (
        <section key={part.name}>
          <h3 className="caps mb-2">{part.name}</h3>
          <ul className="flex flex-col gap-1.5">
            {part.columns.map((c) => {
              const s = stats[perGame(c)]
              const p = s?.percentile
              return (
                <li key={c.stat} className="grid grid-cols-[84px_1fr_52px_28px] items-center gap-2"
                  title={`${c.title}${s?.rank ? `. ${ordinal(s.rank)} of ${s.of}` : ""}`}>
                  <span className="truncate">{c.label}</span>
                  <span className="relative h-2 rounded-full bg-raised" aria-hidden>
                    {p != null && <span className="grow-bar absolute inset-y-0 left-0 rounded-full" style={{
                      width: `${Math.max(p, 1.5)}%`,
                      background: tierOfStat(c.stat, s.value, p)!.color,
                    }} />}
                  </span>
                  <span className="text-right font-semibold tabular-nums">{format(s?.value, c.format)}{s?.value == null ? "" : unit(c.format)}</span>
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
    <Panel title="Compared to the league" className="mb-4" note={note ?? "Per game. The last number is the percentile, 100 is best."}>
      <Percentiles kind={kind} stats={stats} />
      <div className="mt-5 border-t border-line pt-3"><TierLegend /></div>
    </Panel>
  )
}
