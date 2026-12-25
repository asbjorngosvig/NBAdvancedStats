import { Link, useParams } from "react-router"
import { Failed, Loading, Panel, PanelFailed, usePageTitle } from "../components/Page"
import { Headline, ProfilePanel } from "../components/Profile"
import { GameLog, OnOff, PlayTypes, ShotZones, type GameRow } from "../components/Sections"
import { SmallTable } from "../components/SmallTable"
import { TeamMark } from "../components/TeamMark"
import { useApi, type Schedule, type Table, type Team } from "../lib/api"
import { addDays, gameDay, showDay, showTime } from "../lib/dates"
import { format, ordinal, tint, type Format } from "../lib/format"
import { teamColor } from "../lib/teams"

const ROSTER: [string, string, Format][] = [["GP", "GP", "whole"], ["MIN_PG", "MIN", "one"], ["PTS_PG", "PTS", "one"],
  ["REB_PG", "REB", "one"], ["AST_PG", "AST", "one"], ["TS_PCT", "TS%", "share"], ["USG_PCT", "USG%", "percent"], ["BPM", "BPM", "signed"], ["VORP", "VORP", "one"]]

function Roster({ id }: { id: number }) {
  const { data, error, retry } = useApi<Table>(`/players?team_id=${id}&columns=${ROSTER.map(([c]) => c)}&sort=MIN_PG&percentiles=true`)
  if (error) return <PanelFailed title="Players" error={error} retry={retry} />
  if (!data?.rows.length) return null
  return (
    <Panel title="Players" note="Coloured by percentile in the league" className="mb-6">
      <SmallTable label="Players" head={["Player", ...ROSTER.map(([, label]) => label)]} rows={data.rows.map((r) => ({
        key: r.id,
        cells: [<Link className="font-semibold hover:underline" to={`/players/${r.id}`}>{r.name} <span className="font-normal text-soft">{r.position}</span></Link>,
          ...ROSTER.map(([c, , as]) => format(r[c], as))],
        tints: [undefined, undefined, undefined, ...ROSTER.slice(2).map(([c]) => tint(r.percentiles?.[c]))],
      }))} />
    </Panel>
  )
}

function Upcoming({ id }: { id: number }) {
  const today = gameDay()
  const { data, error, retry } = useApi<Schedule>(`/schedule?team_id=${id}&start=${today}&end=${addDays(today, 60)}&status=scheduled&limit=6`)
  if (error) return <PanelFailed title="Next games" error={error} retry={retry} />
  if (!data?.rows.length) return null
  return (
    <Panel title="Next games">
      <SmallTable label="Next games" head={["Day", "Opponent", "Record", "Start"]} rows={data.rows.map((g) => {
        const home = g.home.id === id, other = home ? g.away : g.home
        return { key: g.id, cells: [showDay(g.date, { weekday: "short", month: "short", day: "numeric" }),
          <span>{home || g.neutral ? "vs." : "at"}{" "}<TeamMark className="ml-1.5" team={other.team} id={other.id} /></span>,
          other.wins == null ? "–" : `${other.wins}-${other.losses}`, showTime(g.start)] }
      })} />
    </Panel>
  )
}

function Lineups({ id }: { id: number }) {
  const { data, error, retry } = useApi<{ rows: Record<string, string | number>[] }>(`/teams/${id}/lineups?min_minutes=20&limit=8`)
  if (error) return <PanelFailed title="Most used lineups" error={error} retry={retry} />
  if (!data?.rows.length) return null
  return (
    <Panel title="Most used lineups" note="Per 100 possessions">
      <SmallTable label="Lineups" head={["Players", "MIN", "ORTG", "DRTG", "NET"]} rows={data.rows.map((r) => ({
        key: String(r.GROUP_ID),
        cells: [<span className="block max-w-[320px] font-normal whitespace-normal">{String(r.GROUP_NAME).replaceAll(" - ", ", ")}</span>,
          format(r.MIN, "whole"), format(r.OFF_RATING, "one"), format(r.DEF_RATING, "one"), <strong>{format(r.NET_RATING, "signed")}</strong>],
      }))} />
    </Panel>
  )
}

export function TeamPage() {
  const id = useParams().id ?? ""
  const { data: team, error, retry } = useApi<Team>(`/teams/${encodeURIComponent(id)}`)
  const games = useApi<{ rows: GameRow[] }>(team ? `/teams/${team.id}/games` : null)
  usePageTitle(team?.name)
  if (error) return <Failed error={error} retry={retry} missing="There is no team here." />
  if (!team) return <Loading />
  const s = team.standing
  return (
    <>
      <header className="mb-5 border-l-4 pl-4" style={{ borderColor: teamColor(team.team) }}>
        <h1>{team.name}</h1>
        {s && <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-soft">
          <strong className="text-ink">{s.record}</strong>
          <span>{ordinal(s.conference_rank)} in the {s.conference}</span>
          <span>Home {s.home}</span><span>Road {s.road}</span><span>Last ten {s.last_10}</span><span>Streak {s.streak}</span>
        </p>}
      </header>
      <Headline kind="teams" stats={team.stats} />
      <ProfilePanel kind="teams" stats={team.stats} />
      <Roster id={team.id} />
      <div className="gap-6 lg:columns-2 [&>*]:mb-6 [&>*]:break-inside-avoid">
        <Upcoming id={team.id} />
        <Lineups id={team.id} />
        <OnOff kind="teams" id={id} />
        <PlayTypes kind="teams" id={id} />
        <ShotZones kind="teams" id={id} />
      </div>
      {games.error && <PanelFailed title="Game log" error={games.error} retry={games.retry} />}
      {!!games.data?.rows.length && <GameLog rows={games.data.rows} kind="teams" />}
    </>
  )
}
