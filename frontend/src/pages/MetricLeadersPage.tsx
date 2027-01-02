import { Link, Navigate, useParams } from "react-router"
import { schemaText } from "../lib/schema"
import { LeaderLinks } from "../components/LeaderLinks"
import { NameLink } from "../components/Names"
import { Failed, isMissing, Loading, PageHead, usePageTitle, useServerSummary } from "../components/Page"
import { TeamLogo } from "../components/TeamMark"
import { useApi, type Kind } from "../lib/api"
import { leaderPages, leaderPath } from "../lib/leaderPages"

type Leaderboard = {
  kind: Kind; metric: string; season: string; latest: string
  seasons: string[] // the latest first
  label: string; definition: string; qualification: string; stat: string
  unit: string // the short name of the stat
  schema: object; related: string[]; glossary: string
  rows: { rank: number; id: number; name: string; team: string; team_id: number; value: string; games: number }[]
}

const HEAD = "border-b border-line px-2 py-2 caps max-sm:px-1.5"
const CELL = "border-b border-row px-2 py-2 max-sm:px-1.5"

/** The leaders in one stat, in this season or an earlier one. */
export default function MetricLeadersPage({ kind }: { kind: Kind }) {
  const { metric = "", season } = useParams()
  const { data, error, retry } = useApi<Leaderboard>(`/leaderboards/${[kind, metric, ...(season ? [season] : [])].map(encodeURIComponent).join("/")}`)
  const past = data && data.season !== data.latest ? data.season : undefined
  const page = leaderPages(kind).find((p) => p.metric === metric)
  const name = (label: string) => `NBA ${kind === "teams" ? "Team " : ""}${label} Leaders`
  const title = data ? `${name(data.label)}, ${data.season}` : error && isMissing(error) ? "Page not found" : undefined
  usePageTitle(title)
  const summary = useServerSummary() // has the title too
  if (error) return (
    <>
      {(!summary || isMissing(error)) && <PageHead title={title ?? name(page?.label ?? "Stat")} />}
      <Failed error={error} retry={retry} missing="There are no leaders for this stat and season." />
      {isMissing(error) && <p className="text-center"><Link to={`/leaders/${kind}`} className="text-accent hover:underline">See all leaders</Link></p>}
    </>
  )
  if (!data) return <Loading />
  if (season === data.latest) return <Navigate to={leaderPath(kind, metric)} replace /> // one address for this season
  const { label, unit, rows } = data, group = kind === "players" ? "Player leaders" : "Team leaders"
  const query = past ? `?season=${past}` : ""
  return (
    <>
      {data.schema && <script type="application/ld+json" data-schema="leaders" dangerouslySetInnerHTML={{ __html: schemaText(data.schema) }} />}
      <nav aria-label="Breadcrumb" className="mb-3 text-[13px] text-soft">
        <ol className="flex flex-wrap gap-x-2">
          <li><Link to="/" className="hover:text-ink hover:underline">Home</Link></li>
          <li><span aria-hidden className="mr-2">›</span><Link to={`/leaders/${kind}${query}`} className="hover:text-ink hover:underline">{group}</Link></li>
          <li><span aria-hidden className="mr-2">›</span>{past ? <Link to={leaderPath(kind, metric)} className="hover:text-ink hover:underline">{label}</Link> : <span aria-current="page" className="text-ink">{label}</span>}</li>
          {past && <li><span aria-hidden className="mr-2">›</span><span aria-current="page" className="text-ink">{past}</span></li>}
        </ol>
      </nav>
      <PageHead title={title} text={<><p>{data.definition}</p>{data.qualification && <p className="mt-1 text-[13px]">{data.qualification}</p>}</>} />
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="panel min-w-0 overflow-hidden" aria-label={`${label} leaders`}>
          {!rows.length ? <p className="py-16 text-center text-soft">Nobody has played enough yet.</p> : (
            <div className="overflow-x-auto px-2 pt-1 sm:px-4" tabIndex={0} role="region" aria-label={`Table of ${label} leaders`}>
              <table className="w-full border-separate border-spacing-0">
                <thead>
                  <tr>
                    <th scope="col" className={`${HEAD} w-10 text-right`}><span aria-hidden>#</span><span className="sr-only">Rank</span></th>
                    <th scope="col" className={`${HEAD} text-left`}>{kind === "players" ? "Player" : "Team"}</th>
                    {kind === "players" && <th scope="col" className={`${HEAD} text-left`}>Team</th>}
                    <th scope="col" title={label} className={`${HEAD} text-right`}>{unit}</th>
                    <th scope="col" title="Games played" className={`${HEAD} text-right`}>GP</th>
                    {past && kind === "players" && <th scope="col" className={`${HEAD} text-right max-sm:hidden`}>All seasons</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const team = r.team_id
                    return (
                      <tr key={r.id} className="hover:bg-raised">
                        <td className={`${CELL} text-right text-soft`}>{r.rank}</td>
                        <th scope="row" className={`${CELL} text-left font-bold`}>
                          {kind === "teams" && <TeamLogo team={r.team} className="mr-2 size-5" />}<NameLink kind={kind} id={r.id} season={past}>{r.name}</NameLink>
                        </th>
                        {kind === "players" && <td className={`${CELL} text-[12px] font-bold`}>{team ? <NameLink kind="teams" id={team} season={past}>{r.team}</NameLink> : r.team}</td>}
                        <td className={`${CELL} text-right font-bold whitespace-nowrap`}>{r.value}</td>
                        <td className={`${CELL} text-right text-soft`}>{r.games}</td>
                        {past && kind === "players" && <td className={`${CELL} text-right max-sm:hidden`}><Link to={`/players/${r.id}`} aria-label={`Seasons of ${r.name}`} className="text-soft hover:text-ink hover:underline">Seasons</Link></td>}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="flex flex-wrap justify-between gap-x-4 gap-y-1 px-4 py-3 text-[13px] text-soft">
            <span>Source: NBA.com</span>
            <Link className="hover:text-ink hover:underline" to={data.glossary}>What the stat means</Link>
            {page?.category && page.column && <Link to={`/${kind}?view=${page.category.id}&sort=${page.column.stat}${past ? `&season=${past}` : ""}`} className="hover:text-ink hover:underline">All {kind} and more stats ›</Link>}
          </p>
        </section>
        <div className="grid min-w-0 gap-4">
          {data.seasons.length > 1 && (
            <nav aria-label="Seasons" className="panel p-4">
              <h2 className="mb-2.5">Seasons</h2>
              <div className="flex flex-wrap gap-1">
                {data.seasons.map((s) => (
                  <Link key={s} to={leaderPath(kind, metric, s === data.latest ? undefined : s)} aria-current={s === data.season ? "page" : undefined}
                    className={`rounded px-2 py-1 font-semibold tabular-nums ${s === data.season ? "bg-accent text-on-accent" : "text-soft hover:bg-raised hover:text-ink"}`}>{s}</Link>
                ))}
              </div>
            </nav>
          )}
          <LeaderLinks kind={kind} season={past} current={metric} available={data.related} className="panel p-4" />
        </div>
      </div>
    </>
  )
}
