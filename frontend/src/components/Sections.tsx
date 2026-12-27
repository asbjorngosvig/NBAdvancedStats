import { useApi, type Kind, type Stats } from "../lib/api"
import { localDay, showDay } from "../lib/dates"
import { format, placeOf } from "../lib/format"
import { usePeriod } from "../lib/period"
import { titleOf } from "../lib/stats"
import { Panel, PanelFailed } from "./Page"
import { GameCardLink } from "./CardLink"
import { SmallTable } from "./SmallTable"
import { GameLink, Matchup, NameLink } from "./Names"
import { TeamMark } from "./TeamMark"
import { Rated } from "./Tier"

export type GameRow = { GAME_ID: string; GAME_DATE: string; START_UTC: string | null; MATCHUP: string; WL: string | null } & Record<string, number | string | null>
type PlayType = { PLAY_TYPE: string; TYPE_GROUPING: string; TEAM_ID: number; TEAM_ABBREVIATION: string; PERCENTILE: number | null; POSS: number | null; POSS_PCT: number | null; PPP: number | null; EFG_PCT: number | null; RANK: number | null; OF: number }
type Side = { MIN: number; OFF_RATING: number; DEF_RATING: number; NET_RATING: number } | null
type OnOff = { team_id: number; team: string; player_id: number; name: string; on: Side; off: Side; net_difference: number | null; rank: number | null; of: number }

const TITLES: Record<string, string> = {
  Isolation: "Isolation", Transition: "Transition", PRBallHandler: "Pick and roll, ball handler",
  PRRollman: "Pick and roll, roll man", Postup: "Post up", Spotup: "Spot up", Handoff: "Handoff", Cut: "Cut",
  OffScreen: "Off screen", OffRebound: "Putback", Misc: "Other",
}

const Rank = ({ rank, of }: { rank?: number | null; of?: number }) => <span className="text-soft max-sm:text-[12px]">{placeOf(rank, of)}</span>

/** With `player`, each game has a button that makes a card for that player. */
export function GameLog({ rows, kind, player }: { rows: GameRow[]; kind: Kind; player?: number }) {
  const day = (r: GameRow) => showDay(localDay(r.START_UTC, r.GAME_DATE), { month: "short", day: "numeric" })
  const whole = (r: GameRow, c: string) => format(r[c], "whole")
  const shots = (r: GameRow, made: string, tried: string) => `${whole(r, made)}-${whole(r, tried)}`
  const n = (r: GameRow, ...columns: string[]) => columns.map((c) => r[c] as number | null)
  return (
    <Panel title="Game log" className="mt-4" note={`${rows.length} ${rows.length === 1 ? "game" : "games"}`}>
      <SmallTable tall label="Game log" sorted="Date" head={[["Date", "Your time zone"], ["Game", "Home games are written with vs., away games with @"], ["W/L", "Win or loss"],
        ...(kind === "players" ? [["MIN", "Minutes on the court"] as [string, string]] : []),
        ...["PTS", "REB", "AST", "STL", "BLK", "TOV"].map((s): [string, string] => [s, titleOf(kind, s)]),
        ["FG", "Field goals made and attempted"], ["3P", "Threes made and attempted"], ["FT", "Free throws made and attempted"],
        ["+/−", kind === "players" ? "Plus/minus: team's margin with the player on the court" : "Final margin"]]}
        rows={rows.map((r) => ({ key: `${r.GAME_ID}`,
          values: [Date.parse(r.START_UTC ?? r.GAME_DATE), null, r.WL ? Number(r.WL === "W") : null, ...(kind === "players" ? n(r, "MIN") : []), ...n(r, "PTS", "REB", "AST", "STL", "BLK", "TOV", "FGM", "FG3M", "FTM", "PLUS_MINUS")], cells: [
          <span className="flex items-center justify-between gap-1 whitespace-nowrap"><GameLink id={r.GAME_ID}>{day(r)}</GameLink>{player && <GameCardLink id={player} game={r.GAME_ID} label={`Make a card of the game on ${day(r)}`} />}</span>, <Matchup text={r.MATCHUP} />,
          <span className={`font-bold ${r.WL === "W" ? "text-good" : r.WL === "L" ? "text-bad" : ""}`}>{r.WL}</span>,
          ...(kind === "players" ? [whole(r, "MIN")] : []),
          <strong>{whole(r, "PTS")}</strong>, whole(r, "REB"), whole(r, "AST"), whole(r, "STL"), whole(r, "BLK"), whole(r, "TOV"),
          shots(r, "FGM", "FGA"), shots(r, "FG3M", "FG3A"), shots(r, "FTM", "FTA"), <span className={Number(r.PLUS_MINUS) > 0 ? "text-good" : Number(r.PLUS_MINUS) < 0 ? "text-bad" : ""}>{format(r.PLUS_MINUS, "signed").replace(".0", "")}</span>,
        ] }))} />
    </Panel>
  )
}

