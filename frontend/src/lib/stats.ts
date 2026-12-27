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
export const STOCKS = box("STOCKS", "STOCKS", "Steals and blocks added together")
const RATING = col("RATING", "RTG", "Overall, from 0 to 100. Combines adjusted net rating, record and the last ten games", "whole")
const RATINGS = [
  col("RATING", "RTG", "Overall, from 0 to 100. Combines the offense and defense ratings", "whole"),
  col("OFFENSE_RATING", "OFF", "From 0 to 100. Combines scoring, efficiency, assists, OBPM, OWS and on/off", "whole"),
  col("DEFENSE_RATING", "DEF", "From 0 to 100. Combines defended shots, DBPM, DWS and points allowed on/off", "whole"),
]
const TS = col("TS_PCT", "TS%", "Scoring efficiency, counting twos, threes and free throws", "share")
const EFG = col("EFG_PCT", "eFG%", "Share of shots made, with threes counting 1.5 times", "share")
const FG = col("FG_PCT", "FG%", "Share of shots made", "share")
const FG3 = col("FG3_PCT", "3P%", "Share of threes made", "share")
const FT = col("FT_PCT", "FT%", "Share of free throws made", "share")
const USG = col("USG_PCT", "USG%", "Share of the team's plays finished by the player while on the court", "percent")
const GP = col("GP", "GP", "Games played", "whole", { plain: true })
const MIN = col("MIN_PG", "MPG", "Average minutes on the court per game", "one", { plain: true })
const drives = from("track_drives"), passing = from("track_passing"), touches = from("track_possessions")
const catchShoot = from("track_catch_shoot"), pullUp = from("track_pull_up_shot"), boards = from("track_rebounding")
const rim = from("track_defense"), hustle = from("hustle"), misc = from("misc"), zones = from("shot_zones")
const onCourt = from("advanced")

const shooting: Section[] = [
  { name: "Field goals", columns: [
    box("FGM", "FGM", "Shots made, twos and threes"), box("FGA", "FGA", "Shots taken, twos and threes"),
    FG, EFG, TS] },
  { name: "Threes", columns: [
    box("FG3M", "3PM", "Threes made"), box("FG3A", "3PA", "Threes taken"),
    FG3, col("FG3A_RATE", "3PAr", "Share of shots that are threes", "share")] },
  { name: "Free throws", columns: [
    box("FTA", "FTA", "Free throws taken"), FT] },
  { name: "Shot type, per game", columns: [
    catchShoot("CATCH_SHOOT_FGA", "C&S FGA", "Jump shots taken straight after a catch, without dribbling"),
    catchShoot("CATCH_SHOOT_EFG_PCT", "C&S eFG%", "Share of catch-and-shoot jump shots made, with threes counting 1.5 times", "share"),
    pullUp("PULL_UP_FGA", "Pull-up FGA", "Jump shots taken off the dribble"),
    pullUp("PULL_UP_EFG_PCT", "Pull-up eFG%", "Share of jump shots off the dribble made, with threes counting 1.5 times", "share")] },
  { name: "Zones, season", columns: [
    zones("RESTRICTED_AREA_FGA", "Rim FGA", "Shots taken right at the basket", "whole"),
    zones("RESTRICTED_AREA_FG_PCT", "Rim FG%", "Share of shots made right at the basket", "share"),
    zones("MID_RANGE_FGA", "Mid FGA", "Shots taken between the paint and the three-point line", "whole"),
    zones("MID_RANGE_FG_PCT", "Mid FG%", "Share of shots made between the paint and the three-point line", "share")] },
]
const playmaking: Section[] = [
  { name: "Box score", columns: [
    box("AST", "AST", "Passes that led straight to a teammate's basket"), box("TOV", "TOV", "Times the ball was lost to the other team", { low: true }),
    col("TOV_PCT", "TOV%", "Turnovers per 100 plays", "percent", { low: true })] },
  { name: "Passing, per game", columns: [
    passing("PASSES_MADE", "Passes", "Passes made to teammates"),
    passing("POTENTIAL_AST", "Pot. AST", "Passes to a teammate who then shot, whether it went in or not"),
    passing("SECONDARY_AST", "2nd AST", "Passes to the player who then made the assist"),
    passing("AST_POINTS_CREATED", "AST PTS", "Points teammates scored from assists")] },
  { name: "Touches, per game", columns: [
    touches("TOUCHES", "Touches", "Times having the ball"),
    touches("AVG_SEC_PER_TOUCH", "Sec/touch", "Seconds the ball is held per touch", "two"),
    touches("PTS_PER_TOUCH", "PTS/touch", "Points scored per touch", "two")] },
]
const rebounding: Section[] = [
  { name: "Box score", columns: [
    box("REB", "REB", "Missed shots collected"), box("OREB", "OREB", "Own team's missed shots collected"), box("DREB", "DREB", "Opponents' missed shots collected")] },
  { name: "Share of available", columns: [
    col("OREB_PCT", "OREB%", "Share of available offensive rebounds collected", "percent"),
    col("DREB_PCT", "DREB%", "Share of available defensive rebounds collected", "percent")] },
  { name: "Tracking, per game", columns: [
    boards("REB_CHANCES", "Chances", "Rebounds close enough to grab, within 3.5 feet"),
    boards("REB_CHANCE_PCT", "Chance%", "Share of rebound chances that were grabbed", "share"),
    boards("REB_CONTEST_PCT", "Contested%", "Share of rebounds won with an opponent close by", "share"),
    hustle("BOX_OUTS", "Box outs", "Times an opponent was kept away from a rebound")] },
]
const defenseTracking: Section[] = [
  { name: "At the rim, per game", columns: [
    rim("DEF_RIM_FGA", "Rim FGA", "Opponent shots at the basket that were defended"),
    rim("DEF_RIM_FG_PCT", "Rim FG%", "Share of defended shots at the basket that opponents still make", "share", { low: true })] },
  { name: "Hustle, per game", columns: [
    hustle("DEFLECTIONS", "Deflections", "Opponents' passes and dribbles knocked off course"), hustle("CONTESTED_SHOTS", "Contests", "Opponents' shots challenged with a raised hand"),
    hustle("CHARGES_DRAWN", "Charges", "Offensive fouls drawn by standing in the way", "two", { plain: true }),
    hustle("LOOSE_BALLS_RECOVERED", "Loose balls", "Loose balls picked up")] },
]

