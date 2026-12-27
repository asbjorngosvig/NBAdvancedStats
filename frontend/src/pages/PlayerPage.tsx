import { useParams } from "react-router"
import GameChart from "../components/GameChart"
import { Failed, Loading, PanelFailed, usePageTitle } from "../components/Page"
import { PlayerCard } from "../components/PlayerCard"
import { PlayerBars, ProfilePanel } from "../components/Profile"
import { GameLog, OnOff, PlayTypes, ShotZones, type GameRow } from "../components/Sections"
import { NextGame } from "../components/NextGame"
import { RecentGames } from "../components/RecentGames"
import { useApi, type Player } from "../lib/api"

export default function PlayerPage() {
  const id = useParams().id ?? ""
  const { data: player, error, retry } = useApi<Player>(`/players/${encodeURIComponent(id)}`)
  const games = useApi<{ rows: GameRow[] }>(player ? `/players/${player.id}/games` : null)
  usePageTitle(player?.name)
  if (error) return <Failed error={error} retry={retry} missing="This player has not played this season." />
  if (!player) return <Loading />
  return (
    <>
      <PlayerCard player={player} />
      <div className={games.data?.rows.length ? "lg:grid lg:grid-cols-[232px_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-4" : ""}>
        <div><PlayerBars player={player} /></div>
        {player.team_id && <NextGame team={player.team_id} />}
        <RecentGames rows={games.data?.rows} />
      </div>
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
