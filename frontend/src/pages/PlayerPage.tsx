import { Link, useParams } from "react-router"
import GameChart from "../components/GameChart"
import { Failed, Loading, PageHead, PanelFailed, usePageTitle } from "../components/Page"
import { Headline, ProfilePanel } from "../components/Profile"
import { GameLog, OnOff, PlayTypes, ShotZones, type GameRow } from "../components/Sections"
import { TeamNames } from "../components/Names"
import { NextGame } from "../components/NextGame"
import { TeamMark } from "../components/TeamMark"
import { useApi, type Player } from "../lib/api"
import { format, ordinal } from "../lib/format"
import { RATING } from "../lib/tiers"
import { OverallRating, RatingParts } from "../components/Tier"
import { teamColor } from "../lib/teams"

export function describe(p: Player): string[] {
  const { year, round, pick } = p.draft
  return [
    p.position, p.number && `#${p.number}`, p.age && `${p.age} years`, p.height && `${p.height.replace("-", "′")}″`,
    p.weight && `${p.weight} lb`, p.college && p.college !== "None" ? p.college : p.country,
    pick && round ? `${ordinal(pick)} pick in ${year}` : year ? `Drafted ${year}` : "Undrafted",
  ].filter((part): part is string => !!part)
}

export default function PlayerPage() {
  const id = useParams().id ?? ""
  const { data: player, error, retry } = useApi<Player>(`/players/${encodeURIComponent(id)}`)
  const games = useApi<{ rows: GameRow[] }>(player ? `/players/${player.id}/games` : null)
  usePageTitle(player?.name)
  if (error) return <Failed error={error} retry={retry} missing="This player has not played this season." />
  if (!player) return <Loading />
  const earlier = player.teams_this_season.filter((t) => t !== player.team)
  return (
    <>
      <PageHead title={player.name} edge={teamColor(player.team)}
        feature={<div className="flex flex-wrap items-center gap-4"><Link to={`/compare/players?ids=${player.id}`} className="control inline-flex items-center">Compare</Link><OverallRating stat={player.stats[RATING]} /><RatingParts offense={player.stats.OFFENSE_RATING} defense={player.stats.DEFENSE_RATING} /></div>} text={
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {player.team && <TeamMark team={player.team} id={player.team_id}/>}
          {describe(player).map((part) => <span key={part}>{part}</span>)}
          <span>{player.stats.GP?.value ? `${player.stats.GP.value} ${player.stats.GP.value === 1 ? "game" : "games"}, ${format(player.stats.MIN_PG?.value, "one")} minutes per game` : "No games this season"}</span>
          {earlier.length > 0 && <span>Also played for <TeamNames teams={earlier} /> this season</span>}
        </p>} />
      <Headline kind="players" stats={player.stats} />
      {player.team_id && <NextGame team={player.team_id} />}
      <ProfilePanel kind="players" stats={player.stats}
        note={player.qualified ? undefined : "No rating or percentiles yet. They need at least 10 minutes per team game."} />
      {games.error && <div className="mb-4"><PanelFailed title="Games" error={games.error} retry={games.retry} /></div>}
      {!!games.data?.rows.length && <GameChart rows={games.data.rows} />}
      <div className="gap-4 lg:columns-2 [&>*]:break-inside-avoid [&>*+*]:mt-4">
        <ShotZones kind="players" id={id} />
        <PlayTypes kind="players" id={id} />
        <OnOff kind="players" id={id} />
      </div>
      {!!games.data?.rows.length && <GameLog rows={games.data.rows} kind="players" />}
    </>
  )
}
