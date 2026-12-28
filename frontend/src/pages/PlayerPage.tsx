import { useParams } from "react-router"
import { PlayerSeason } from "../components/EveryGame"
import GameChart from "../components/GameChart"
import { Failed, Loading, PanelFailed, usePageTitle } from "../components/Page"
import { PeriodBar } from "../components/PeriodChoice"
import { PlayerCard, PlayerFacts } from "../components/PlayerCard"
import { played, PlayerBars, ProfilePanel } from "../components/Profile"
import { GameLog, OnOff, PlayTypes, ShotZones, useHasShots, type GameRow } from "../components/Sections"
import { NameLink } from "../components/Names"
import { NextGame } from "../components/NextGame"
import { RecentGames } from "../components/RecentGames"
import { SeasonHighs } from "../components/SeasonHighs"
import { SeasonTable } from "../components/SeasonTable"
import { Section, SectionBar } from "../components/SectionBar"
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
  const withGames = period.complete || period.last10, thisSeason = !period.earlier && !period.last10
  const games = useApi<{ rows: GameRow[] }>(player && withGames ? period.path(`/players/${player.id}/games`) : null)
  usePageTitle(player && period.title(player.name))
  const has = !!player && played(player.stats)
  const rows = games.data?.rows ?? [], hasGames = has && withGames && (!games.data || rows.length > 0)
  const hasShots = useHasShots("players", id, has && period.complete)
  const parts = [has && "Stats", hasGames && "Games", hasShots && "Shots", (player?.seasons?.length ?? 0) > 1 && "Seasons", hasGames && !games.error && "Game log"].filter((part) => part !== false)
  return (
    <>
      <PeriodBar only={player?.seasons} />
      {error ? <Failed error={error} retry={retry} missing={period.missing(period.value ? "This player could not be found." : "This player has not played this season.")} />
      : !player ? <Loading /> : <>
        <PlayerCard player={player} />
        {!has && <NotPlayed player={player} when={period.earlier ? `did not play in ${player.season}` : "has not played this season"} />}
        {parts.length > 1 && <SectionBar key={player.id} names={parts} />}
        <RecentGames rows={games.data?.rows}><div><PlayerBars player={player} /><PlayerFacts player={player} /></div></RecentGames>
        {!period.earlier && player.team_id && <NextGame team={player.team_id} />}
        {has && <Section id="stats"><ProfilePanel kind="players" id={player.id} stats={player.stats} note={player.qualified ? undefined : "Too few minutes to be ranked"} /></Section>}
        <Section id="games">
          {games.error && <div className="mb-4"><PanelFailed title="Games" error={games.error} retry={games.retry} /></div>}
          {!period.last10 && <SeasonHighs rows={rows} />}
          {thisSeason && rows.length > 0 && <PlayerSeason key={player.id} player={player} rows={rows} />}
          {rows.length > 0 && <GameChart rows={rows} averageName={period.last10 ? "Average" : "Season average"} />}
        </Section>
        {has && period.complete && <Section id="shots"><div className="gap-4 lg:columns-2 [&>*]:break-inside-avoid [&>*+*]:mt-4">
          <ShotZones kind="players" id={id} />
          <PlayTypes kind="players" id={id} />
          <OnOff kind="players" id={id} />
        </div></Section>}
        <Section id="seasons"><SeasonTable player={player} /></Section>
        {rows.length > 0 && <Section id="game-log"><GameLog rows={rows} kind="players" /></Section>}
      </>}
    </>
  )
}
