import { Fragment } from "react"
import { Link, useParams } from "react-router"
import { Failed, Loading, PageHead, Panel, PanelFailed, usePageTitle } from "../components/Page"
import { Headline, ProfilePanel } from "../components/Profile"
import { GameLog, OnOff, PlayTypes, ShotZones, type GameRow } from "../components/Sections"
import { gameState } from "../components/GamesBar"
import { NameLink } from "../components/Names"
import { SmallTable } from "../components/SmallTable"
import { TeamMark } from "../components/TeamMark"
import { useApi, type Game, type Table, type Team } from "../lib/api"
import { addDays, showDay, showTime, visitorDay } from "../lib/dates"
import { useSchedule } from "../lib/schedule"
import { format, ordinal, type Format } from "../lib/format"
import { titleOf } from "../lib/stats"
import { RATING } from "../lib/tiers"
import { OverallRating, Rated } from "../components/Tier"
import { teamColor } from "../lib/teams"

const ROSTER: [string, string, Format][] = [["GP", "GP", "whole"], ["MIN_PG", "MIN", "one"], ["PTS_PG", "PTS", "one"],
  ["REB_PG", "REB", "one"], ["AST_PG", "AST", "one"], ["TS_PCT", "TS%", "share"], ["USG_PCT", "USG%", "percent"], ["BPM", "BPM", "signed"], ["VORP", "VORP", "one"]]

function Roster({ id }: { id: number }) {
  const { data, error, retry } = useApi<Table>(`/players?team_id=${id}&columns=${ROSTER.map(([c]) => c)}&sort=MIN_PG&percentiles=true`)
  if (error) return <PanelFailed title="Players" error={error} retry={retry} />
  if (!data?.rows.length) return null
  return (
    <Panel title="Players" className="mb-4">
      <SmallTable label="Players" head={[["Player", ""], ...ROSTER.map(([c, label]): [string, string] => [label, titleOf("players", c === "MIN_PG" ? c : c.replace("_PG", ""))])]} rows={data.rows.map((r) => ({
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
  const today = visitorDay()
  const { games: near, error, retry } = useSchedule(addDays(today, -1), addDays(today, 60), `team_id=${id}&limit=12`)
  if (error) return <PanelFailed title="Next games" error={error} retry={retry} />
  // A game that began before midnight can still be played.
  const games = near?.filter((g) => g.status !== "final" && (g.date >= today || gameState(g) === "In progress")).slice(0, 6)
  if (!games?.length) return null
  return (
    <Panel title="Next games">
      <SmallTable label="Next games" head={[["Day", "In your own time zone"], ["Opponent", "Home games are written with vs., away games with at"], ["Record", "Games the opponent has won and lost"], ["Start", "In your own time zone"]]} rows={games.map((g) => {
        const home = g.home.id === id, other = home ? g.away : g.home
        return { key: g.id, cells: [showDay(g.date, { weekday: "short", month: "short", day: "numeric" }),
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
  const { data, error, retry } = useApi<{ rows: Record<string, string | number>[] }>(`/teams/${id}/lineups?min_minutes=20&limit=8`)
  if (error) return <PanelFailed title="Most used lineups" error={error} retry={retry} />
  if (!data?.rows.length) return null
  return (
    <Panel title="Most used lineups" note="Per 100 possessions">
      <SmallTable label="Lineups" head={[["Players", ""], ["MIN", "Minutes the five have played together this season"], ["ORTG", "Points scored per 100 possessions with these five"],
        ["DRTG", "Points allowed per 100 possessions with these five"], ["NET", "Points better than opponents per 100 possessions with these five"]]} rows={data.rows.map((r) => ({
        key: String(r.GROUP_ID),
        cells: [<span className="block max-w-[320px] font-normal whitespace-normal"><LineupNames id={String(r.GROUP_ID)} names={String(r.GROUP_NAME).split(" - ")} /></span>,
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
      <PageHead title={team.name} edge={teamColor(team.team)}
        feature={<div className="flex items-center gap-4"><Link to={`/compare/teams?ids=${team.id}`} className="control inline-flex items-center">Compare</Link><OverallRating stat={team.stats[RATING]} /></div>}
        text={s && <p className="flex flex-wrap gap-x-4 gap-y-1">
          <strong className="text-ink">{s.record}</strong>
          <span>{ordinal(s.conference_rank)} in the {s.conference}</span>
          <span>Home {s.home}</span><span>Road {s.road}</span><span>Last ten {s.last_10}</span><span>Streak {s.streak}</span>
        </p>} />
      <Headline kind="teams" stats={team.stats} />
      <ProfilePanel kind="teams" stats={team.stats} />
      <Roster id={team.id} />
      <div className="gap-4 lg:columns-2 [&>*]:break-inside-avoid [&>*+*]:mt-4">
        <Upcoming id={team.id} />
        <Lineups id={team.id} />
        <OnOff kind="teams" id={id} />
        <PlayTypes kind="teams" id={id} />
        <ShotZones kind="teams" id={id} />
      </div>
      {games.error && <div className="mt-4"><PanelFailed title="Game log" error={games.error} retry={games.retry} /></div>}
      {!!games.data?.rows.length && <GameLog rows={games.data.rows} kind="teams" />}
    </>
  )
}
