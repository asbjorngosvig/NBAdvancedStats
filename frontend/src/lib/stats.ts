import type { Kind } from "./api"
import type { Format } from "./format"

export type Mode = "game" | "36" | "100" | "total"
export const MODES: Record<Mode, { label: string; suffix: string }> = {
  game: { label: "Per game", suffix: "_PG" },
  36: { label: "Per 36 min", suffix: "_PER36" },
  100: { label: "Per 100 poss", suffix: "_PER100" },
  total: { label: "Totals", suffix: "" },
}
export const MODES_FOR: Record<Kind, Mode[]> = { players: ["game", "36", "100", "total"], teams: ["game", "total"] }

export type Column = {
  stat: string; label: string; title: string; format: Format
  group: string // a group of the API
  scaled?: boolean // follows the chosen mode
  plain?: boolean // neither good nor bad, or nearly everyone has zero, so without colour
  low?: boolean // a low number is good, so sort that way first
}
export type Section = { name: string; columns: Column[] }
export type Category = { id: string; name: string; sort: string; sections: Section[] }

type Extra = Partial<Pick<Column, "group" | "low" | "scaled" | "plain">>
const col = (stat: string, label: string, title: string, format: Format, extra: Extra = {}): Column =>
  ({ stat, label, title, format, group: "calculated", ...extra })
const box = (stat: string, label: string, title: string, extra: Extra = {}) =>
  col(stat, label, title, "one", { scaled: true, ...extra })
const from = (group: string) => (stat: string, label: string, title: string, format: Format = "one", extra: Extra = {}) =>
  col(stat, label, title, format, { group, ...extra })

const PTS = box("PTS", "PTS", "Points scored")
/** Not in the tables, which show both parts. Only at the top of a player's page. */
export const STOCKS = box("STOCKS", "STOCKS", "Steals plus blocks")
const RATING = col("RATING", "RTG", "Overall, from 0 to 100. Combines net rating, record and the last ten games", "whole")
const RATINGS = [
  col("RATING", "RTG", "Overall, from 0 to 100. Combines the offense and defense ratings", "whole"),
  col("OFFENSE_RATING", "OFF", "From 0 to 100. Combines scoring, efficiency, assists, OBPM, OWS and on/off", "whole"),
  col("DEFENSE_RATING", "DEF", "From 0 to 100. Combines defended shots, DBPM, DWS and points allowed on/off", "whole"),
]
const TS = col("TS_PCT", "TS%", "Shooting efficiency on twos, threes and free throws combined", "share")
const EFG = col("EFG_PCT", "eFG%", "Field goal percentage, with threes worth 1.5 times as much", "share")
const FG = col("FG_PCT", "FG%", "Share of shots that go in", "share")
const FG3 = col("FG3_PCT", "3P%", "Share of threes that go in", "share")
/** Only for players, and only for whole seasons. See backend/nbastats/calc/threes.py. */
export const REAL_FG3 = col("REAL_3P_PCT", "Real 3P%", "How well the player probably shoots threes. Earlier seasons and the league average count too", "share")
const FT = col("FT_PCT", "FT%", "Share of free throws that go in", "share")
const USG = col("USG_PCT", "USG%", "Share of the team's plays the player finishes with a shot, free throws or a turnover", "percent")
const GP = col("GP", "GP", "Games played", "whole", { plain: true })
const MIN = col("MIN_PG", "MPG", "Minutes per game", "one", { plain: true })
const drives = from("track_drives"), passing = from("track_passing"), touches = from("track_possessions")
const catchShoot = from("track_catch_shoot"), pullUp = from("track_pull_up_shot"), boards = from("track_rebounding")
const rim = from("track_defense"), hustle = from("hustle"), misc = from("misc"), zones = from("shot_zones")
const onCourt = from("advanced")

