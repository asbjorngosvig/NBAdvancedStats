"""Player season stats, one row per player.

Everything that depends on the team is calculated for each stint (player and team) and then
combined, so a traded player is measured against the right team in each part of the season.
Rate formulas: https://www.basketball-reference.com/about/glossary.html
"""
import pandas as pd

from .bpm import team_bpm
from .common import BOX, add_columns, ratio, shooting, shot_attempts
from .per import adjusted_per_minutes
from .win_shares import win_shares

BY_MINUTES = ["BPM_POSITION", "BPM_ROLE"]
BY_POSSESSIONS = ["OBPM", "DBPM", "BPM"]


def league_totals(team: pd.DataFrame) -> pd.Series:
    league = team[["GP", "MIN", "POSS", *BOX]].sum()
    league["PACE"] = 48 * league.POSS / (league.MIN / 5)
    return league


def rate_parts(p, t) -> dict:
    """(numerator, denominator) of each percentage. Both can be added up over stints."""
    on_court = p.MIN / (t.MIN / 5)
    plays = shot_attempts(p) + p.TOV
    return {
        "USG_PCT": (plays, on_court * (shot_attempts(t) + t.TOV)),
        "AST_PCT": (p.AST, on_court * t.FGM - p.FGM),
        "TOV_PCT": (p.TOV, plays),
        "OREB_PCT": (p.OREB, on_court * (t.OREB + t.OPP_DREB)),
        "DREB_PCT": (p.DREB, on_court * (t.DREB + t.OPP_OREB)),
        "REB_PCT": (p.REB, on_court * (t.REB + t.OPP_REB)),
        "STL_PCT": (p.STL, on_court * t.POSS),
        "BLK_PCT": (p.BLK, on_court * (t.OPP_FGA - t.OPP_FG3A)),
    }


def calc_stints(games: pd.DataFrame, team: pd.DataFrame, positions: pd.Series, league: pd.Series) -> pd.DataFrame:
    """One row per player and team, with the parts that calc_player adds up."""
    s = games.groupby(["PLAYER_ID", "TEAM_ID"], as_index=False)[["MIN", *BOX]].sum()
    s["POSITION"] = s.PLAYER_ID.map(positions)
    t = team.loc[s.TEAM_ID].set_index(s.index)
    s["POSS"] = s.MIN * t.PACE / 48
    for name, (top, bottom) in rate_parts(s, t).items():
        s[name + "_TOP"], s[name + "_BOTTOM"] = top, bottom
    s["PER_MIN"] = adjusted_per_minutes(s, t, league)
    s["OWS"], s["DWS"] = win_shares(s, t, league)
    league_ortg = 100 * league.PTS / league.POSS
    played = s[s.MIN > 0]
    return s.join(team_bpm(played, t.loc[played.index], league_ortg, played.TEAM_ID))


def calc_player(games: pd.DataFrame, team: pd.DataFrame, positions: pd.Series) -> pd.DataFrame:
    """games: player rows of finished games. team: calc_team() for exactly those games.
    positions: listed position by PLAYER_ID. Returns a frame indexed by PLAYER_ID."""
    stints = calc_stints(games, team, positions, league_totals(team))
    return add_up(games, stints, positions, average_per(stints))


def average_per(stints: pd.DataFrame) -> float:
    """PER_MIN per minute over the whole league, which is a PER of 15."""
    p = stints.groupby("PLAYER_ID")[["PER_MIN", "MIN"]].sum()
    return p.PER_MIN[p.MIN > 0].sum() / p.MIN.sum()


def add_up(games: pd.DataFrame, stints: pd.DataFrame, positions: pd.Series, league_per: float) -> pd.DataFrame:
    """One row per player from their games and stints. league_per: see average_per()."""
    games = games.sort_values(["GAME_DATE", "GAME_ID"])
    stints = stints.copy()
    # Weighted averages are added up as value x weight and divided at the end.
    for columns, weight in ((BY_MINUTES, "MIN"), (BY_POSSESSIONS, "POSS")):
        stints[columns] = stints[columns].mul(stints[weight], axis=0)

    grouped = games.groupby("PLAYER_ID")
    p = grouped[["PLAYER_NAME", "TEAM_ID", "TEAM_ABBREVIATION"]].last()  # the latest team
    p["TEAMS"] = grouped.TEAM_ABBREVIATION.agg(lambda s: ", ".join(s.unique()))
    p["TEAM_COUNT"] = grouped.TEAM_ID.nunique()
    p["POSITION"] = positions.reindex(p.index)
    p["GP"] = grouped.size()
    p = p.join(grouped[["MIN", *BOX]].sum())
    p["STOCKS"] = p.STL + p.BLK
    counted = [*BOX, "STOCKS"]

    by_player = stints.groupby("PLAYER_ID")
    # min_count: a player without any minutes gets a missing value instead of 0.
    total = by_player[[c for c in stints if c.endswith(("_TOP", "_BOTTOM"))]
                      + BY_MINUTES + BY_POSSESSIONS + ["POSS", "PER_MIN", "OWS", "DWS", "VORP"]].sum(min_count=1)
    ws = total.OWS + total.DWS
    rates = [c[:-len("_TOP")] for c in total if c.endswith("_TOP")]
    return add_columns(p, {
        "MIN_PG": p.MIN / p.GP,
        **{f"{c}_PG": p[c] / p.GP for c in counted},
        **{f"{c}_PER36": 36 * ratio(p[c], p.MIN) for c in counted},
        "POSS": total.POSS,
        **{f"{c}_PER100": 100 * ratio(p[c], total.POSS) for c in counted},
        **shooting(p),
        **{c: 100 * ratio(total[c + "_TOP"], total[c + "_BOTTOM"]) for c in rates},
        "PER": 15 * ratio(ratio(total.PER_MIN, p.MIN), league_per),
        "OWS": total.OWS, "DWS": total.DWS, "WS": ws, "WS_PER48": 48 * ratio(ws, p.MIN),
        **{c: ratio(total[c], p.MIN) for c in BY_MINUTES},
        **{c: ratio(total[c], total.POSS) for c in BY_POSSESSIONS},
        "VORP": total.VORP,
    })
