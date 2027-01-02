import { useEffect, useRef, type ReactNode } from "react"
import { useParams } from "react-router"
import { PlayerSeason } from "../components/EveryGame"
import GameChart from "../components/GameChart"
import { Failed, Loading, PanelFailed, usePageTitle } from "../components/Page"
import { PeriodButtons } from "../components/PeriodChoice"
import { PlayerCard, PlayerFacts } from "../components/PlayerCard"
import { played, PlayerBars, PlayerStats } from "../components/Profile"
import { ProfileLeaders, ProfileSchema } from "../components/ProfileExtras"
import { GameLog, OnOff, PlayTypes, ShotZones, useHasShots, type GameRow } from "../components/Sections"
import { NameLink } from "../components/Names"
import { NextGame } from "../components/NextGame"
import { RecentGames } from "../components/RecentGames"
import { SeasonHighs } from "../components/SeasonHighs"
import { SeasonTable } from "../components/SeasonTable"
import { Section, SectionBar } from "../components/SectionBar"
import { useAddress } from "../lib/address"
import { useApi, useApiAll, type Player } from "../lib/api"
import { usePeriod } from "../lib/period"

/** Instead of the stats, for someone who was injured, had not begun or had left. Leads to the last season that has some. */
function NotPlayed({ player, when, children }: { player: Player; when: string; children: ReactNode }) {
  const last = player.seasons?.[0]
  return (
    <div className="panel mb-4 flex flex-col items-center gap-4 px-4 py-6 text-center">
      <p>{when ? `${player.name} ${when}. ` : `No ${player.season} stats for ${player.name}. `}
        {last && <NameLink kind="players" id={player.id} season={last} className="text-accent underline">See {last}</NameLink>}</p>
      {children}
    </div>
  )
}

/** The player with the stats of a season. The one before stays while another is loading, so that the page does not jump
 *  away from the choice that was just made. */
function usePlayer(id: string, path: string) {
  const { data, error, loading, retry } = useApiAll<Player>([path]), known = data?.[0]
  const player = known && (!loading || String(known.id) === id) ? known : undefined
  // The choice of season is in another place for a season without stats. The keyboard goes on from there.
  const choosing = useRef(false)
  useEffect(() => {
    const on = (e: Event) => { choosing.current = e.target instanceof Element && !!e.target.closest("[data-period]") }
    document.addEventListener("focusin", on)
    return () => document.removeEventListener("focusin", on)
  }, [])
  useEffect(() => {
    if (choosing.current && document.activeElement === document.body)
      document.querySelector<HTMLElement>("[data-period] [aria-pressed=true], [data-period] select")?.focus({ preventScroll: true })
  }, [player, error])
  return { player, error: loading ? undefined : error, loading, retry }
}

export default function PlayerPage() {
  const id = useParams().id ?? "", period = usePeriod()
  const { player, error, loading, retry } = usePlayer(id, period.path(`/players/${encodeURIComponent(id)}`)), [, set] = useAddress()
  const withGames = period.complete || period.last10, thisSeason = !period.earlier && !period.last10
  const games = useApi<{ rows: GameRow[] }>(player && withGames ? period.path(`/players/${player.id}/games`) : null)
  usePageTitle(player && period.title(player.name))
  const has = !!player && played(player.stats)
  const rows = games.data?.rows ?? [], hasGames = has && withGames && (!games.data || rows.length > 0)
  // While another season loads it is not known whether there are shots in it, so nothing is asked yet and the button stays.
  const mayHaveShots = has && period.complete, found = useHasShots("players", id, mayHaveShots && !loading), hasShots = found || (mayHaveShots && loading)
  const parts = [has && "Stats", hasGames && "Games", hasShots && "Shots", (player?.seasons?.length ?? 0) > 1 && "Seasons", hasGames && !games.error && "Game log"].filter((part) => part !== false)
  return (
    <>
      {error ? <><div className="flex justify-center"><PeriodButtons set={set} /></div><Failed error={error} retry={retry} missing={period.missing(period.value ? "This player could not be found." : "This player has not played this season.")} /></>
      : !player ? <Loading /> : <div aria-busy={loading} className={`keep-choice ${loading ? "opacity-60" : ""}`}>
        <ProfileSchema kind="players" name={player.name} />
        <PlayerCard player={player} />
        {!has && <NotPlayed player={player} when={period.earlier ? `did not play in ${player.season}`
          : thisSeason && !player.team_id && player.seasons?.length ? "" : "has not played this season"}>
          <PeriodButtons only={player.seasons} set={set} /></NotPlayed>}
        {parts.length > 1 && <SectionBar key={player.id} names={parts} />}
        <RecentGames rows={games.data?.rows}><div><PlayerBars player={player} /><PlayerFacts player={player} /></div></RecentGames>
        {!period.earlier && player.team_id && <NextGame team={player.team_id} />}
        {has && <Section id="stats"><PlayerStats key={player.id} player={player} /><ProfileLeaders kind="players" /></Section>}
        <Section id="games">
          {games.error && <div className="mb-4"><PanelFailed title="Games" error={games.error} retry={games.retry} /></div>}
          {!period.last10 && <SeasonHighs rows={rows} />}
          {thisSeason && rows.length > 0 && <PlayerSeason key={player.id} player={player} rows={rows} />}
          {rows.length > 0 && <GameChart rows={rows} averageName={period.last10 ? "Average" : "Season average"} />}
        </Section>
        {mayHaveShots && <Section id="shots">{!loading && <div className="gap-4 lg:columns-2 [&>*]:break-inside-avoid [&>*+*]:mt-4">
          <ShotZones kind="players" id={id} />
          <PlayTypes kind="players" id={id} />
          <OnOff kind="players" id={id} />
        </div>}</Section>}
        <Section id="seasons"><SeasonTable player={player} /></Section>
        {rows.length > 0 && <Section id="game-log"><GameLog rows={rows} kind="players" /></Section>}
      </div>}
    </>
  )
}