const shooting: Section[] = [
  { name: "Field goals", columns: [
    box("FGM", "FGM", "Field goals made"), box("FGA", "FGA", "Field goals attempted"),
    FG, EFG, TS] },
  { name: "Threes", columns: [
    box("FG3M", "3PM", "Threes made"), box("FG3A", "3PA", "Threes attempted"),
    FG3, col("FG3A_RATE", "3PAr", "Share of shots that are threes", "share")] },
  { name: "Free throws", columns: [
    box("FTA", "FTA", "Free throws attempted"), FT] },
  { name: "Shot type, per game", columns: [
    catchShoot("CATCH_SHOOT_FGA", "C&S FGA", "Jump shots taken right off a pass"),
    catchShoot("CATCH_SHOOT_EFG_PCT", "C&S eFG%", "eFG% on jump shots taken right off a pass", "share"),
    pullUp("PULL_UP_FGA", "Pull-up FGA", "Jump shots taken off the dribble"),
    pullUp("PULL_UP_EFG_PCT", "Pull-up eFG%", "eFG% on jump shots taken off the dribble", "share")] },
  { name: "Zones, season", columns: [
    zones("RESTRICTED_AREA_FGA", "Rim FGA", "Shots taken at the rim", "whole"),
    zones("RESTRICTED_AREA_FG_PCT", "Rim FG%", "Field goal percentage at the rim", "share"),
    zones("MID_RANGE_FGA", "Mid FGA", "Shots taken between the paint and the three-point line", "whole"),
    zones("MID_RANGE_FG_PCT", "Mid FG%", "Field goal percentage between the paint and the three-point line", "share")] },
]
const playmaking: Section[] = [
  { name: "Box score", columns: [
    box("AST", "AST", "Passes that led directly to a basket"), box("TOV", "TOV", "Times the ball was lost to the other team", { low: true }),
    col("TOV_PCT", "TOV%", "Turnovers per 100 plays", "percent", { low: true })] },
  { name: "Passing, per game", columns: [
    passing("PASSES_MADE", "Passes", "Passes made"),
    passing("POTENTIAL_AST", "Pot. AST", "Passes that led to a shot, made or missed"),
    passing("SECONDARY_AST", "2nd AST", "Hockey assists: the pass before the assist"),
    passing("AST_POINTS_CREATED", "AST PTS", "Points scored off assists")] },
  { name: "Touches, per game", columns: [
    touches("TOUCHES", "Touches", "Times with the ball"),
    touches("AVG_SEC_PER_TOUCH", "Sec/touch", "Seconds with the ball per touch", "two"),
    touches("PTS_PER_TOUCH", "PTS/touch", "Points scored per touch", "two")] },
]
const rebounding: Section[] = [
  { name: "Box score", columns: [
    box("REB", "REB", "Missed shots grabbed, on offense and defense"), box("OREB", "OREB", "Rebounds after the team's own misses"), box("DREB", "DREB", "Rebounds after opponents' misses")] },
  { name: "Share of available", columns: [
    col("OREB_PCT", "OREB%", "Share of possible offensive rebounds grabbed", "percent"),
    col("DREB_PCT", "DREB%", "Share of possible defensive rebounds grabbed", "percent")] },
  { name: "Tracking, per game", columns: [
    boards("REB_CHANCES", "Chances", "Rebounds that came within 3.5 feet"),
    boards("REB_CHANCE_PCT", "Chance%", "Share of rebound chances grabbed", "share"),
    boards("REB_CONTEST_PCT", "Contested%", "Share of rebounds grabbed with an opponent nearby", "share"),
    hustle("BOX_OUTS", "Box outs", "Opponents boxed out")] },
]
const defenseTracking: Section[] = [
  { name: "At the rim, per game", columns: [
    rim("DEF_RIM_FGA", "Rim FGA", "Shots defended at the rim"),
    rim("DEF_RIM_FG_PCT", "Rim FG%", "Opponents' field goal percentage on shots defended at the rim", "share", { low: true })] },
  { name: "Hustle, per game", columns: [
    hustle("DEFLECTIONS", "Deflections", "Passes and dribbles tipped"), hustle("CONTESTED_SHOTS", "Contests", "Shots contested"),
    hustle("CHARGES_DRAWN", "Charges", "Charges drawn", "two", { plain: true }),
    hustle("LOOSE_BALLS_RECOVERED", "Loose balls", "Loose balls recovered")] },
]

