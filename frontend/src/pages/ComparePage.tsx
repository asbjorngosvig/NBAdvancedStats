import { Fragment, type CSSProperties, type ReactNode } from "react"
import { Link, useSearchParams } from "react-router"
import { Failed, Loading, PageHead, usePageTitle } from "../components/Page"
import { PeriodChoice } from "../components/PeriodChoice"
import { played } from "../components/Profile"
import { Search } from "../components/Search"
import { NameLink } from "../components/Names"
import { StatName, useStatGroup } from "../components/StatName"
import { TeamLogo, TeamMark } from "../components/TeamMark"
import { TierBadge } from "../components/Tier"
import { usePeriod, usePeriodLink } from "../lib/period"
import { useApiEach, type Kind, type Player, type Stats, type Team } from "../lib/api"
import { explainNumbers } from "../lib/explain"
import { format, unit } from "../lib/format"
import { perGame, PLAYED, PROFILE } from "../lib/profile"
import type { Column } from "../lib/stats"
import { teamColor, teamName } from "../lib/teams"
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
  const period = usePeriod(), link = usePeriodLink(), group = useStatGroup<HTMLDivElement>()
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
  const crowded = chosen.length === MOST // on phones the names then need the whole width of their cards
  // Two have the stats between them, with the numbers beside the name of the stat. More are in columns, close to each other.
  const two = chosen.length === 2, layout = `grid items-center ${two ? "gap-x-3 sm:gap-x-6" : "gap-x-2 sm:gap-x-8"}`
  const paddingInline = two ? "1rem" : `max(1rem, calc((100% - ${170 + chosen.length * 232}px) / 2))`
  const columns = { paddingInline, gridTemplateColumns: two ? "minmax(0, 1fr) minmax(74px, 0.3fr) minmax(0, 1fr)" : `minmax(58px, 0.85fr) repeat(${chosen.length}, minmax(0, 1fr))` }
  const inRow = (label: ReactNode, cells: ReactNode[]) => two ? [cells[0], label, cells[1]] : [label, ...cells]

  return (
    <>
      <PageHead title="Compare" feature={<PeriodChoice />}
        tabs={<><nav aria-label="Compare" className="flex gap-6">
          <Link to={link("/compare/players")} className="tab" aria-current={kind === "players" ? "page" : undefined}>Players</Link>
          <Link to={link("/compare/teams")} className="tab" aria-current={kind === "teams" ? "page" : undefined}>Teams</Link>
        </nav>{kind === "players" && two && <Link to={link(`/diagrams?type=duel&ids=${chosen.map((d) => d.id).join(",")}`)} className="ml-auto self-center rounded-md font-semibold whitespace-nowrap text-accent hover:underline">Make a graphic</Link>}</>} />
      {/* On phones the cards are small and beside each other, so that the first numbers are on the first screen. */}
      <div className="mb-4 grid gap-3 max-sm:mb-3 max-sm:grid-cols-[repeat(var(--cards),minmax(0,1fr))] max-sm:gap-2 sm:grid-cols-2 lg:grid-cols-4" style={{ "--cards": chosen.length || 1 } as CSSProperties}>
        {chosen.map((d, i) => (
          <section key={d.id} aria-label={d.name} className={`panel relative flex items-center gap-3 max-sm:gap-1 max-sm:p-2 ${crowded ? "max-sm:flex-col-reverse max-sm:items-stretch max-sm:justify-end max-sm:px-1" : ""} sm:min-h-[92px] sm:px-4 sm:py-3`}
            style={{ backgroundImage: `linear-gradient(110deg, color-mix(in oklab, ${teamColor(d.team)} 34%, transparent), transparent 85%)` }}>
            {crowded && <TeamLogo team={d.team} className="absolute top-1.5 left-1.5 size-5 sm:hidden" />}
            <div className={`min-w-0 flex-1 ${crowded ? "max-sm:flex-none" : ""}`}>
              <NameLink kind={kind} id={d.id} className={`line-clamp-2 text-[16px] leading-tight font-bold ${crowded ? "max-sm:text-[11px] max-sm:tracking-tight" : "max-sm:text-[12.5px]"}`}><span lang="en" className="hyphens-auto wrap-break-word sm:hidden" aria-hidden>{kind === "players" ? short[i] : teamName(d.name)[1]}</span><span className="max-sm:sr-only">{d.name}</span></NameLink>
              <p className="mt-1 flex items-center gap-2 text-soft max-sm:hidden">{d.team && <TeamMark team={d.team} id={kind === "teams" ? d.id : (d as Player).team_id} />}{"position" in d ? d.position : period.value ? `${d.stats.W?.value}-${d.stats.L?.value}` : d.standing?.record}</p>
            </div>
            {(period.complete || d.stats[RATING]) && <span className="flex max-sm:hidden"><TierBadge rating={d.stats[RATING]?.value} /></span>}
            <button className={`control px-2.5 max-sm:-my-1 max-sm:-mr-1 max-sm:h-8 max-sm:bg-transparent max-sm:px-1.5 ${crowded ? "max-sm:h-7 max-sm:self-end" : ""}`} aria-label={`Remove ${d.name}`} onClick={() => setIds(ids.filter((id) => id !== String(d.id)))}>×</button>
          </section>
        ))}
        {(ids.length < MOST || missing) && (
          <div className="flex flex-col justify-center max-sm:col-span-full sm:min-h-[92px] sm:rounded-lg sm:border sm:border-dashed sm:border-line sm:px-4 sm:py-3">
            <Search kind={kind} label={`Add a ${one}`} exclude={chosen.map((d) => d.id)} onPick={(id) => setIds([...(loading ? ids : chosen.map((d) => String(d.id))), String(id)])} />
          </div>
        )}
      </div>
      {missing && <p role="status" className="mb-4 text-soft">{period.missing(kind === "teams" && period.earlier ? `Someone in this address did not play in ${period.value}, and is left out.` : "One of the players or teams could not be found.")}</p>}
      {absent.length > 0 && <p role="status" className="mb-4 text-soft">{period.earlier ? `Did not play in ${period.value}` : "Has not played this season"}: {absent.join(", ")}.</p>}
      {error ? <Failed error={error} retry={retry} missing="" />
      : loading && !chosen.length && ids.length ? <Loading />
        : chosen.length < 2 ? <p className="py-16 text-center text-soft">{chosen.length ? <>Add another {one} to compare with <NameLink kind={kind} id={chosen[0].id}>{chosen[0].name}</NameLink>.</> : `Add two ${one}s to start.`}</p>
        : (
          <section className="panel overflow-clip" aria-busy={loading}>{/* not hidden, or the names would not stay at the top */}
            <div {...group} role="table" aria-label="Comparison">
              <div role="row" className={`sticky top-0 z-10 border-b border-line bg-raised py-2.5 ${layout}`} style={columns}>
                {inRow(<span key="stat" role="columnheader" className={`caps ${two ? "text-center" : ""}`}>Per game</span>,
                chosen.map((d, i) => <span key={d.id} role="columnheader" lang="en" className={`leading-tight font-bold wrap-break-word hyphens-auto ${two && i ? "text-left" : "text-right"} ${two ? "sm:text-[16px]" : crowded ? "max-sm:text-[11px] max-sm:tracking-tight" : "max-sm:text-[12px]"}`}>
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
                        {inRow(<span key="stat" role="rowheader" aria-label={c.label} title={c.title} className={`relative font-semibold ${two ? "text-center" : ""}`}>
                          <StatName cover className="after:-inset-y-1.5!" label={c.label} about={explainNumbers(kind, c, chosen.map((d, i) => ({ id: d.id, name: short[i], value: d.stats[perGame(c)]?.value, place: d.stats[perGame(c)] })))} /></span>,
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
          </section>
        )}
    </>
  )
}
