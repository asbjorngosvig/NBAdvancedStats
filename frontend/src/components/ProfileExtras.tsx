import { Link, useLocation } from "react-router"
import type { Kind } from "../lib/api"
import { leaderPath } from "../lib/leaderPages"
import { usePeriod } from "../lib/period"
import { schemaContext, schemaText } from "../lib/schema"
import { metadata } from "../lib/searchPages"

/** Who the page is about, for search engines. The same as in `profile_html.py`, and only on the address that they should
 *  know, so not for another season or category. Being a part of the page, it leaves together with it. */
export function ProfileSchema({ kind, name }: { kind: Kind; name: string }) {
  const { pathname, search } = useLocation(), { canonical } = metadata(pathname, search, name)
  if (!canonical) return null
  const about = { "@context": schemaContext, "@type": kind === "players" ? "Person" : "SportsTeam", name, url: canonical, ...(kind === "teams" && { sport: "Basketball" }) }
  return <script type="application/ld+json" data-schema="profile" dangerouslySetInnerHTML={{ __html: schemaText(about) }} />
}

const LEADERS: Record<Kind, [name: string, metric: string][]> = {
  players: [["TS%", "true-shooting-percentage"], ["PER", "per"]],
  teams: [["Offensive rating", "offensive-rating"], ["Defensive rating", "defensive-rating"]],
}

/** From a profile to the best in the league in two stats, in the season of the page. */
export function ProfileLeaders({ kind }: { kind: Kind }) {
  const { earlier, value } = usePeriod()
  return (
    <nav aria-label="League leaders" className="-mt-1 mb-4 flex flex-wrap gap-x-4 gap-y-1 px-1 text-[14px]">
      <span className="text-soft">League leaders</span>
      {LEADERS[kind].map(([name, metric]) => <Link key={metric} to={leaderPath(kind, metric, earlier ? value : undefined)} className="text-accent underline">{name}</Link>)}
    </nav>
  )
}
