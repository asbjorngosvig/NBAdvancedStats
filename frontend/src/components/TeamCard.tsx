import type { Stat, Team } from "../lib/api"
import { ordinal } from "../lib/format"
import { usePeriod } from "../lib/period"
import { teamName } from "../lib/teams"
import { RATING, tierOf } from "../lib/tiers"
import { MyTeamButton } from "./MyTeam"
import { ProfileCard } from "./ProfileCard"
import { OverallRating, Streak } from "./Tier"

/** The place in the league in offense and defense, per 100 possessions. */
function Places({ offense, defense }: { offense: Stat | undefined; defense: Stat | undefined }) {
  if (!offense?.rank || !defense?.rank) return null
  return (
    <dl className="grid grid-cols-[auto_auto] items-baseline gap-x-3 text-[14px]" title="League rank in points scored and allowed per 100 possessions">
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
  const s = team.standing, name = teamName(team.name), period = usePeriod()
  const { W, L, GP } = team.stats, place = s && `${ordinal(s.conference_rank)} in the ${s.conference}`
  const record = <strong>{W?.value}-{L?.value}</strong>
  return (
    <ProfileCard team={team.team} mark={team.team} behind={team.team} name={name} action={<MyTeamButton id={team.id} name={team.name} />} compare={`/compare/teams?ids=${team.id}`}
      about={period.last10 ? [record, `Last ${GP?.value} games`] : s ? [<strong>{s.record}</strong>, place] : period.earlier ? [record, team.season] : []}
      rating={<><OverallRating stat={team.stats[RATING]} /><Places offense={team.stats.ORTG} defense={team.stats.DRTG} /></>}
      facts={!s ? [] : period.last10 ? [["Season", s.record], ["Place", place!], ["Division", s.division], ["Streak", <Streak text={s.streak} />]] : [["Division", s.division], ["Home", s.home], ["Road", s.road], ["Last ten", s.last_10], ["Streak", <Streak text={s.streak} />]]} />
  )
}
