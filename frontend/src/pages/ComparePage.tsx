import { Fragment, type ReactNode } from "react"
import { Link, useSearchParams } from "react-router"
import { Failed, Loading, PageHead, usePageTitle } from "../components/Page"
import { PeriodChoice } from "../components/PeriodChoice"
import { played } from "../components/Profile"
import { Search } from "../components/Search"
import { NameLink } from "../components/Names"
import { TeamLogo, TeamMark } from "../components/TeamMark"
import { ReadMore, TierBadge } from "../components/Tier"
import { usePeriod, usePeriodLink } from "../lib/period"
import { useApiEach, type Kind, type Player, type Stats, type Team } from "../lib/api"
import { format, unit } from "../lib/format"
import { perGame, PLAYED, PROFILE } from "../lib/profile"
import type { Column } from "../lib/stats"
import { teamColor } from "../lib/teams"
import { RATING, tierOfStat } from "../lib/tiers"

const MOST = 4

/** The last names, or the whole names of those who share one. */
export function shortNames(names: string[]): string[] {
  const last = names.map((n) => n.split(" ").slice(1).join(" ") || n)
  return last.map((n, i) => (last.filter((other) => other === n).length > 1 ? names[i] : n))
}

/** The ones with the best value, judged by what is shown so that equal numbers are equal. Nobody if they are all the same.
 *  Someone with too few minutes or shots to be ranked only counts if nobody is ranked. */
export function bestOf(stats: Stats[], c: Column): boolean[] {
  if (c.plain) return stats.map(() => false) // more is not better
  const ranked = stats.some((s) => s[perGame(c)]?.rank != null)
  const values = stats.map((s) => (!ranked || s[perGame(c)]?.rank != null ? s[perGame(c)]?.value ?? null : null))
  const known = values.filter((v) => v !== null)
  if (known.length < 2) return values.map(() => false)
  const best = format(c.low ? Math.min(...known) : Math.max(...known), c.format)
  const winners = values.map((v) => v !== null && format(v, c.format) === best)
  return winners.filter(Boolean).length === known.length ? values.map(() => false) : winners
}