export const CATEGORIES: Record<Kind, Category[]> = {
  players: [
    { id: "overview", name: "Overview", sort: "RATING", sections: [
      { name: "Ratings", columns: RATINGS },
      { name: "Playing time", columns: [GP, MIN] },
      { name: "Box score", columns: [PTS, box("REB", "REB", "Missed shots collected"), box("AST", "AST", "Passes that led straight to a teammate's basket"),
        box("STL", "STL", "Times the ball was taken from an opponent"), box("BLK", "BLK", "Opponents' shots blocked"), box("TOV", "TOV", "Times the ball was lost to the other team", { low: true })] },
      { name: "Efficiency", columns: [FG, FG3, FT, TS, USG] },
      { name: "Impact", columns: [col("PER", "PER", "Everything in the box score as one number per minute, 15 is average", "one"),
        col("BPM", "BPM", "Points added per 100 possessions compared to an average player", "signed"),
        col("VORP", "VORP", "Value added this season over an easily found replacement, from BPM and minutes", "one"), col("WS", "WS", "Number of the team's wins the player has earned", "one")] }] },
    { id: "scoring", name: "Scoring", sort: "PTS", sections: [
      { name: "Volume", columns: [PTS, box("FGA", "FGA", "Shots taken, twos and threes"),
        box("FTA", "FTA", "Free throws taken"), USG] },
      { name: "Efficiency", columns: [TS, EFG,
        col("FTA_RATE", "FTr", "Free throws taken per shot", "fraction")] },
      { name: "Drives, per game", columns: [drives("DRIVES", "Drives", "Times attacking the basket off the dribble from outside"),
        drives("DRIVE_PTS", "Drive PTS", "Points scored on drives"),
        drives("DRIVE_FG_PCT", "Drive FG%", "Share of shots made on drives", "share")] },
      { name: "Where points come from, per game", columns: [misc("PTS_PAINT", "Paint", "Points scored inside the paint"),
        misc("PTS_FB", "Fast break", "Points scored before the defense was in place"), misc("PTS_2ND_CHANCE", "2nd chance", "Points scored after an offensive rebound"),
        from("scoring")("PCT_UAST_FGM", "Unassisted%", "Share of made shots that came without an assist", "share")] }] },
    { id: "shooting", name: "Shooting", sort: "TS_PCT", sections: shooting },
    { id: "playmaking", name: "Playmaking", sort: "AST", sections: [
      { ...playmaking[0], columns: [...playmaking[0].columns,
        col("AST_PCT", "AST%", "Share of teammates' baskets assisted while on the court", "percent")] },
      ...playmaking.slice(1)] },
    { id: "rebounding", name: "Rebounding", sort: "REB", sections: [rebounding[0],
      { ...rebounding[1], columns: [col("REB_PCT", "REB%", "Share of all available rebounds collected while on the court", "percent"),
        ...rebounding[1].columns] }, rebounding[2]] },
    { id: "defense", name: "Defense", sort: "DBPM", sections: [
      { name: "Box score", columns: [box("STL", "STL", "Times the ball was taken from an opponent"), box("BLK", "BLK", "Opponents' shots blocked"),
        box("PF", "PF", "Fouls committed", { low: true }),
        col("STL_PCT", "STL%", "Steals per 100 opponent possessions while on the court", "percent"),
        col("BLK_PCT", "BLK%", "Share of opponents' two-point shots blocked while on the court", "percent")] },
      { name: "Impact", columns: [col("DBPM", "DBPM", "Points saved on defense per 100 possessions compared to an average player", "signed"),
        col("DWS", "DWS", "Number of the team's wins the player has earned on defense", "one")] },
      ...defenseTracking] },
    { id: "impact", name: "Impact", sort: "BPM", sections: [
      { name: "Box Plus/Minus", columns: [
        col("BPM", "BPM", "Points added per 100 possessions compared to an average player", "signed"),
        col("OBPM", "OBPM", "Points added on offense per 100 possessions compared to an average player", "signed"),
        col("DBPM", "DBPM", "Points saved on defense per 100 possessions compared to an average player", "signed"),
        col("VORP", "VORP", "Value added this season over an easily found replacement, from BPM and minutes", "one")] },
      { name: "Win Shares", columns: [col("WS", "WS", "Number of the team's wins the player has earned", "one"),
        col("OWS", "OWS", "Number of the team's wins the player has earned on offense", "one"), col("DWS", "DWS", "Number of the team's wins the player has earned on defense", "one"),
        col("WS_PER48", "WS/48", "Team wins earned per 48 minutes, .100 is average", "fraction")] },
      { name: "All-in-one", columns: [col("PER", "PER", "Everything in the box score as one number per minute, 15 is average", "one"),
        onCourt("PIE", "PIE", "Share of everything good in the box score of a game that is the player's", "share")] },
      { name: "Team while on court", columns: [
        onCourt("OFF_RATING", "ORTG", "Points the team scores per 100 possessions with the player on the court"),
        onCourt("DEF_RATING", "DRTG", "Points the team allows per 100 possessions with the player on the court", "one", { low: true }),
        onCourt("NET_RATING", "NET", "Points the team is better than opponents per 100 possessions with the player on the court", "signed")] }] },
  ],
  teams: [
    { id: "overview", name: "Overview", sort: "W_PCT", sections: [
      { name: "Overall", columns: [RATING] },
      { name: "Record", columns: [col("W", "W", "Games won", "whole"), col("L", "L", "Games lost", "whole", { low: true }),
        col("W_PCT", "W%", "Share of games won", "fraction")] },
      { name: "Per 100 possessions", columns: [col("NETRTG", "NET", "Points better than opponents per 100 possessions", "signed"),
        col("ORTG", "ORTG", "Points scored per 100 possessions", "one"), col("DRTG", "DRTG", "Points allowed per 100 possessions", "one", { low: true })] },
      { name: "Strength", columns: [
        col("SRS", "SRS", "Average winning margin, adjusted for how strong the opponents were", "signed"),
        col("PACE", "Pace", "Possessions per 48 minutes, higher is faster", "one", { plain: true })] },
      { name: "Points", columns: [PTS, box("OPP_PTS", "Opp PTS", "Points allowed", { low: true })] }] },
    { id: "factors", name: "Four factors", sort: "EFG_PCT", sections: [
      { name: "Offense", columns: [EFG,
        col("TOV_PCT", "TOV%", "Turnovers per 100 plays", "percent", { low: true }),
        col("OREB_PCT", "OREB%", "Share of available offensive rebounds collected", "percent"),
        col("FTM_RATE", "FT rate", "Free throws made per shot taken", "fraction")] },
      { name: "Defense", columns: [
        col("OPP_EFG_PCT", "Opp eFG%", "Share of shots opponents make, with threes counting 1.5 times", "share", { low: true }),
        col("OPP_TOV_PCT", "Opp TOV%", "Turnovers forced per 100 opponent plays", "percent"),
        col("DREB_PCT", "DREB%", "Share of available defensive rebounds collected", "percent"),
        col("OPP_FTM_RATE", "Opp FT rate", "Free throws opponents make per shot they take", "fraction", { low: true })] }] },
    { id: "shooting", name: "Shooting", sort: "TS_PCT", sections: shooting },
    { id: "playmaking", name: "Playmaking", sort: "AST", sections: playmaking },
    { id: "rebounding", name: "Rebounding", sort: "REB", sections: rebounding },
    { id: "defense", name: "Defense", sort: "DRTG", sections: [
      { name: "Results", columns: [
        col("DRTG", "DRTG", "Points allowed per 100 possessions", "one", { low: true }),
        col("OPP_FG_PCT", "Opp FG%", "Share of shots opponents make", "share", { low: true }),
        col("OPP_FG3_PCT", "Opp 3P%", "Share of threes opponents make", "share", { low: true })] },
      { name: "Box score", columns: [box("STL", "STL", "Times the ball was taken from an opponent"), box("BLK", "BLK", "Opponents' shots blocked"),
        box("PF", "PF", "Fouls committed", { low: true }), box("OPP_TOV", "Opp TOV", "Turnovers forced")] },
      ...defenseTracking] },
    { id: "strength", name: "Strength", sort: "ADJ_NETRTG", sections: [
      { name: "Adjusted for opponents", columns: [
        col("ADJ_NETRTG", "Adj NET", "Points better than opponents per 100 possessions, adjusted for how strong they were", "signed"),
        col("ADJ_ORTG", "Adj ORTG", "Points scored per 100 possessions, adjusted for how strong the opponents were", "one"),
        col("ADJ_DRTG", "Adj DRTG", "Points allowed per 100 possessions, adjusted for how strong the opponents were", "one", { low: true })] },
      { name: "Schedule", columns: [col("MOV", "MOV", "Average points won or lost by", "signed"),
        col("SOS", "SOS", "Average strength of the opponents faced, in points per game", "signed", { plain: true }), col("SRS", "SRS", "Average winning margin, adjusted for how strong the opponents were", "signed")] },
      { name: "Luck", columns: [col("W", "W", "Games won", "whole"),
        col("EXPECTED_W", "Exp. W", "Wins a team would normally have with these points scored and allowed", "one")] }] },
  ],
}

/** The name of a column in the API, which depends on the mode for box score stats. */
export const statName = (c: Column, mode: Mode) => (c.scaled ? c.stat + MODES[mode].suffix : c.stat)

/** Totals are whole numbers, averages are not. */
export const formatOf = (c: Column, mode: Mode): Format => (c.scaled && mode === "total" ? "whole" : c.format)

export const columnsOf = (category: Category) => category.sections.flatMap((s) => s.columns)

/** The hover text of a stat, for use outside the big tables. */
export function titleOf(kind: Kind, stat: string): string {
  const column = CATEGORIES[kind].flatMap(columnsOf).find((c) => c.stat === stat)
  if (!column) throw new Error(`No description of ${stat}`)
  return column.title
}

/** Each group is one request, with only the columns that are needed. */
export function groupsNeeded(category: Category, mode: Mode): Record<string, string[]> {
  const needed: Record<string, string[]> = {}
  for (const c of columnsOf(category)) (needed[c.group] ??= []).push(statName(c, mode))
  return needed
}