export function PlayTypes({ kind, id }: { kind: Kind; id: string }) {
  const { data, error, retry } = useApi<{ rows: PlayType[] }>(usePeriod().path(`/${kind}/${id}/play-types`))
  if (error) return <PanelFailed title="Play types on offense" error={error} retry={retry} />
  const rows = data?.rows.filter((r) => r.TYPE_GROUPING === "offensive").sort((a, b) => (b.POSS ?? 0) - (a.POSS ?? 0)) ?? []
  if (!rows.length) return null
  const teams = new Set(rows.map((r) => r.TEAM_ID)).size
  return (
    <Panel title="Play types on offense" note="Per game">
      <SmallTable label="Play types" sorted="Poss" low={["Rank"]} head={[["Play", "Type of play"], ["Share%", "Share of all possessions"],
        ["Poss", "Possessions per game"], ["PPP", "Points per possession"], ["Rank", "League rank in points per possession"], ["eFG%", titleOf(kind, "EFG_PCT")]]}
        rows={rows.map((r) => ({ key: `${r.PLAY_TYPE}-${r.TEAM_ID}`, values: [null, r.POSS_PCT, r.POSS, r.PPP, r.RANK, r.EFG_PCT],
          cells: [<>{TITLES[r.PLAY_TYPE] ?? r.PLAY_TYPE}{teams > 1 && <> <TeamMark className="sm:ml-1" team={r.TEAM_ABBREVIATION} id={r.TEAM_ID} /></>}</>,
            format(r.POSS_PCT, "share"), format(r.POSS, "one"), <Rated percentile={r.PERCENTILE == null ? null : r.PERCENTILE * 100}>{format(r.PPP, "two")}</Rated>, <Rank rank={r.RANK} of={r.OF} />, format(r.EFG_PCT, "share")],
        }))} />
    </Panel>
  )
}

const ZONES = [["RESTRICTED_AREA", "At the rim"], ["IN_THE_PAINT_NON_RA", "Paint, not at the rim"], ["MID_RANGE", "Mid-range"],
  ["CORNER_3", "Corner three"], ["ABOVE_THE_BREAK_3", "Other threes"]]

export function ShotZones({ kind, id }: { kind: Kind; id: string }) {
  const { path, earlier, value } = usePeriod()
  const { data, error, retry } = useApi<{ stats: Stats }>(path(`/${kind}/${id}/stats/shot_zones`))
  if (error) return <PanelFailed title="Shot zones" error={error} retry={retry} />
  const attempts = ZONES.map(([zone]) => data?.stats[`${zone}_FGA`]?.value ?? 0)
  const total = attempts.reduce((a, b) => a + b, 0)
  if (!data || !total) return null
  return (
    <Panel title="Shot zones" note={earlier ? value : "This season"}>
      <SmallTable label="Shot zones" low={["Rank"]} head={[["Zone", "Area of the court"], ["Share%", "Share of all shots"], ["FGM", "Shots made"], ["FGA", "Shots attempted"], ["FG%", "Field goal percentage"], ["Rank", `League rank in FG%${kind === "players" ? ", among those with enough minutes and shots" : ""}`]]}
        rows={ZONES.map(([zone, name], i) => {
          const pct = data.stats[`${zone}_FG_PCT`]
          return { key: zone, values: [null, attempts[i] / total, data.stats[`${zone}_FGM`]?.value, attempts[i], attempts[i] ? pct?.value : null, pct?.rank],
            cells: [name, format(attempts[i] / total, "share"), format(data.stats[`${zone}_FGM`]?.value, "whole"),
              format(attempts[i], "whole"), attempts[i] ? <Rated percentile={pct?.percentile}>{format(pct?.value, "share")}</Rated> : "–", <Rank rank={pct?.rank} of={pct?.of} />] }
        })} />
    </Panel>
  )
}

export function OnOff({ kind, id }: { kind: Kind; id: string }) {
  const { data, error, retry } = useApi<{ rows: OnOff[] }>(usePeriod().path(`/${kind}/${id}/on-off`))
  if (error) return <PanelFailed title="With and without" error={error} retry={retry} />
  const rows = [...(data?.rows ?? [])].sort((a, b) => (b.net_difference ?? -999) - (a.net_difference ?? -999))
  if (!rows.length) return null
  return (
    <Panel title={kind === "players" ? "Team with and without this player" : "With and without each player"} note="Point differential per 100 possessions">
      <SmallTable tall label="On and off court" sorted="Diff" low={["Rank"]} head={[[kind === "players" ? "Team" : "Player", ""], ["MIN", "Minutes on the court this season"],
        ["On", "Point differential per 100 possessions with the player on the court"], ["Off", "Point differential per 100 possessions with the player off the court"],
        ["Diff", "Difference between on and off"], ["Rank", "League rank among players with at least 10 minutes per team game"]]}
        rows={rows.map((r) => ({ key: `${r.player_id}-${r.team_id}`, values: [null, r.on?.MIN, r.on?.NET_RATING, r.off?.NET_RATING, r.net_difference, r.rank], cells: [
          kind === "players" ? <TeamMark team={r.team} id={r.team_id} /> : <NameLink kind="players" id={r.player_id} className="[overflow-wrap:anywhere]">{r.name}</NameLink>,
          format(r.on?.MIN, "whole"), format(r.on?.NET_RATING, "signed"), format(r.off?.NET_RATING, "signed"),
          <strong>{format(r.net_difference, "signed")}</strong>, <Rank rank={r.rank} of={r.of} />] }))} />
    </Panel>
  )
}
