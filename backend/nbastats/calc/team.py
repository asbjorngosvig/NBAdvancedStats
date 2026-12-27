"""Team season stats.

Sources: https://www.basketball-reference.com/about/glossary.html (possessions, pace,
Pythagorean wins, SRS) and https://www.basketball-reference.com/about/factors.html.
"""
import numpy as np
import pandas as pd

from .common import BOX, add_columns, ratio, shooting

PYTHAGOREAN_EXPONENT = 14


def pair_games(games: pd.DataFrame) -> pd.DataFrame:
    """Put the opponent's box score (OPP_*) next to each team's. Expects two rows per game."""
    opponent = games[["GAME_ID", "TEAM_ID", *BOX]].rename(
        columns={c: f"OPP_{c}" for c in ["TEAM_ID", *BOX]})
    pairs = games.merge(opponent, on="GAME_ID")
    return pairs[pairs.TEAM_ID != pairs.OPP_TEAM_ID]


def possessions(t):
    def one_side(own, opp):
        oreb_pct = ratio(t[own + "OREB"], t[own + "OREB"] + t[opp + "DREB"]).fillna(0)
        return (t[own + "FGA"] + 0.4 * t[own + "FTA"]
                - 1.07 * oreb_pct * (t[own + "FGA"] - t[own + "FGM"]) + t[own + "TOV"])
    return 0.5 * (one_side("", "OPP_") + one_side("OPP_", ""))


def four_factors(t, own="", opp="OPP_") -> dict:
    """eFG% is part of shooting(). Turnover and rebound percentages are on a 0-100 scale."""
    plays = t[own + "FGA"] + 0.44 * t[own + "FTA"] + t[own + "TOV"]
    return {
        own + "TOV_PCT": 100 * ratio(t[own + "TOV"], plays),
        own + "OREB_PCT": 100 * ratio(t[own + "OREB"], t[own + "OREB"] + t[opp + "DREB"]),
        own + "FTM_RATE": ratio(t[own + "FTM"], t[own + "FGA"]),
    }


def schedule(pairs: pd.DataFrame, teams: pd.Index) -> np.ndarray:
    """Row i, column j: the share of team i's games that were against team j."""
    counts = pd.crosstab(pairs.TEAM_ID, pairs.OPP_TEAM_ID).reindex(index=teams, columns=teams, fill_value=0)
    return counts.to_numpy() / counts.to_numpy().sum(axis=1, keepdims=True)


def adjust_for_schedule(margin: np.ndarray, sched: np.ndarray) -> np.ndarray:
    """Solve rating = margin + average rating of the opponents (the Simple Rating System).

    The solution is only fixed up to a constant for each group of teams that played each
    other. lstsq picks the one where every group averages 0, so a bracket works too.
    """
    return np.linalg.lstsq(np.eye(len(margin)) - sched, margin, rcond=None)[0]


def adjusted_ratings(ortg: np.ndarray, drtg: np.ndarray, sched: np.ndarray, league: float):
    """Offensive and defensive rating with the opponents' strength taken out.

    Own approximation: Basketball Reference publishes adjusted ratings but not the exact
    method, so this applies the SRS idea to points per 100 possessions.
    """
    net = adjust_for_schedule(ortg - drtg, sched)
    # offense = ortg - opponents' defense and the reverse, so their sum solves (I + S) x = o + d.
    total = np.linalg.lstsq(np.eye(len(ortg)) + sched, ortg + drtg - 2 * league, rcond=None)[0]
    return league + (total + net) / 2, league + (total - net) / 2


def pythagorean_wins(gp, pts, opp_pts):
    return gp * ratio(1, 1 + ratio(opp_pts, pts) ** PYTHAGOREAN_EXPONENT)


def season_strength(pairs, mov, ortg, drtg, league):
    """SRS, and the adjusted offensive and defensive rating, when the games are everything there is."""
    sched = schedule(pairs, mov.index)
    return adjust_for_schedule(mov.to_numpy(float), sched), *adjusted_ratings(
        ortg.to_numpy(float), drtg.to_numpy(float), sched, league)


def known_strength(season: pd.DataFrame, league: float):
    """For a part of the season: the same formula as season_strength(), but how good the opponents are comes from
    calc_team() of the whole season, because a few games say little about that."""
    def strength(pairs, mov, ortg, drtg, _):
        faced = season.loc[pairs.OPP_TEAM_ID, ["SRS", "ADJ_ORTG", "ADJ_DRTG"]].groupby(pairs.TEAM_ID.to_numpy()).mean()
        return mov + faced.SRS, ortg - (faced.ADJ_DRTG - league), drtg - (faced.ADJ_ORTG - league)
    return strength


def calc_team(games: pd.DataFrame) -> pd.DataFrame:
    """One row per team, indexed by TEAM_ID, from the team rows of finished games."""
    return team_stats(pair_games(games), season_strength)


def team_stats(pairs: pd.DataFrame, strength) -> pd.DataFrame:
    """One row per TEAM_ID in the pairs of pair_games()."""
    pairs = pairs.sort_values(["GAME_DATE", "GAME_ID"])
    opp_box = [f"OPP_{c}" for c in BOX]
    grouped = pairs.groupby("TEAM_ID")
    t = grouped[["TEAM_ABBREVIATION", "TEAM_NAME"]].last()
    t["GP"] = grouped.size()
    t["W"] = grouped.WL.agg(lambda s: int((s == "W").sum()))
    t["L"] = t.GP - t.W
    t["W_PCT"] = t.W / t.GP
    t = t.join(grouped[["MIN", *BOX, *opp_box]].sum())

    poss = possessions(t)
    ortg, drtg = 100 * ratio(t.PTS, poss), 100 * ratio(t.OPP_PTS, poss)
    mov = (t.PTS - t.OPP_PTS) / t.GP
    srs, adj_ortg, adj_drtg = strength(pairs, mov, ortg, drtg, 100 * ratio(t.PTS.sum(), poss.sum()))
    wins = pythagorean_wins(t.GP, t.PTS, t.OPP_PTS)
    return add_columns(t, {
        **{f"{c}_PG": t[c] / t.GP for c in [*BOX, *opp_box]},
        **shooting(t), **shooting(t, "OPP_"),
        **four_factors(t), **four_factors(t, "OPP_", ""),
        "DREB_PCT": 100 * ratio(t.DREB, t.DREB + t.OPP_OREB),
        "POSS": poss, "PACE": 48 * ratio(poss, t.MIN / 5),
        "ORTG": ortg, "DRTG": drtg, "NETRTG": ortg - drtg,
        "MOV": mov, "SOS": srs - mov, "SRS": srs,
        "ADJ_ORTG": adj_ortg, "ADJ_DRTG": adj_drtg, "ADJ_NETRTG": adj_ortg - adj_drtg,
        "EXPECTED_W": wins, "EXPECTED_L": t.GP - wins,
    })
