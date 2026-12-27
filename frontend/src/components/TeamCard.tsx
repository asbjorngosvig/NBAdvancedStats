import type { Stat, Team } from "../lib/api"
import { ordinal } from "../lib/format"
import { teamName } from "../lib/teams"
import { RATING, tierOf } from "../lib/tiers"
import { ProfileCard } from "./ProfileCard"
import { OverallRating } from "./Tier"

/** The place in the league in offense and defense, per 100 possessions. */
function Places({ offense, defense }: { offense: Stat | undefined; defense: Stat | undefined }) {
  if (!offense?.rank || !defense?.rank) return null
  return (
    <dl className="grid grid-cols-[auto_auto] items-baseline gap-x-3 text-[14px]" title="Place in the league in points scored and allowed per 100 possessions">
      {([["Offense", offense], ["Defense", defense]] as const).map(([name, stat]) => [
        <dt key={name} className="text-soft">{name}</dt>,
        <dd key={`${name} value`} className="text-right font-bold tabular-nums">
          <span aria-hidden className="mr-1.5 inline-block size-2 rounded-full" style={{ background: tierOf(stat.percentile)?.color }} />{ordinal(stat.rank!)}
        </dd>,
      ])}
    </dl>
  )
}

/** The top of a team's page, like the one of a player. */
export function TeamCard({ team }: { team: Team }) {
  const s = team.standing, name = teamName(team.name)
  return (
    <ProfileCard team={team.team} mark={team.team} name={name} compare={`/compare/teams?ids=${team.id}`}
      about={s ? [<strong>{s.record}</strong>, `${ordinal(s.conference_rank)} in the ${s.conference}`] : []}
      rating={<><OverallRating stat={team.stats[RATING]} /><Places offense={team.stats.ORTG} defense={team.stats.DRTG} /></>}
      facts={s ? [["Division", s.division], ["Home", s.home], ["Road", s.road], ["Last ten", s.last_10], ["Streak", s.streak]] : []} />
  )
}
