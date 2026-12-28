import { STOCKS } from "./stats"

/** What the short names in the tables stand for, by the name in the API. Also what the glossary can be searched for. */
export const FULL_NAMES: Record<string, string> = {
  RATING: "Overall rating and tier", OFFENSE_RATING: "Offense rating", DEFENSE_RATING: "Defense rating",
  GP: "Games played", MIN_PG: "Minutes per game", PTS: "Points", REB: "Rebounds", AST: "Assists",
  STL: "Steals", BLK: "Blocks", TOV: "Turnovers", PF: "Personal fouls", OREB: "Offensive rebounds", DREB: "Defensive rebounds",
  FGM: "Field goals made", FGA: "Field goals attempted", FG_PCT: "Field goal percentage", FG3M: "Three-pointers made",
  FG3A: "Three-pointers attempted", FG3_PCT: "Three-point percentage", REAL_3P_PCT: "Real three-point percentage", FG3A_RATE: "Three-point attempt rate",
  FTA: "Free throws attempted", FT_PCT: "Free throw percentage", FTA_RATE: "Free throw rate", FTM_RATE: "Free throw rate",
  TS_PCT: "True shooting percentage", EFG_PCT: "Effective field goal percentage", USG_PCT: "Usage rate",
  PER: "Player Efficiency Rating", BPM: "Box Plus/Minus", OBPM: "Offensive Box Plus/Minus", DBPM: "Defensive Box Plus/Minus",
  VORP: "Value over replacement player", WS: "Win Shares", OWS: "Offensive Win Shares", DWS: "Defensive Win Shares",
  WS_PER48: "Win Shares per 48 minutes", PIE: "Player Impact Estimate",
  OFF_RATING: "Offensive rating, on the court", DEF_RATING: "Defensive rating, on the court", NET_RATING: "Net rating, on the court",
  ORTG: "Offensive rating", DRTG: "Defensive rating", NETRTG: "Net rating", ADJ_ORTG: "Adjusted offensive rating",
  ADJ_DRTG: "Adjusted defensive rating", ADJ_NETRTG: "Adjusted net rating",
  SRS: "Simple Rating System", SOS: "Strength of schedule", MOV: "Margin of victory", PACE: "Pace, or tempo",
  W: "Wins", L: "Losses", W_PCT: "Win percentage", EXPECTED_W: "Expected wins", OPP_PTS: "Opponents' points",
  AST_PCT: "Assist percentage", TOV_PCT: "Turnover percentage", STL_PCT: "Steal percentage", BLK_PCT: "Block percentage",
  REB_PCT: "Rebound percentage", OREB_PCT: "Offensive rebound percentage", DREB_PCT: "Defensive rebound percentage",
  OPP_EFG_PCT: "Opponents' effective field goal percentage", OPP_TOV_PCT: "Opponents' turnover percentage", OPP_TOV: "Opponents' turnovers",
  OPP_FTM_RATE: "Opponents' free throw rate", OPP_FG_PCT: "Opponents' field goal percentage", OPP_FG3_PCT: "Opponents' three-point percentage",
  POTENTIAL_AST: "Potential assists", SECONDARY_AST: "Secondary assists", AST_POINTS_CREATED: "Points created by assists",
  CATCH_SHOOT_FGA: "Catch-and-shoot attempts", CATCH_SHOOT_EFG_PCT: "Catch-and-shoot effective field goal percentage",
  PULL_UP_FGA: "Pull-up attempts", PULL_UP_EFG_PCT: "Pull-up effective field goal percentage",
  RESTRICTED_AREA_FGA: "Attempts at the rim", RESTRICTED_AREA_FG_PCT: "Field goal percentage at the rim",
  MID_RANGE_FGA: "Mid-range attempts", MID_RANGE_FG_PCT: "Mid-range field goal percentage",
  DEF_RIM_FGA: "Rim attempts defended", DEF_RIM_FG_PCT: "Rim protection",
  PTS_PAINT: "Points in the paint", PTS_FB: "Fast break points", PTS_2ND_CHANCE: "Second chance points", PCT_UAST_FGM: "Unassisted baskets",
  DRIVE_PTS: "Points on drives", DRIVE_FG_PCT: "Field goal percentage on drives", CONTESTED_SHOTS: "Shots contested",
  REB_CHANCES: "Rebound chances", REB_CHANCE_PCT: "Rebound chances grabbed", REB_CONTEST_PCT: "Contested rebounds",
  CHARGES_DRAWN: "Charges drawn", AVG_SEC_PER_TOUCH: "Seconds per touch", PTS_PER_TOUCH: "Points per touch",
}

/** Used in the smaller tables, on the pages of players and teams and in the standings. */
export const GAME_SCORE = "How much a player did in one game, from everything in the box score. 10 is average, 40 is outstanding"

export const OTHER_STATS: { label: string; name?: string; title: string }[] = [
  { label: "On", name: "On court", title: "Team's net rating with the player on the court" },
  { label: "Off", name: "Off court", title: "Team's net rating with the player off the court" },
  { label: "Diff", name: "On/off difference", title: "Difference between on and off" },
  { label: "+/−", name: "Plus/minus", title: "Team's margin while the player is on the court" },
  { label: STOCKS.label, name: "Steals plus blocks", title: STOCKS.title },
  { label: "PPP", name: "Points per possession", title: "Points per possession on a type of play" },
  { label: "Poss", name: "Possessions", title: "Possessions per game on a type of play" },
  { label: "Share%", title: "Share of all shots or possessions" },
  { label: "Game Score", title: GAME_SCORE },
  { label: "GB", name: "Games behind", title: "Games behind the conference leader" },
  { label: "L10", name: "Last 10 games", title: "Record in the last ten games" },
]
