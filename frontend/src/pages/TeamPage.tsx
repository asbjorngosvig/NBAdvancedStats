import { useState } from "react"
import { useParams } from "react-router"
import { TeamSeason } from "../components/EveryGame"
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
import { type Injured, useApi, type Game, type Table, type Team } from "../lib/api"
import { addDays, localDay, showDay, showTime } from "../lib/dates"
import { format, type Format } from "../lib/format"
import { usePeriod } from "../lib/period"
import { titleOf } from "../lib/stats"
import { Rated } from "../components/Tier"

const ROSTER: [string, string, Format][] = [["GP", "GP", "whole"], ["MIN_PG", "MIN", "one"], ["PTS_PG", "PTS", "one"],
  ["REB_PG", "REB", "one"], ["AST_PG", "AST", "one"], ["TS_PCT", "TS%", "share"], ["USG_PCT", "USG%", "percent"], ["BPM", "BPM", "signed"], ["VORP", "VORP", "one"]]

function Roster({ id }: { id: number }) {
  const { path } = usePeriod()
  const { data, error, retry } = useApi<Table>(path(`/players?team_id=${id}&columns=${ROSTER.map(([c]) => c)}&sort=MIN_PG&percentiles=true`))
  if (error) return <PanelFailed title="Roster" error={error} retry={retry} />
  if (!data?.rows.length) return null
  return (
    <Panel title="Roster" className="mb-4">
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

/** "W 110-98" once a game is over, with the winner's points first like in the recent games. */
function Result({ game, home }: { game: Game; home: boolean }) {
  const [own, theirs] = home ? [game.home.score, game.away.score] : [game.away.score, game.home.score]
  if (game.status !== "final" || own == null || theirs == null) return gameState(game)
  return <><strong className={own > theirs ? "text-good" : "text-bad"}>{own > theirs ? "W" : "L"}</strong> {Math.max(own, theirs)}-{Math.min(own, theirs)}</>
}

/** Two weeks from the next game, and two more for every click. */
function Upcoming({ id }: { id: number }) {
  const { games: left } = useNextGames(id) // the next game above this says when they cannot be loaded
  const [until, setUntil] = useState<string>()
  if (!left) return null
  if (!left.length) return <Panel title="Schedule" className="mb-4"><p className="text-soft">No upcoming games.</p></Panel>
  const last = until ?? addDays(left[0].date, 13), games = left.filter((g) => g.date <= last), later = left.find((g) => g.date > last)
  return (
    <Panel title="Schedule" className="mb-4">
      <SmallTable label="Schedule" head={[["Day", "Your time zone"], ["Opponent", "Home games are written with vs., away games with at"], ["Record", "Opponent's record"], ["Start", "Your time zone"]]} rows={games.map((g) => {
        const home = g.home.id === id, other = home ? g.away : g.home
        return { key: g.id, cells: [<GameLink id={g.id}>{showDay(g.date, { weekday: "short", month: "short", day: "numeric" })}</GameLink>,
          <span>{home || g.neutral ? "vs." : "at"}{" "}<TeamMark className="ml-1.5" team={other.team} id={other.id} /></span>,
          other.wins == null ? "–" : `${other.wins}-${other.losses}`, upcoming(g) ? showTime(g.start) : <Result game={g} home={home} />] }
      })} />
      {later && <div className="mt-4 -mb-2"><MoreGames onClick={() => setUntil(addDays(later.date, 13))} /></div>}
    </Panel>
  )
}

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

type Place = { position: string; players: { id: number; name: string; starts: number; games: number; status: string | null }[] }

/** Who plays where, the starter first. */
function Depth({ id }: { id: number }) {
  const { data, error, retry } = useApi<{ rows: Place[] }>(usePeriod().path(`/teams/${id}/depth`))
  if (error) return <div className="mb-4"><PanelFailed title="Depth" error={error} retry={retry} /></div>
  if (!data) return null
  const deepest = Math.max(1, ...data.rows.map((r) => r.players.length))
  return (
    <Panel title="Depth" className="mb-4">
      {!data.rows.length ? <p className="text-soft">No games played yet.</p>
      : <SmallTable left pin label="Depth" head={[["Pos", "Position"], ...["Starter", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th"].slice(0, deepest).map((name, i): [string, string] => [name, i ? `${name} choice at the position` : "First choice at the position"])]}
        rows={data.rows.map((r) => ({ key: r.position, cells: [<span className="text-soft">{r.position}</span>, ...Array.from({ length: Math.min(deepest, 8) }, (_, i) => {
          const p = r.players[i]
          return p && <span className={i ? "[&_a]:font-medium" : ""}><NameLink kind="players" id={p.id}>{p.name}</NameLink>
            {p.status && <span className={`ml-1.5 text-[12px] font-bold ${p.status === "Out" ? "text-bad" : "text-soft"}`} title={`${p.status} in the injury report`}>{p.status}</span>}</span>
        })] }))} />}
    </Panel>
  )
}

function Lineups({ id }: { id: number }) {
  const { data, error, retry } = useApi<{ rows: ({ PLAYERS: { id: number | null; name: string }[] } & Record<string, unknown>)[] }>(usePeriod().path(`/teams/${id}/lineups?min_minutes=20&limit=8`))
  if (error) return <PanelFailed title="Most used lineups" error={error} retry={retry} />
  if (!data?.rows.length) return null
  return (
    <Panel title="Most used lineups" className="mb-4">
      <SmallTable label="Lineups" sorted="MIN" low={["DRTG"]} head={[["Lineup", "Five players on the court together"], ["MIN", "Minutes played together"], ["ORTG", "Points scored per 100 possessions"],
        ["DRTG", "Points allowed per 100 possessions"], ["NET", "Point differential per 100 possessions"]]} rows={data.rows.map((r) => ({
        key: String(r.GROUP_ID), values: [null, ...[r.MIN, r.OFF_RATING, r.DEF_RATING, r.NET_RATING].map(Number)],
        cells: [<span className="grid grid-cols-5 gap-x-4 py-1 max-lg:grid-cols-3 max-lg:gap-y-0.5 max-sm:grid-cols-1">{r.PLAYERS.map((p) => p.id ? <NameLink key={p.name} kind="players" id={p.id} className="[overflow-wrap:anywhere] [font-weight:500]!">{p.name}</NameLink> : <span key={p.name}>{p.name}</span>)}</span>,
          format(r.MIN, "whole"), format(r.OFF_RATING, "one"), format(r.DEF_RATING, "one"), <strong className={Number(r.NET_RATING) < 0 ? "text-bad" : "text-good"}>{format(r.NET_RATING, "signed")}</strong>],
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
      <PeriodBar />
      {error ? <Failed error={error} retry={retry} missing={period.missing(period.earlier ? `This team did not play in ${period.value}.` : "There is no team here.")} />
      : !team ? <Loading /> : <>
        <TeamCard team={team} />
        <SectionBar key={team.id} names={["Stats", ...(period.earlier ? [] : ["Schedule", "Injuries", "Depth"]), "Roster", ...(withGames ? ["Game log"] : [])]} />
        <RecentGames rows={games.data?.rows}>
          <Headline id={team.id} stats={team.stats} />
          {!period.earlier && <NextGame team={team.id} />}
        </RecentGames>
        {!period.earlier && !period.last10 && <TeamSeason key={`season ${team.id}`} id={team.id} rows={games.data?.rows} />}
        <Section id="stats"><ProfilePanel kind="teams" id={team.id} stats={team.stats} /></Section>
        {!period.earlier && <Section id="schedule"><Upcoming key={team.id} id={team.id} /></Section>}
        {!period.earlier && <Section id="injuries"><Injuries key={team.id} id={team.id} /></Section>}
        {!period.earlier && <Section id="depth"><Depth key={team.id} id={team.id} /></Section>}
        <Section id="roster"><Roster id={team.id} /></Section>
        {period.complete && <Lineups id={team.id} />}
        {period.complete && <div className="gap-4 lg:columns-2 [&>*]:break-inside-avoid [&>*+*]:mt-4">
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
