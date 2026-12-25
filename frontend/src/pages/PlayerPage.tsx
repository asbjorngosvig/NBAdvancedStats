import { useParams } from "react-router"
import GameChart from "../components/GameChart"
import { Failed, Loading, PanelFailed, usePageTitle } from "../components/Page"
import { Headline, ProfilePanel } from "../components/Profile"
import { GameLog, OnOff, PlayTypes, ShotZones, type GameRow } from "../components/Sections"
import { TeamMark } from "../components/TeamMark"
import { useApi, type Player } from "../lib/api"
import { ordinal } from "../lib/format"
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
      <header className="mb-5 border-l-4 pl-4" style={{ borderColor: teamColor(player.team) }}>
        <h1>{player.name}</h1>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-soft">
          {player.team && <TeamMark team={player.team} id={player.team_id} className="text-ink" />}
          {describe(player).map((part) => <span key={part}>{part}</span>)}
          {earlier.length > 0 && <span>Also played for {earlier.join(", ")} this season</span>}
        </p>
      </header>
      <Headline kind="players" stats={player.stats} />
      <ProfilePanel kind="players" stats={player.stats}
        note={player.qualified ? undefined : "Percentiles need at least 10 minutes per team game."} />
      {games.error && <PanelFailed title="Games" error={games.error} retry={games.retry} />}
      {!!games.data?.rows.length && <GameChart rows={games.data.rows} />}
      <div className="gap-6 lg:columns-2 [&>*]:mb-6 [&>*]:break-inside-avoid">
        <ShotZones kind="players" id={id} />
        <PlayTypes kind="players" id={id} />
        <OnOff kind="players" id={id} />
      </div>
      {!!games.data?.rows.length && <GameLog rows={games.data.rows} kind="players" />}
    </>
  )
}
