import { Fragment } from "react"
import { useParams } from "react-router"
import { Failed, Loading, Panel, PanelFailed, usePageTitle } from "../components/Page"
import { Headline, ProfilePanel } from "../components/Profile"
import { GameLog, OnOff, PlayTypes, ShotZones, type GameRow } from "../components/Sections"
import { gameState } from "../components/GamesBar"
import { GameLink, NameLink } from "../components/Names"
import { NextGame, useNextGames } from "../components/NextGame"
import { RecentGames } from "../components/RecentGames"
import { PeriodBar } from "../components/PeriodChoice"
import { Section, SectionBar } from "../components/SectionBar"
import { SmallTable } from "../components/SmallTable"
import { TeamCard } from "../components/TeamCard"
import { TeamMark } from "../components/TeamMark"
import { useApi, type Game, type Table, type Team } from "../lib/api"
import { showDay, showTime } from "../lib/dates"
import { format, type Format } from "../lib/format"
import { usePeriod } from "../lib/period"
import { titleOf } from "../lib/stats"
import { Rated } from "../components/Tier"

const ROSTER: [string, string, Format][] = [["GP", "GP", "whole"], ["MIN_PG", "MIN", "one"], ["PTS_PG", "PTS", "one"],
  ["REB_PG", "REB", "one"], ["AST_PG", "AST", "one"], ["TS_PCT", "TS%", "share"], ["USG_PCT", "USG%", "percent"], ["BPM", "BPM", "signed"], ["VORP", "VORP", "one"]]

function Roster({ id }: { id: number }) {
  const { path, last10 } = usePeriod()
  const { data, error, retry } = useApi<Table>(path(`/players?team_id=${id}&columns=${ROSTER.map(([c]) => c)}&sort=MIN_PG&percentiles=true`))
  if (error) return <PanelFailed title="Roster" error={error} retry={retry} />
  if (!data?.rows.length) return null
  return (
    <Panel title="Roster" className="mb-4" note={last10 && "The last ten games of each player"}>
      <SmallTable label="Roster" head={[["Player", ""], ...ROSTER.map(([c, label]): [string, string] => [label, titleOf("players", c === "MIN_PG" ? c : c.replace("_PG", ""))])]} rows={data.rows.map((r) => ({
        key: r.id,
        cells: [<><NameLink kind="players" id={r.id} className="font-semibold">{r.name}</NameLink> <span className="font-normal text-soft">{r.position}</span></>,
          ...ROSTER.map(([c, , as]) => c === "GP" || c === "MIN_PG" ? format(r[c], as)
            : <Rated percentile={r.percentiles?.[c]}>{format(r[c], as)}</Rated>)],
      }))} />
    </Panel>
  )
}

const upcoming = (g: Game) => g.status === "scheduled" && (!g.start || Date.parse(g.start) > Date.now())

function Upcoming({ id }: { id: number }) {
  const { games: left } = useNextGames(id) // the next game above this says when they cannot be loaded
  const games = left?.slice(0, 6)
  if (!games) return null
  if (!games.length) return <Panel title="Schedule" className="mb-4"><p className="text-soft">No more games are planned right now.</p></Panel>
  return (
    <Panel title="Schedule" className="mb-4">
      <SmallTable label="Schedule" head={[["Day", "In your own time zone"], ["Opponent", "Home games are written with vs., away games with at"], ["Record", "Games the opponent has won and lost"], ["Start", "In your own time zone"]]} rows={games.map((g) => {
        const home = g.home.id === id, other = home ? g.away : g.home
        return { key: g.id, cells: [<GameLink id={g.id}>{showDay(g.date, { weekday: "short", month: "short", day: "numeric" })}</GameLink>,
          <span>{home || g.neutral ? "vs." : "at"}{" "}<TeamMark className="ml-1.5" team={other.team} id={other.id} /></span>,
          other.wins == null ? "–" : `${other.wins}-${other.losses}`, upcoming(g) ? showTime(g.start) : gameState(g)] }
      })} />
    </Panel>
  )
}

