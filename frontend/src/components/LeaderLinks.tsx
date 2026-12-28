import { Link } from "react-router"
import type { Kind } from "../lib/api"
import { leaderPages, leaderPath } from "../lib/leaderPages"
import { RATINGS } from "../lib/tiers"

/** Links to the leaders in every stat that has a page of its own. With an earlier `season` they lead to that season,
 *  without the stats that not every earlier season has. `current` is the stat of this page. */
export function LeaderLinks({ kind, season, current, available, className = "" }: { kind: Kind; season?: string; current?: string; available?: string[]; className?: string }) {
  const pages = leaderPages(kind).filter(({ metric, column }) => metric !== current && (!available || available.includes(metric))
    && (!season || !column || (column.group === "calculated" && !(kind === "players" && RATINGS.includes(column.stat)))))
  if (!pages.length) return null
  return (
    <nav aria-label="Leaders by stat" className={className}>
      <h2 className="mb-2.5">Leaders by stat</h2>
      <div className="flex flex-wrap gap-2">
        {pages.map(({ metric, label }) => <Link key={metric} to={leaderPath(kind, metric, season)} className="control flex items-center">{label}</Link>)}
      </div>
    </nav>
  )
}
