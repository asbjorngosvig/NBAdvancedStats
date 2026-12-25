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

const PTS = box("PTS", "PTS", "Points")
const TS = col("TS_PCT", "TS%", "True shooting: points per shot, counting threes and free throws", "share")
const EFG = col("EFG_PCT", "eFG%", "Effective field goal percentage: a three counts 1.5 times", "share")
const USG = col("USG_PCT", "USG%", "Usage: share of the team's plays a player finishes while on the court", "percent")
const GP = col("GP", "GP", "Games played", "whole", { plain: true })
const MIN = col("MIN_PG", "MIN", "Minutes per game", "one", { plain: true })
const drives = from("track_drives"), passing = from("track_passing"), touches = from("track_possessions")
const catchShoot = from("track_catch_shoot"), pullUp = from("track_pull_up_shot"), boards = from("track_rebounding")
const rim = from("track_defense"), hustle = from("hustle"), misc = from("misc"), zones = from("shot_zones")
const onCourt = from("advanced")

const shooting: Section[] = [
  { name: "Field goals", columns: [
    box("FGM", "FGM", "Field goals made"), box("FGA", "FGA", "Field goals attempted"),
    col("FG_PCT", "FG%", "Field goal percentage", "share"), EFG, TS] },
  { name: "Threes", columns: [
    box("FG3M", "3PM", "Three-pointers made"), box("FG3A", "3PA", "Three-pointers attempted"),
    col("FG3_PCT", "3P%", "Three-point percentage", "share"),
    col("FG3A_RATE", "3PAr", "Share of shots that are threes", "share")] },
  { name: "Free throws", columns: [
    box("FTA", "FTA", "Free throws attempted"), col("FT_PCT", "FT%", "Free throw percentage", "share")] },
  { name: "Shot type, per game", columns: [
    catchShoot("CATCH_SHOOT_FGA", "C&S FGA", "Catch-and-shoot attempts"),
    catchShoot("CATCH_SHOOT_EFG_PCT", "C&S eFG%", "Catch-and-shoot effective percentage", "share"),
    pullUp("PULL_UP_FGA", "Pull-up FGA", "Pull-up attempts"),
    pullUp("PULL_UP_EFG_PCT", "Pull-up eFG%", "Pull-up effective percentage", "share")] },
  { name: "Zones, season", columns: [
    zones("RESTRICTED_AREA_FGA", "Rim FGA", "Attempts at the rim this season", "whole"),
    zones("RESTRICTED_AREA_FG_PCT", "Rim FG%", "Percentage at the rim", "share"),
    zones("MID_RANGE_FGA", "Mid FGA", "Mid-range attempts this season", "whole"),
    zones("MID_RANGE_FG_PCT", "Mid FG%", "Mid-range percentage", "share")] },
]
const playmaking: Section[] = [
  { name: "Box score", columns: [
    box("AST", "AST", "Assists"), box("TOV", "TOV", "Turnovers", { low: true }),
    col("TOV_PCT", "TOV%", "Turnovers per 100 plays", "percent", { low: true })] },
  { name: "Passing, per game", columns: [
    passing("PASSES_MADE", "Passes", "Passes made"),
    passing("POTENTIAL_AST", "Pot. AST", "Potential assists: passes to a shot, made or missed"),
    passing("SECONDARY_AST", "2nd AST", "Secondary assists: the pass before the assist"),
    passing("AST_POINTS_CREATED", "AST PTS", "Points created by assists")] },
  { name: "Touches, per game", columns: [
    touches("TOUCHES", "Touches", "Touches"),
    touches("AVG_SEC_PER_TOUCH", "Sec/touch", "Seconds per touch", "two"),
    touches("PTS_PER_TOUCH", "PTS/touch", "Points per touch", "two")] },
]
const rebounding: Section[] = [
  { name: "Box score", columns: [
    box("REB", "REB", "Rebounds"), box("OREB", "OREB", "Offensive rebounds"), box("DREB", "DREB", "Defensive rebounds")] },
  { name: "Share of available", columns: [
    col("OREB_PCT", "OREB%", "Offensive rebounds grabbed while on the court", "percent"),
    col("DREB_PCT", "DREB%", "Defensive rebounds grabbed while on the court", "percent")] },
  { name: "Tracking, per game", columns: [
    boards("REB_CHANCES", "Chances", "Rebound chances: within 3.5 feet of the ball"),
    boards("REB_CHANCE_PCT", "Chance%", "Share of chances grabbed", "share"),
    boards("REB_CONTEST_PCT", "Contested%", "Share of rebounds that were contested", "share"),
    hustle("BOX_OUTS", "Box outs", "Box outs")] },
]
const defenseTracking: Section[] = [
  { name: "At the rim, per game", columns: [
    rim("DEF_RIM_FGA", "Rim FGA", "Shots defended at the rim"),
    rim("DEF_RIM_FG_PCT", "Rim FG%", "Percentage opponents make at the rim", "share", { low: true })] },
  { name: "Hustle, per game", columns: [
    hustle("DEFLECTIONS", "Deflections", "Deflections"), hustle("CONTESTED_SHOTS", "Contests", "Contested shots"),
    hustle("CHARGES_DRAWN", "Charges", "Charges drawn", "two", { plain: true }),
    hustle("LOOSE_BALLS_RECOVERED", "Loose balls", "Loose balls recovered")] },
]

