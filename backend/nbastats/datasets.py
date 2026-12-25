"""Catalog of everything we download.

Each Dataset is one request that fills one slice of one table. `const` holds
extra column values that identify the slice when several requests share a table.
"""
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Dataset:
    key: str
    table: str
    endpoint: str
    params: dict = field(default_factory=dict)
    const: dict = field(default_factory=dict)
    result_set: str | None = None  # default: the first result set
    allow_empty: bool = False
    season_types: tuple[str, ...] | None = None  # default: all


MEASURES = {
    "team": ["Base", "Advanced", "Four Factors", "Misc", "Scoring", "Opponent", "Defense"],
    "player": ["Base", "Advanced", "Misc", "Scoring", "Usage", "Defense"],
}
TRACKING = [
    "SpeedDistance", "Rebounding", "Possessions", "CatchShoot", "PullUpShot", "Defense",
    "Drives", "Passing", "ElbowTouch", "PostTouch", "PaintTouch", "Efficiency",
]
PLAY_TYPES = [
    "Transition", "Isolation", "PRBallHandler", "PRRollman", "Postup", "Spotup",
    "Handoff", "Cut", "OffScreen", "OffRebound", "Misc",
]
DEFENSE_CATEGORIES = [
    "Overall", "3 Pointers", "2 Pointers", "Less Than 6Ft", "Less Than 10Ft", "Greater Than 15Ft",
]


# One request for the whole season, so it is not part of the catalog of one season type.
SCHEDULE = Dataset("schedule", "schedule", "ScheduleLeagueV2")
WHOLE_SEASON = "All"  # its season type in the database


def slug(text: str) -> str:
    out = "".join(("_" + c.lower()) if c.isupper() else c for c in text.replace(" ", ""))
    return out.strip("_")


def build_catalog(team_ids: list[int]) -> list[Dataset]:
    d = [
        Dataset("standings", "standings", "LeagueStandingsV3", season_types=("Regular Season",)),
        Dataset("players", "players", "PlayerIndex"),
        Dataset("team_games", "team_games", "LeagueGameLog", {"player_or_team_abbreviation": "T"}),
        Dataset("player_games", "player_games", "LeagueGameLog", {"player_or_team_abbreviation": "P"}),
    ]
    for who, measures in MEASURES.items():
        stats, clutch, shots, hustle, letter = {
            "team": ("LeagueDashTeamStats", "LeagueDashTeamClutch", "LeagueDashTeamShotLocations",
                     "LeagueHustleStatsTeam", "T"),
            "player": ("LeagueDashPlayerStats", "LeagueDashPlayerClutch", "LeagueDashPlayerShotLocations",
                       "LeagueHustleStatsPlayer", "P"),
        }[who]
        for m in measures:
            table = f"{who}_{slug(m)}"
            d.append(Dataset(table, table, stats,
                             {"measure_type_detailed_defense": m, "per_mode_detailed": "PerGame"}))
        for mode in ("Totals", "Per100Possessions"):
            table = f"{who}_base_{slug(mode)}"
            d.append(Dataset(table, table, stats,
                             {"measure_type_detailed_defense": "Base", "per_mode_detailed": mode}))
        # Opponent totals are needed for BPM, Win Shares and the defensive four factors.
        if who == "team":
            d.append(Dataset("team_opponent_totals", "team_opponent_totals", stats,
                             {"measure_type_detailed_defense": "Opponent", "per_mode_detailed": "Totals"}))
        for m in ("Base", "Advanced"):
            table = f"{who}_clutch_{slug(m)}"
            mode = "Totals" if m == "Base" else "PerGame"
            d.append(Dataset(table, table, clutch,
                             {"measure_type_detailed_defense": m, "per_mode_detailed": mode}))
        d.append(Dataset(f"{who}_shot_zones", f"{who}_shot_zones", shots,
                         {"distance_range": "By Zone", "per_mode_detailed": "Totals"}))
        d.append(Dataset(f"{who}_hustle", f"{who}_hustle", hustle, {"per_mode_time": "PerGame"}))
        for t in TRACKING:
            table = f"{who}_track_{slug(t)}"
            d.append(Dataset(table, table, "LeagueDashPtStats",
                             {"player_or_team": who.capitalize(), "pt_measure_type": t,
                              "per_mode_simple": "PerGame"}))
        for play in PLAY_TYPES:
            for side in ("offensive", "defensive"):
                d.append(Dataset(
                    f"{who}_play_{slug(play)}_{side}", f"{who}_play_types", "SynergyPlayTypes",
                    {"player_or_team_abbreviation": letter, "play_type_nullable": play,
                     "type_grouping_nullable": side, "per_mode_simple": "PerGame"},
                    {"PLAY_TYPE": play, "TYPE_GROUPING": side},
                    # NBA.com publishes no individual defense for some play types.
                    allow_empty=who == "player" and side == "defensive"))
    for c in DEFENSE_CATEGORIES:
        d.append(Dataset(f"player_defend_{slug(c)}", "player_shot_defense", "LeagueDashPtDefend",
                         {"defense_category": c, "per_mode_simple": "PerGame"}, {"DEFENSE_CATEGORY": c}))
    # Lineup responses are capped at 2000 rows, so ask team by team.
    for m in ("Base", "Advanced"):
        for tid in team_ids:
            d.append(Dataset(f"lineups_{slug(m)}_{tid}", f"lineups_{slug(m)}", "LeagueDashLineups",
                             {"measure_type_detailed_defense": m, "group_quantity": "5",
                              "per_mode_detailed": "Totals", "team_id_nullable": tid}, {"TEAM_ID": tid}))
    for tid in team_ids:
        for status, rs in (("On", "PlayersOnCourtTeamPlayerOnOffSummary"),
                           ("Off", "PlayersOffCourtTeamPlayerOnOffSummary")):
            d.append(Dataset(f"on_off_{tid}_{status.lower()}", "player_on_off", "TeamPlayerOnOffSummary",
                             {"team_id": tid}, {"TEAM_ID": tid, "COURT_STATUS": status}, result_set=rs))
    return d
