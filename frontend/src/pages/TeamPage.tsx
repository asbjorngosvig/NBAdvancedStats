import { Fragment, useState } from "react"
import { useParams } from "react-router"
import { Failed, Loading, MoreGames, Panel, PanelFailed, usePageTitle } from "../components/Page"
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
import { addDays, localDay, showDay, showTime } from "../lib/dates"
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
      <SmallTable pin label="Roster" sorted="MIN" head={[["Player", ""], ...ROSTER.map(([c, label]): [string, string] => [label, titleOf("players", c === "MIN_PG" ? c : c.replace("_PG", ""))])]} rows={data.rows.map((r) => ({
        key: r.id, values: [null, ...ROSTER.map(([c]) => r[c] as number | null)],
        cells: [<><NameLink kind="players" id={r.id}>{r.name}</NameLink> <span className="font-normal text-soft">{r.position}</span></>,
          ...ROSTER.map(([c, , as]) => c === "GP" || c === "MIN_PG" ? format(r[c], as)
            : <Rated percentile={r.percentiles?.[c]}>{format(r[c], as)}</Rated>)],
      }))} />
    </Panel>
  )
}

const upcoming = (g: Game) => g.status === "scheduled" && (!g.start || Date.parse(g.start) > Date.now())

/** Two weeks from the next game, and two more for every click. */
function Upcoming({ id }: { id: number }) {
  const { games: left } = useNextGames(id) // the next game above this says when they cannot be loaded
  const [until, setUntil] = useState<string>()
  if (!left) return null
  if (!left.length) return <Panel title="Schedule" className="mb-4"><p className="text-soft">No more games are planned right now.</p></Panel>
  const last = until ?? addDays(left[0].date, 13), games = left.filter((g) => g.date <= last), later = left.find((g) => g.date > last)
  return (
    <Panel title="Schedule" className="mb-4">
      <SmallTable label="Schedule" head={[["Day", "In your own time zone"], ["Opponent", "Home games are written with vs., away games with at"], ["Record", "Games the opponent has won and lost"], ["Start", "In your own time zone"]]} rows={games.map((g) => {
        const home = g.home.id === id, other = home ? g.away : g.home
        return { key: g.id, cells: [<GameLink id={g.id}>{showDay(g.date, { weekday: "short", month: "short", day: "numeric" })}</GameLink>,
          <span>{home || g.neutral ? "vs." : "at"}{" "}<TeamMark className="ml-1.5" team={other.team} id={other.id} /></span>,
          other.wins == null ? "–" : `${other.wins}-${other.losses}`, upcoming(g) ? showTime(g.start) : gameState(g)] }
      })} />
      {later && <div className="mt-4 -mb-2"><MoreGames onClick={() => setUntil(addDays(later.date, 13))} /></div>}
    </Panel>
  )
}

type Injured = { id: number | null; name: string; position: string | null; status: string; injury: string | null }

/** From the NBA's own report, which has the players whose status is not certain or who are out. */
function Injuries({ id }: { id: number }) {
  const { data, error, retry } = useApi<{ updated: string | null; rows: Injured[] }>(usePeriod().path(`/teams/${id}/injuries`))
  if (error) return <div className="mb-4"><PanelFailed title="Injuries" error={error} retry={retry} /></div>
  if (!data) return null
  return (
    <Panel title="Injuries" className="mb-4" note={data.updated && `Updated ${showDay(localDay(data.updated, ""), { month: "short", day: "numeric" })}`}>
      {!data.rows.length ? <p className="text-soft">{data.updated ? "No injured players right now." : "No injury report yet."}</p>
      : <SmallTable left label="Injuries" head={[["Player", ""], ["Status", "Chance of playing in the next game"], ["Injury", "What the team says is wrong"]]} rows={data.rows.map((r) => ({
        key: r.name, cells: [<>{r.id ? <NameLink kind="players" id={r.id} className="[overflow-wrap:anywhere]">{r.name}</NameLink> : <strong>{r.name}</strong>} <span className="font-normal text-soft">{r.position}</span></>,
          <span className={`font-bold ${r.status === "Out" ? "text-bad" : ""}`}>{r.status}</span>, <span className="whitespace-normal">{r.injury ?? "–"}</span>],
      }))} />}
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
      <SmallTable label="Lineups" sorted="MIN" low={["DRTG"]} head={[["Players", ""], ["MIN", "Minutes the five have played together in the season"], ["ORTG", "Points scored per 100 possessions with these five"],
        ["DRTG", "Points allowed per 100 possessions with these five"], ["NET", "Points better than opponents per 100 possessions with these five"]]} rows={data.rows.map((r) => ({
        key: String(r.GROUP_ID), values: [null, ...[r.MIN, r.OFF_RATING, r.DEF_RATING, r.NET_RATING].map(Number)],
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
        <SectionBar key={team.id} names={["Stats", ...(period.earlier ? [] : ["Schedule", "Injuries"]), "Roster", ...(withGames ? ["Game log"] : [])]} />
        <RecentGames rows={games.data?.rows}>
          <Headline stats={team.stats} />
          {!period.earlier && <NextGame team={team.id} />}
        </RecentGames>
        <Section id="stats"><ProfilePanel kind="teams" stats={team.stats} /></Section>
        {!period.earlier && <Section id="schedule"><Upcoming key={team.id} id={team.id} /></Section>}
        {!period.earlier && <Section id="injuries"><Injuries key={team.id} id={team.id} /></Section>}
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