export const CATEGORIES: Record<Kind, Category[]> = {
  players: [
    { id: "overview", name: "Overview", sort: "PTS", sections: [
      { name: "Playing time", columns: [GP, MIN] },
      { name: "Box score", columns: [PTS, box("REB", "REB", "Rebounds"), box("AST", "AST", "Assists"),
        box("STL", "STL", "Steals"), box("BLK", "BLK", "Blocks"), box("TOV", "TOV", "Turnovers", { low: true })] },
      { name: "Efficiency", columns: [TS, USG] },
      { name: "Impact", columns: [col("PER", "PER", "Player Efficiency Rating, 15 is average", "one"),
        col("BPM", "BPM", "Box Plus/Minus: points per 100 possessions above average", "signed"),
        col("VORP", "VORP", "Value over replacement player", "one"), col("WS", "WS", "Win Shares", "one")] }] },
    { id: "scoring", name: "Scoring", sort: "PTS", sections: [
      { name: "Volume", columns: [PTS, box("FGA", "FGA", "Field goals attempted"),
        box("FTA", "FTA", "Free throws attempted"), USG] },
      { name: "Efficiency", columns: [TS, EFG,
        col("FTA_RATE", "FTr", "Free throws attempted per shot", "fraction")] },
      { name: "Drives, per game", columns: [drives("DRIVES", "Drives", "Drives to the basket"),
        drives("DRIVE_PTS", "Drive PTS", "Points on drives"),
        drives("DRIVE_FG_PCT", "Drive FG%", "Percentage on drives", "share")] },
      { name: "Where points come from, per game", columns: [misc("PTS_PAINT", "Paint", "Points in the paint"),
        misc("PTS_FB", "Fast break", "Fast break points"), misc("PTS_2ND_CHANCE", "2nd chance", "Second chance points"),
        from("scoring")("PCT_UAST_FGM", "Unassisted%", "Share of made shots without an assist", "share")] }] },
    { id: "shooting", name: "Shooting", sort: "FG3M", sections: shooting },
    { id: "playmaking", name: "Playmaking", sort: "AST", sections: [
      { ...playmaking[0], columns: [...playmaking[0].columns,
        col("AST_PCT", "AST%", "Share of teammates' baskets assisted while on the court", "percent")] },
      ...playmaking.slice(1)] },
    { id: "rebounding", name: "Rebounding", sort: "REB", sections: [rebounding[0],
      { ...rebounding[1], columns: [col("REB_PCT", "REB%", "Rebounds grabbed while on the court", "percent"),
        ...rebounding[1].columns] }, rebounding[2]] },
    { id: "defense", name: "Defense", sort: "DBPM", sections: [
      { name: "Box score", columns: [box("STL", "STL", "Steals"), box("BLK", "BLK", "Blocks"),
        box("PF", "PF", "Personal fouls", { low: true }),
        col("STL_PCT", "STL%", "Steals per 100 opponent possessions", "percent"),
        col("BLK_PCT", "BLK%", "Share of opponents' two-pointers blocked", "percent")] },
      { name: "Impact", columns: [col("DBPM", "DBPM", "Defensive Box Plus/Minus", "signed"),
        col("DWS", "DWS", "Defensive Win Shares", "one")] },
      ...defenseTracking] },
    { id: "impact", name: "Impact", sort: "BPM", sections: [
      { name: "Box Plus/Minus", columns: [
        col("BPM", "BPM", "Box Plus/Minus: points per 100 possessions above average", "signed"),
        col("OBPM", "OBPM", "Offensive Box Plus/Minus", "signed"),
        col("DBPM", "DBPM", "Defensive Box Plus/Minus", "signed"),
        col("VORP", "VORP", "Value over replacement player", "one")] },
      { name: "Win Shares", columns: [col("WS", "WS", "Win Shares", "one"),
        col("OWS", "OWS", "Offensive Win Shares", "one"), col("DWS", "DWS", "Defensive Win Shares", "one"),
        col("WS_PER48", "WS/48", "Win Shares per 48 minutes, .100 is average", "fraction")] },
      { name: "All-in-one", columns: [col("PER", "PER", "Player Efficiency Rating, 15 is average", "one"),
        onCourt("PIE", "PIE", "NBA.com's Player Impact Estimate", "share")] },
      { name: "Team while on court", columns: [
        onCourt("OFF_RATING", "ORTG", "Points scored per 100 possessions"),
        onCourt("DEF_RATING", "DRTG", "Points allowed per 100 possessions", "one", { low: true }),
        onCourt("NET_RATING", "NET", "Difference per 100 possessions", "signed")] }] },
  ],
  teams: [
    { id: "overview", name: "Overview", sort: "SRS", sections: [
      { name: "Record", columns: [col("W", "W", "Wins", "whole"), col("L", "L", "Losses", "whole", { low: true }),
        col("W_PCT", "W%", "Share of games won", "fraction")] },
      { name: "Per 100 possessions", columns: [col("NETRTG", "NET", "Points better than opponents", "signed"),
        col("ORTG", "ORTG", "Points scored", "one"), col("DRTG", "DRTG", "Points allowed", "one", { low: true })] },
      { name: "Strength", columns: [
        col("SRS", "SRS", "Simple Rating System: margin adjusted for the opponents", "signed"),
        col("PACE", "Pace", "Possessions per 48 minutes", "one", { plain: true })] },
      { name: "Points", columns: [PTS, box("OPP_PTS", "Opp PTS", "Opponents' points", { low: true })] }] },
    { id: "factors", name: "Four factors", sort: "EFG_PCT", sections: [
      { name: "Offense", columns: [EFG,
        col("TOV_PCT", "TOV%", "Turnovers per 100 plays", "percent", { low: true }),
        col("OREB_PCT", "OREB%", "Offensive rebounds grabbed", "percent"),
        col("FTM_RATE", "FT rate", "Free throws made per shot", "fraction")] },
      { name: "Defense", columns: [
        col("OPP_EFG_PCT", "Opp eFG%", "Opponents' effective percentage", "share", { low: true }),
        col("OPP_TOV_PCT", "Opp TOV%", "Opponents' turnovers per 100 plays", "percent"),
        col("DREB_PCT", "DREB%", "Defensive rebounds grabbed", "percent"),
        col("OPP_FTM_RATE", "Opp FT rate", "Opponents' free throws made per shot", "fraction", { low: true })] }] },
    { id: "shooting", name: "Shooting", sort: "TS_PCT", sections: shooting },
    { id: "playmaking", name: "Playmaking", sort: "AST", sections: playmaking },
    { id: "rebounding", name: "Rebounding", sort: "REB", sections: rebounding },
    { id: "defense", name: "Defense", sort: "DRTG", sections: [
      { name: "Results", columns: [
        col("DRTG", "DRTG", "Points allowed per 100 possessions", "one", { low: true }),
        col("OPP_FG_PCT", "Opp FG%", "Opponents' field goal percentage", "share", { low: true }),
        col("OPP_FG3_PCT", "Opp 3P%", "Opponents' three-point percentage", "share", { low: true })] },
      { name: "Box score", columns: [box("STL", "STL", "Steals"), box("BLK", "BLK", "Blocks"),
        box("PF", "PF", "Personal fouls", { low: true }), box("OPP_TOV", "Opp TOV", "Opponents' turnovers")] },
      ...defenseTracking] },
    { id: "strength", name: "Strength", sort: "ADJ_NETRTG", sections: [
      { name: "Adjusted for opponents", columns: [
        col("ADJ_NETRTG", "Adj NET", "Net rating with the opponents' strength taken out", "signed"),
        col("ADJ_ORTG", "Adj ORTG", "Offense adjusted for opponents", "one"),
        col("ADJ_DRTG", "Adj DRTG", "Defense adjusted for opponents", "one", { low: true })] },
      { name: "Schedule", columns: [col("MOV", "MOV", "Average margin of victory", "signed"),
        col("SOS", "SOS", "Strength of schedule", "signed", { plain: true }), col("SRS", "SRS", "Margin plus schedule", "signed")] },
      { name: "Luck", columns: [col("W", "W", "Wins", "whole"),
        col("EXPECTED_W", "Exp. W", "Wins expected from points scored and allowed", "one")] }] },
  ],
}

/** The name of a column in the API, which depends on the mode for box score stats. */
export const statName = (c: Column, mode: Mode) => (c.scaled ? c.stat + MODES[mode].suffix : c.stat)

/** Totals are whole numbers, averages are not. */
export const formatOf = (c: Column, mode: Mode): Format => (c.scaled && mode === "total" ? "whole" : c.format)

export const columnsOf = (category: Category) => category.sections.flatMap((s) => s.columns)

/** Each group is one request, with only the columns that are needed. */
export function groupsNeeded(category: Category, mode: Mode): Record<string, string[]> {
  const needed: Record<string, string[]> = {}
  for (const c of columnsOf(category)) (needed[c.group] ??= []).push(statName(c, mode))
  return needed
}
