import { useParams } from "react-router"
import GameChart from "../components/GameChart"
import { Failed, Loading, PanelFailed, usePageTitle } from "../components/Page"
import { PeriodBar } from "../components/PeriodChoice"
import { PlayerCard } from "../components/PlayerCard"
import { played, PlayerBars, ProfilePanel } from "../components/Profile"
import { GameLog, OnOff, PlayTypes, ShotZones, type GameRow } from "../components/Sections"
import { NameLink } from "../components/Names"
import { NextGame } from "../components/NextGame"
import { RecentGames } from "../components/RecentGames"
import { useApi, type Player } from "../lib/api"
import { usePeriod } from "../lib/period"

/** Instead of the stats, for someone who was injured, had not begun or had left. Leads to the last season that has some. */
function NotPlayed({ player, when }: { player: Player; when: string }) {
  const last = player.seasons?.[0]
  return (
    <p className="panel mb-4 px-4 py-6 text-center">
      {player.name} {when}.{last && <> <NameLink kind="players" id={player.id} season={last} className="text-accent underline">See {last}</NameLink></>}
    </p>
  )
}

export default function PlayerPage() {
  const id = useParams().id ?? "", period = usePeriod()
  const { data: player, error, retry } = useApi<Player>(period.path(`/players/${encodeURIComponent(id)}`))
  const games = useApi<{ rows: GameRow[] }>(player && (period.complete || period.last10) ? period.path(`/players/${player.id}/games`) : null)
  usePageTitle(player && period.title(player.name))
  const has = !!player && played(player.stats)
  return (
    <>
      <PeriodBar only={player?.seasons}>{has && (period.last10 ? "Shot zones, play types and on/off are only for the whole season."
        : !period.complete && "Games, shot zones, play types and on/off are only for this season.")}</PeriodBar>
      {error ? <Failed error={error} retry={retry} missing={period.missing(period.value ? "This player could not be found." : "This player has not played this season.")} />
      : !player ? <Loading /> : <>
        <PlayerCard player={player} />
        {!has && <NotPlayed player={player} when={period.earlier ? `did not play in ${player.season}` : "has not played this season"} />}
        <RecentGames rows={games.data?.rows}>
          <div><PlayerBars player={player} /></div>
          {!period.earlier && player.team_id && <NextGame team={player.team_id} />}
        </RecentGames>
        {has && <ProfilePanel kind="players" stats={player.stats} note={player.qualified ? undefined
          : period.last10 ? "No percentiles. They need at least 100 minutes in ten games."
          : period.complete ? "No rating or percentiles yet. They need at least 10 minutes per team game."
          : "No percentiles. They need at least 10 minutes per team game."} />}
        {games.error && <div className="mb-4"><PanelFailed title="Games" error={games.error} retry={games.retry} /></div>}
        {!!games.data?.rows.length && <GameChart rows={games.data.rows} averageName={period.last10 ? "Average" : "Season average"} />}
        {has && period.complete && <div className="gap-4 lg:columns-2 [&>*]:break-inside-avoid [&>*+*]:mt-4">
          <ShotZones kind="players" id={id} />
          <PlayTypes kind="players" id={id} />
          <OnOff kind="players" id={id} />
        </div>}
        {!!games.data?.rows.length && <GameLog rows={games.data.rows} kind="players" player={player.id} />}
      </>}
    </>
  )
}