export const CATEGORIES: Record<Kind, Category[]> = {
  players: [
    { id: "overview", name: "Overview", sort: "RATING", sections: [
      { name: "Ratings", columns: RATINGS },
      { name: "Playing time", columns: [GP, MIN] },
      { name: "Box score", columns: [PTS, box("REB", "REB", "Missed shots grabbed, on offense and defense"), box("AST", "AST", "Passes that led directly to a basket"),
        box("STL", "STL", "Balls taken from an opponent"), box("BLK", "BLK", "Opponents' shots blocked"), box("TOV", "TOV", "Times the ball was lost to the other team", { low: true })] },
      { name: "Efficiency", columns: [FG, FG3, FT, TS, USG] },
      { name: "Impact", columns: [col("PER", "PER", "Box score production per minute, where 15 is average", "one"),
        col("BPM", "BPM", "Box score impact per 100 possessions, where 0 is an average player", "signed"),
        col("VORP", "VORP", "Total value over a replacement-level player, from BPM and minutes", "one"), col("WS", "WS", "Team wins credited to the player", "one")] }] },
    { id: "scoring", name: "Scoring", sort: "PTS", sections: [
      { name: "Volume", columns: [PTS, box("FGA", "FGA", "Field goals attempted"),
        box("FTA", "FTA", "Free throws attempted"), USG] },
      { name: "Efficiency", columns: [TS, EFG,
        col("FTA_RATE", "FTr", "Free throws attempted per field goal attempted", "fraction")] },
      { name: "Drives, per game", columns: [drives("DRIVES", "Drives", "Drives to the basket"),
        drives("DRIVE_PTS", "Drive PTS", "Points scored on drives"),
        drives("DRIVE_FG_PCT", "Drive FG%", "Field goal percentage on drives", "share")] },
      { name: "Where points come from, per game", columns: [misc("PTS_PAINT", "Paint", "Points in the paint"),
        misc("PTS_FB", "Fast break", "Fast break points"), misc("PTS_2ND_CHANCE", "2nd chance", "Second chance points, after an offensive rebound"),
        from("scoring")("PCT_UAST_FGM", "Unassisted%", "Share of made shots that were not assisted", "share")] }] },
    { id: "shooting", name: "Shooting", sort: "TS_PCT", sections: shooting.map((s) =>
      s.name === "Threes" ? { ...s, columns: s.columns.flatMap((c) => (c === FG3 ? [c, REAL_FG3] : [c])) } : s) },
    { id: "playmaking", name: "Playmaking", sort: "AST", sections: [
      { ...playmaking[0], columns: [...playmaking[0].columns,
        col("AST_PCT", "AST%", "Share of teammates' baskets assisted while on the court", "percent")] },
      ...playmaking.slice(1)] },
    { id: "rebounding", name: "Rebounding", sort: "REB", sections: [rebounding[0],
      { ...rebounding[1], columns: [col("REB_PCT", "REB%", "Share of possible rebounds grabbed while on the court", "percent"),
        ...rebounding[1].columns] }, rebounding[2]] },
    { id: "defense", name: "Defense", sort: "DBPM", sections: [
      { name: "Box score", columns: [box("STL", "STL", "Balls taken from an opponent"), box("BLK", "BLK", "Opponents' shots blocked"),
        box("PF", "PF", "Fouls committed", { low: true }),
        col("STL_PCT", "STL%", "Steals per 100 opponent possessions while on the court", "percent"),
        col("BLK_PCT", "BLK%", "Share of opponents' two-point shots blocked while on the court", "percent")] },
      { name: "Impact", columns: [col("DBPM", "DBPM", "Defensive impact per 100 possessions, where 0 is an average player", "signed"),
        col("DWS", "DWS", "Team wins credited to the player's defense", "one")] },
      ...defenseTracking] },
    { id: "impact", name: "Impact", sort: "BPM", sections: [
      { name: "Box Plus/Minus", columns: [
        col("BPM", "BPM", "Box score impact per 100 possessions, where 0 is an average player", "signed"),
        col("OBPM", "OBPM", "Offensive impact per 100 possessions, where 0 is an average player", "signed"),
        col("DBPM", "DBPM", "Defensive impact per 100 possessions, where 0 is an average player", "signed"),
        col("VORP", "VORP", "Total value over a replacement-level player, from BPM and minutes", "one")] },
      { name: "Win Shares", columns: [col("WS", "WS", "Team wins credited to the player", "one"),
        col("OWS", "OWS", "Team wins credited to the player's offense", "one"), col("DWS", "DWS", "Team wins credited to the player's defense", "one"),
        col("WS_PER48", "WS/48", "Team wins credited per 48 minutes, where .100 is average", "fraction")] },
      { name: "All-in-one", columns: [col("PER", "PER", "Box score production per minute, where 15 is average", "one"),
        onCourt("PIE", "PIE", "Share of everything that happens in a game, from points to fouls", "share")] },
      { name: "Team while on court", columns: [
        onCourt("OFF_RATING", "ORTG", "Team's points per 100 possessions with the player on the court"),
        onCourt("DEF_RATING", "DRTG", "Opponents' points per 100 possessions with the player on the court", "one", { low: true }),
        onCourt("NET_RATING", "NET", "Team's point differential per 100 possessions with the player on the court", "signed")] }] },
  ],
  teams: [
    { id: "overview", name: "Overview", sort: "W_PCT", sections: [
      { name: "Overall", columns: [RATING] },
      { name: "Record", columns: [col("W", "W", "Games won", "whole"), col("L", "L", "Games lost", "whole", { low: true }),
        col("W_PCT", "W%", "Share of games won", "fraction")] },
      { name: "Per 100 possessions", columns: [col("NETRTG", "NET", "Point differential per 100 possessions", "signed"),
        col("ORTG", "ORTG", "Points scored per 100 possessions", "one"), col("DRTG", "DRTG", "Points allowed per 100 possessions", "one", { low: true })] },
      { name: "Strength", columns: [
        col("SRS", "SRS", "Average margin, adjusted for strength of schedule", "signed"),
        col("PACE", "Pace", "Possessions per 48 minutes", "one", { plain: true })] },
      { name: "Points", columns: [PTS, box("OPP_PTS", "Opp PTS", "Points allowed", { low: true })] }] },
    { id: "factors", name: "Four factors", sort: "EFG_PCT", sections: [
      { name: "Offense", columns: [EFG,
        col("TOV_PCT", "TOV%", "Turnovers per 100 plays", "percent", { low: true }),
        col("OREB_PCT", "OREB%", "Share of possible offensive rebounds grabbed", "percent"),
        col("FTM_RATE", "FT rate", "Free throws made per field goal attempted", "fraction")] },
      { name: "Defense", columns: [
        col("OPP_EFG_PCT", "Opp eFG%", "Opponents' eFG%", "share", { low: true }),
        col("OPP_TOV_PCT", "Opp TOV%", "Turnovers forced per 100 opponent plays", "percent"),
        col("DREB_PCT", "DREB%", "Share of possible defensive rebounds grabbed", "percent"),
        col("OPP_FTM_RATE", "Opp FT rate", "Free throws made per field goal attempted by opponents", "fraction", { low: true })] }] },
    { id: "shooting", name: "Shooting", sort: "TS_PCT", sections: shooting },
    { id: "playmaking", name: "Playmaking", sort: "AST", sections: playmaking },
    { id: "rebounding", name: "Rebounding", sort: "REB", sections: rebounding },
    { id: "defense", name: "Defense", sort: "DRTG", sections: [
      { name: "Results", columns: [
        col("DRTG", "DRTG", "Points allowed per 100 possessions", "one", { low: true }),
        col("OPP_FG_PCT", "Opp FG%", "Opponents' field goal percentage", "share", { low: true }),
        col("OPP_FG3_PCT", "Opp 3P%", "Opponents' three-point percentage", "share", { low: true })] },
      { name: "Box score", columns: [box("STL", "STL", "Balls taken from an opponent"), box("BLK", "BLK", "Opponents' shots blocked"),
        box("PF", "PF", "Fouls committed", { low: true }), box("OPP_TOV", "Opp TOV", "Turnovers forced")] },
      ...defenseTracking] },
    { id: "strength", name: "Strength", sort: "ADJ_NETRTG", sections: [
      { name: "Adjusted for opponents", columns: [
        col("ADJ_NETRTG", "Adj NET", "Net rating, adjusted for strength of schedule", "signed"),
        col("ADJ_ORTG", "Adj ORTG", "Offensive rating, adjusted for strength of schedule", "one"),
        col("ADJ_DRTG", "Adj DRTG", "Defensive rating, adjusted for strength of schedule", "one", { low: true })] },
      { name: "Schedule", columns: [col("MOV", "MOV", "Average margin of victory", "signed"),
        col("SOS", "SOS", "How good the opponents have been, in points per game", "signed", { plain: true }), col("SRS", "SRS", "Average margin, adjusted for strength of schedule", "signed")] },
      { name: "Luck", columns: [col("W", "W", "Games won", "whole"),
        col("EXPECTED_W", "Exp. W", "Expected wins based on points scored and allowed", "one")] }] },
  ],
}

/** The name of a column in the API, which depends on the mode for box score stats. */
export const statName = (c: Column, mode: Mode) => (c.scaled ? c.stat + MODES[mode].suffix : c.stat)

/** Totals are whole numbers, averages are not. */
export const formatOf = (c: Column, mode: Mode): Format => (c.scaled && mode === "total" ? "whole" : c.format)

export const columnsOf = (category: Category) => category.sections.flatMap((s) => s.columns)

/** A stat by its name, for use outside the big tables. */
export function columnOf(kind: Kind, stat: string): Column {
  const column = stat === STOCKS.stat ? STOCKS : CATEGORIES[kind].flatMap(columnsOf).find((c) => c.stat === stat)
  if (!column) throw new Error(`No description of ${stat}`)
  return column
}

/** The hover text of a stat. */
export const titleOf = (kind: Kind, stat: string) => columnOf(kind, stat).title

/** Each group is one request, with only the columns that are needed. */
export function groupsNeeded(columns: Column[], mode: Mode): Record<string, string[]> {
  const needed: Record<string, string[]> = {}
  for (const c of columns) (needed[c.group] ??= []).push(statName(c, mode))
  return needed
}
