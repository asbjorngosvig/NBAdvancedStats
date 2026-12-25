import { useState, type ReactNode } from "react"
import { Link } from "react-router"
import { Logo } from "../components/Header"
import { usePageTitle } from "../components/Page"
import { Search } from "../components/Search"
import { TeamMark } from "../components/TeamMark"
import { TierBadge } from "../components/Tier"
import { useApi, type Kind, type Loaded, type StandingRow, type Table } from "../lib/api"
import { format } from "../lib/format"
import { titleOf } from "../lib/stats"
import { TIER_STAT } from "../lib/tiers"

function Card({ title, to, edge, loaded, children }: { title: string; to: string; edge: string; loaded: Loaded<unknown>; children: ReactNode }) {
  return (
    <section className="panel flex min-h-[290px] min-w-0 flex-col overflow-hidden" style={{ borderBottom: `3px solid ${edge}` }}>
      <h2 className="border-b border-line text-center">
        <Link to={to} className="block py-2.5 hover:text-accent">{title} <span aria-hidden className="text-soft">›</span></Link>
      </h2>
      {loaded.error ? (
        <p role="alert" className="m-auto p-4 text-center text-soft">Could not be loaded. <button className="control ml-1 text-ink" onClick={loaded.retry}>Try again</button></p>
      ) : children}
    </section>
  )
}

const ROW = "flex items-center gap-3 px-4 py-2 not-last:border-b border-line hover:bg-raised"

function Best({ kind, title, edge, format: note }: { kind: Kind; title: string; edge: string; format: string }) {
  const { stat, why } = TIER_STAT[kind]
  const loaded = useApi<Table>(`/${kind}?columns=${stat}&sort=${stat}&limit=5&percentiles=true${kind === "players" ? "&qualified=true" : ""}`)
  return (
    <Card title={title} to={`/${kind}`} edge={edge} loaded={loaded}>
      <p className="caps flex justify-between px-4 pt-2.5 pb-1"><span>{kind === "players" ? "Player" : "Team"}</span><span title={titleOf(kind, stat)}>{note}</span></p>
      <ol>
        {loaded.data?.rows.map((r) => (
          <li key={r.id}>
            <Link to={`/${kind}/${r.id}`} className={ROW}>
              <TeamMark team={r.team} />
              <span className="truncate font-semibold">{r.name}</span>
              <span className="ml-auto"><TierBadge percentile={r.percentiles?.[stat]} why={why} /></span>
              <span className="w-11 text-right font-semibold tabular-nums">{format(r[stat], "signed")}</span>
            </Link>
          </li>
        ))}
      </ol>
    </Card>
  )
}

function TopOfConference() {
  const [conference, setConference] = useState("East")
  const loaded = useApi<{ rows: StandingRow[] }>("/standings")
  return (
    <Card title="Standings" to="/standings" edge="var(--tier-a)" loaded={loaded}>
      <div role="tablist" aria-label="Conference" className="grid grid-cols-2 border-b border-line">
        {["East", "West"].map((c) => <button key={c} role="tab" aria-selected={c === conference} className="tab py-1.5!" onClick={() => setConference(c)}>{c}</button>)}
      </div>
      <ol>
        {loaded.data?.rows.filter((r) => r.conference === conference).slice(0, 5).map((r) => (
          <li key={r.id}>
            <Link to={`/teams/${r.id}`} className={ROW}>
              <span className="w-3 text-right text-soft tabular-nums">{r.conference_rank}</span>
              <TeamMark team={r.team} />
              <span className="truncate font-semibold">{r.name}</span>
              <span className="ml-auto font-semibold tabular-nums">{r.record}</span>
            </Link>
          </li>
        ))}
      </ol>
    </Card>
  )
}

export function HomePage() {
  usePageTitle()
  return (
    <>
      <div className="mx-auto max-w-[620px] pt-6 pb-10 text-center sm:pt-12 sm:pb-14">
        <h1 className="mb-6 flex items-center justify-center gap-3 text-[34px] font-extrabold sm:text-[46px]"><Logo className="size-10 sm:size-13" />NBAdvancedStats</h1>
        <Search big />
      </div>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
        <Best kind="players" title="Best players" edge="var(--tier-sp)" format="BPM" />
        <Best kind="teams" title="Best teams" edge="var(--tier-s)" format="Adj. net" />
        <TopOfConference />
      </div>
    </>
  )
}