export function ComparePage({ kind }: { kind: Kind }) {
  const period = usePeriod(), link = usePeriodLink()
  usePageTitle(period.title(kind === "players" ? "Compare players" : "Compare teams"))
  const one = kind === "players" ? "player" : "team"
  const [params, setParams] = useSearchParams()
  const ids = [...new Set((params.get("ids") ?? "").split(",").filter((id) => /^\d{1,12}$/.test(id)))].slice(0, MOST)
  const setIds = (next: string[]) => setParams({ ...(next.length && { ids: [...new Set(next)].join(",") }), ...(period.value && { season: period.value }) }) // the back button undoes it
  const { data, error, loading, retry } = useApiEach<Player | Team>(ids.map((id) => period.path(`/${kind}/${id}`)))
  // While someone is added or removed, keep showing those we already have.
  const chosen = ids.map((id) => data?.find((d) => String(d?.id) === id)).filter((d) => d != null)
  const missing = !loading && !!data && chosen.length < ids.length
  const absent = chosen.filter((d) => !played(d.stats)).map((d) => d.name)
  const short = shortNames(chosen.map((d) => d.name))
  // Two have the stats between them, with the numbers beside the name of the stat. More are in columns, close to each other.
  const two = chosen.length === 2, layout = `grid items-center ${two ? "gap-x-3 sm:gap-x-6" : "gap-x-2 sm:gap-x-8"}`
  const paddingInline = two ? "1rem" : `max(1rem, calc((100% - ${170 + chosen.length * 232}px) / 2))`
  const columns = { paddingInline, gridTemplateColumns: two ? "minmax(0, 1fr) minmax(74px, 0.3fr) minmax(0, 1fr)" : `minmax(58px, 0.85fr) repeat(${chosen.length}, minmax(0, 1fr))` }
  const inRow = (label: ReactNode, cells: ReactNode[]) => two ? [cells[0], label, cells[1]] : [label, ...cells]

  return (
    <>
      <PageHead title="Compare" feature={<PeriodChoice />}
        tabs={<nav aria-label="Compare" className="flex gap-6">
          <Link to={link("/compare/players")} className="tab" aria-current={kind === "players" ? "page" : undefined}>Players</Link>
          <Link to={link("/compare/teams")} className="tab" aria-current={kind === "teams" ? "page" : undefined}>Teams</Link>
        </nav>} />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {chosen.map((d) => (
          <section key={d.id} aria-label={d.name} className="panel flex min-h-[92px] items-center gap-3 px-4 py-3"
            style={{ backgroundImage: `linear-gradient(110deg, color-mix(in oklab, ${teamColor(d.team)} 34%, transparent), transparent 85%)` }}>
            <div className="min-w-0 flex-1">
              <NameLink kind={kind} id={d.id} className="line-clamp-2 text-[16px] leading-tight font-bold">{d.name}</NameLink>
              <p className="mt-1 flex items-center gap-2 text-soft">{d.team && <TeamMark team={d.team} id={kind === "teams" ? d.id : (d as Player).team_id} />}{"position" in d ? d.position : period.value ? `${d.stats.W?.value}-${d.stats.L?.value}` : d.standing?.record}</p>
            </div>
            {(period.complete || d.stats[RATING]) && <TierBadge rating={d.stats[RATING]?.value} />}
            <button className="control px-2.5" aria-label={`Remove ${d.name}`} onClick={() => setIds(ids.filter((id) => id !== String(d.id)))}>×</button>
          </section>
        ))}
        {(ids.length < MOST || missing) && (
          <div className="flex min-h-[92px] flex-col justify-center rounded-lg border border-dashed border-line px-4 py-3">
            <Search kind={kind} label={`Add a ${one}`} exclude={chosen.map((d) => d.id)} onPick={(id) => setIds([...(loading ? ids : chosen.map((d) => String(d.id))), String(id)])} />
          </div>
        )}
      </div>
      {missing && <p role="status" className="mb-4 text-soft">{period.missing(kind === "teams" && period.earlier ? `Someone in this address did not play in ${period.value}, and is left out.` : "Someone in this address could not be found, and is left out.")}</p>}
      {absent.length > 0 && <p role="status" className="mb-4 text-soft">{period.earlier ? `Did not play in ${period.value}` : "Has not played this season"}: {absent.join(", ")}.</p>}
      {error ? <Failed error={error} retry={retry} missing="" />
      : loading && !chosen.length && ids.length ? <Loading />
        : chosen.length < 2 ? <p className="py-16 text-center text-soft">{chosen.length ? <>Add another {one} to compare with <NameLink kind={kind} id={chosen[0].id}>{chosen[0].name}</NameLink>.</> : `Add two ${one}s to start.`}</p>
        : (
          <section className="panel overflow-hidden" aria-busy={loading}>
            <div role="table" aria-label="Comparison">
              <div role="row" className={`sticky top-0 z-10 border-b border-line bg-raised py-2.5 ${layout}`} style={columns}>
                {inRow(<span key="stat" role="columnheader" className={`caps ${two ? "text-center" : ""}`}>Per game</span>,
                chosen.map((d, i) => <span key={d.id} role="columnheader" lang="en" className={`leading-tight font-bold wrap-break-word hyphens-auto ${two && i ? "text-left" : "text-right"} ${two ? "sm:text-[16px]" : "max-sm:text-[12px]"}`}>
                  <NameLink kind={kind} id={d.id}>{kind === "players" ? short[i] : <><TeamLogo team={d.team} className="mr-1.5 size-6 max-sm:size-4.5" /><span className="max-sm:hidden">{d.name}</span><span className="sm:hidden">{d.team}</span></>}</NameLink>
                </span>))}
              </div>
              {[...PLAYED[kind], ...PROFILE[kind].filter((part) => part.columns.some((c) => period.has(kind, c)))].map((part) => (
                <Fragment key={part.name}>
                  <div role="row"><div role="columnheader" aria-colspan={chosen.length + 1}><h2 className={`caps pt-5 pb-1.5 ${two ? "text-center" : ""}`} style={{ paddingInline }}>{part.name}</h2></div></div>
                  {part.columns.filter((c) => period.has(kind, c)).map((c) => {
                    const best = bestOf(chosen.map((d) => d.stats), c)
                    return (
                      <div key={c.stat} role="row" className={`py-1.5 hover:bg-raised ${layout}`} style={columns}>
                        {inRow(<span key="stat" role="rowheader" title={c.title} className={`font-semibold ${two ? "text-center" : ""}`}>{c.label}</span>,
                        chosen.map((d, i) => {
                          const s = d.stats[perGame(c)]
                          const percentile = s?.percentile ?? s?.would_be
                          const tier = c.plain || percentile == null ? undefined : tierOfStat(c.stat, s?.value, percentile)
                          const place = s?.rank ? `${s.rank} of ${s.of}`
                            : c.plain || s?.would_be == null ? "not ranked" : `better than ${Math.floor(s.would_be)}% of ranked players, but has too few minutes to be ranked`
                          return (
                            <span key={d.id} role="cell" title={`${d.name}: ${place}`} className={`flex items-center gap-3 ${two && i ? "flex-row-reverse" : ""} justify-end ${two ? `max-sm:flex-col-reverse max-sm:gap-1 ${i ? "max-sm:items-start" : "max-sm:items-end"}` : ""}`}>
                              {!c.plain && <span aria-hidden className={`h-2 flex-1 overflow-hidden rounded-full bg-raised ${two ? "flex max-sm:h-1.5 max-sm:w-full max-sm:flex-none" : "max-sm:hidden"} ${two && !i ? "justify-end" : ""}`}>
                                {tier && <span className="grow-bar block h-full rounded-full" style={{ width: `${Math.max(percentile!, 1.5)}%`, background: tier.color }} />}
                              </span>}
                              <span className={`w-16 rounded px-1.5 py-0.5 tabular-nums ${two && i ? "text-left" : "text-right"} ${best[i] ? "bg-accent font-bold text-on-accent" : "text-soft"}`}>
                                {format(s?.value, c.format)}{s?.value == null ? "" : unit(c.format)}{best[i] && <span className="sr-only"> best</span>}
                              </span>
                            </span>
                          )
                        }))}
                      </div>
                    )
                  })}
                </Fragment>
              ))}
            </div>
            <div className="mt-4 border-t border-line px-4 py-3"><ReadMore /></div>
          </section>
        )}
    </>
  )
}