/** The names of a lineup, where the players are in the same order as in its id: "-101-102-". */
function LineupNames({ id, names }: { id: string; names: string[] }) {
  const ids = id.split("-").filter(Boolean)
  return names.map((name, i) => <Fragment key={i}>{i > 0 && ", "}{ids.length === names.length ? <NameLink kind="players" id={ids[i]}>{name}</NameLink> : name}</Fragment>)
}

function Lineups({ id }: { id: number }) {
  const { data, error, retry } = useApi<{ rows: Record<string, string | number>[] }>(usePeriod().path(`/teams/${id}/lineups?min_minutes=20&limit=8`))
  if (error) return <PanelFailed title="Most used lineups" error={error} retry={retry} />
  if (!data?.rows.length) return null
  return (
    <Panel title="Most used lineups" note="Per 100 possessions">
      <SmallTable label="Lineups" head={[["Players", ""], ["MIN", "Minutes the five have played together in the season"], ["ORTG", "Points scored per 100 possessions with these five"],
        ["DRTG", "Points allowed per 100 possessions with these five"], ["NET", "Points better than opponents per 100 possessions with these five"]]} rows={data.rows.map((r) => ({
        key: String(r.GROUP_ID),
        cells: [<span className="block max-w-[320px] font-normal whitespace-normal"><LineupNames id={String(r.GROUP_ID)} names={String(r.GROUP_NAME).split(" - ")} /></span>,
          format(r.MIN, "whole"), format(r.OFF_RATING, "one"), format(r.DEF_RATING, "one"), <strong>{format(r.NET_RATING, "signed")}</strong>],
      }))} />
    </Panel>
  )
}

export function TeamPage() {
  const id = useParams().id ?? "", period = usePeriod()
  const { data: team, error, retry } = useApi<Team>(period.path(`/teams/${encodeURIComponent(id)}`))
  const withGames = period.complete || period.last10
  const games = useApi<{ rows: GameRow[] }>(team && withGames ? period.path(`/teams/${team.id}/games`) : null)
  usePageTitle(team && period.title(team.name))
  return (
    <>
      <PeriodBar>{team && (period.last10 ? "Lineups, on/off, play types and shot zones are only for the whole season."
        : !period.complete && "Games, lineups, on/off, play types and shot zones are only for this season.")}</PeriodBar>
      {error ? <Failed error={error} retry={retry} missing={period.missing(period.earlier ? `This team did not play in ${period.value}.` : "There is no team here.")} />
      : !team ? <Loading /> : <>
        <TeamCard team={team} />
        <SectionBar key={team.id} names={["Stats", ...(period.earlier ? [] : ["Schedule"]), "Roster", ...(withGames ? ["Game log"] : [])]} />
        <div className={games.data?.rows.length ? "lg:grid lg:grid-cols-[232px_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-4" : ""}>
          <Headline stats={team.stats} />
          {!period.earlier && <NextGame team={team.id} />}
          <RecentGames rows={games.data?.rows} />
        </div>
        <Section id="stats"><ProfilePanel kind="teams" stats={team.stats} /></Section>
        {!period.earlier && <Section id="schedule"><Upcoming id={team.id} /></Section>}
        <Section id="roster"><Roster id={team.id} /></Section>
        {period.complete && <div className="gap-4 lg:columns-2 [&>*]:break-inside-avoid [&>*+*]:mt-4">
          <Lineups id={team.id} />
          <OnOff kind="teams" id={id} />
          <PlayTypes kind="teams" id={id} />
          <ShotZones kind="teams" id={id} />
        </div>}
        {withGames && <Section id="game-log">
          {games.error && <div className="mt-4"><PanelFailed title="Game log" error={games.error} retry={games.retry} /></div>}
          {!!games.data?.rows.length && <GameLog rows={games.data.rows} kind="teams" />}
        </Section>}
      </>}
    </>
  )
}
