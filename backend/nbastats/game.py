"""The stats of one game, worked out from its rows in the game logs.

The formulas are the same as for a season: https://www.basketball-reference.com/about/glossary.html
"""
import pandas as pd

from .calc.common import BOX
from .calc.team import possessions

SHOTS = {"FG_PCT": ("FGM", "FGA"), "FG3_PCT": ("FG3M", "FG3A"), "FT_PCT": ("FTM", "FTA")}


def share(a, b) -> float | None:
    return a / b if b and b > 0 else None


def percentages(row) -> dict:
    """Nobody who took no shots has a percentage."""
    return {**{name: share(row[made], row[tried]) for name, (made, tried) in SHOTS.items()},
            "EFG_PCT": share(row["FGM"] + 0.5 * row["FG3M"], row["FGA"]),
            "TS_PCT": share(row["PTS"], 2 * (row["FGA"] + 0.44 * row["FTA"]))}


def plays(row) -> float:
    return row["FGA"] + 0.44 * row["FTA"] + row["TOV"]


def percent(a, b) -> float | None:
    part = share(a, b)
    return None if part is None else 100 * part


def game_score(p: dict) -> float | None:
    """John Hollinger's Game Score: how much a player did in one game, on about the same scale as points.

    None if a number is missing."""
    if any(p.get(c) is None for c in BOX):
        return None
    return (p["PTS"] + 0.4 * p["FGM"] - 0.7 * p["FGA"] - 0.4 * (p["FTA"] - p["FTM"]) + 0.7 * p["OREB"]
            + 0.3 * p["DREB"] + p["STL"] + 0.7 * p["AST"] + 0.7 * p["BLK"] - 0.4 * p["PF"] - p["TOV"])


def team_stats(own: dict, other: dict) -> dict:
    """`own` and `other` are the box scores of the two teams."""
    both = pd.DataFrame([{**{c: own[c] for c in BOX}, **{f"OPP_{c}": other[c] for c in BOX}}])
    poss = float(possessions(both).iloc[0])
    ortg, drtg = percent(own["PTS"], poss), percent(other["PTS"], poss)
    return {**{c: own[c] for c in BOX}, **percentages(own), "STOCKS": own["STL"] + own["BLK"],
            "TOV_PCT": percent(own["TOV"], plays(own)),
            "OREB_PCT": percent(own["OREB"], own["OREB"] + other["DREB"]),
            "DREB_PCT": percent(own["DREB"], own["DREB"] + other["OREB"]),
            "FTM_RATE": share(own["FTM"], own["FGA"]), "POSS": poss,
            "PACE": poss and own["MIN"] and 48 * poss / (own["MIN"] / 5),
            "ORTG": ortg, "DRTG": drtg, "NETRTG": None if ortg is None or drtg is None else ortg - drtg}


def player_stats(p: dict, team: dict) -> dict:
    """Usage: the share of the team's plays that ended with this player, while on the court.

    Minutes are whole numbers, so a very short time could give more than all of them."""
    usage = percent(plays(p), (p["MIN"] or 0) / (team["MIN"] / 5) * plays(team)) if team["MIN"] else None
    return {"MIN": p["MIN"], **{c: p[c] for c in BOX}, **percentages(p), "STOCKS": p["STL"] + p["BLK"],
            "PLUS_MINUS": p["PLUS_MINUS"], "USG_PCT": usage and min(usage, 100)}
