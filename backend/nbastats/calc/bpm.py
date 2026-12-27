"""Box Plus/Minus 2.0 and VORP, season level.

Method and coefficients: https://www.basketball-reference.com/about/bpm2.html and the
example spreadsheet linked there, which adds the scoring baseline (1.00 points per true
shot attempt), the numbers for combined positions, the estimate of a team's average lead
and the target for OBPM.
"""
import numpy as np
import pandas as pd

from .common import BOX, ratio, shot_attempts

# Value at position 1 (point guard) and position 5 (center); linear in between.
BPM_BY_POSITION = {
    "PTS": (0.860, 0.860), "FG3M": (0.389, 0.389), "AST": (0.580, 1.034), "TOV": (-0.964, -0.964),
    "OREB": (0.613, 0.181), "DREB": (0.116, 0.181), "STL": (1.369, 1.008), "BLK": (1.327, 0.703),
    "PF": (-0.367, -0.367)}
OBPM_BY_POSITION = {
    "PTS": (0.605, 0.605), "FG3M": (0.477, 0.477), "AST": (0.476, 0.476), "TOV": (-0.579, -0.882),
    "OREB": (0.606, 0.422), "DREB": (-0.112, 0.103), "STL": (0.177, 0.294), "BLK": (0.725, 0.097),
    "PF": (-0.439, -0.439)}
# Value at offensive role 1 (creator) and role 5 (receiver).
BPM_BY_ROLE = {"FGA": (-0.560, -0.780), "FTA": (-0.246, -0.343)}
OBPM_BY_ROLE = {"FGA": (-0.330, -0.472), "FTA": (-0.145, -0.208)}
# Constant at position 1 (rising to 0 at position 3 and above) and at role 5 (minus that at role 1).
BPM_CONSTANTS = (-0.818, 2.774)
OBPM_CONSTANTS = (-1.698, 0.860)

POSITION_INTERCEPT = 2.130
POSITION_WEIGHTS = {"REB": 8.668, "STL": -2.486, "PF": 0.992, "AST": -3.536, "BLK": 1.667}
ROLE_INTERCEPT, ROLE_AST, ROLE_THRESHOLD_PTS = 6.000, -6.642, -8.544
THRESHOLD_BELOW_TEAM = 0.33
DEFAULT_ROLE = 4.0
PRIOR_MINUTES = 50

BASELINE_PTS_PER_ATTEMPT = 1.00
LEAD_EFFECT = 0.35  # points per 100 possessions lost for every point of lead
REPLACEMENT_LEVEL = -2.0

# NBA.com only lists guard, forward and center. The spreadsheet gives G, F, C and G-F; F-C is
# the midpoint of F and C in the same way as G-F is of G and F.
LISTED_POSITIONS = {"G": 1.5, "G-F": 2.5, "F-G": 2.5, "F": 3.5, "F-C": 4.25, "C-F": 4.25, "C": 5.0}
UNKNOWN_POSITION = 3.0


def listed_position(position: pd.Series) -> pd.Series:
    return position.map(LISTED_POSITIONS).fillna(UNKNOWN_POSITION)


def between(ends, place):
    low, high = ends
    return low + (high - low) * (place - 1) / 4


def balance(estimate: pd.Series, minutes: pd.Series, teams=0) -> pd.Series:
    """Limit to 1-5, shifting everyone on a team equally so that the team's average by minutes is 3.
    teams: the team of each player, if there are several."""
    team = pd.factorize(np.broadcast_to(teams, len(estimate)))[0]
    values, weights = estimate.to_numpy(float), minutes.to_numpy(float)
    total = np.bincount(team, weights)
    shift = np.zeros(len(total))
    for _ in range(100):
        limited = (values + shift[team]).clip(1, 5)
        off = 3 - np.bincount(team, limited * weights) / total
        off[abs(off) < 1e-9] = 0
        if not off.any():
            break
        shift += off
    return pd.Series(limited, index=estimate.index)


def with_prior(estimate, minutes, prior):
    return (estimate * minutes + prior * PRIOR_MINUTES) / (minutes + PRIOR_MINUTES)


def estimate_position(p: pd.DataFrame, t, teams=0) -> pd.Series:
    on_court = p.MIN / (t.MIN / 5)
    estimate = POSITION_INTERCEPT + sum(
        weight * ratio(p[c], on_court * t[c]).fillna(0) for c, weight in POSITION_WEIGHTS.items())
    return balance(with_prior(estimate, p.MIN, listed_position(p.POSITION)), p.MIN, teams)


def estimate_role(p: pd.DataFrame, t, teams=0) -> pd.Series:
    on_court = p.MIN / (t.MIN / 5)
    threshold = t.PTS / shot_attempts(t) - THRESHOLD_BELOW_TEAM
    points = p.PTS - threshold * shot_attempts(p)
    team_points = t.PTS - threshold * shot_attempts(t)
    estimate = (ROLE_INTERCEPT + ROLE_AST * ratio(p.AST, on_court * t.AST).fillna(0)
                + ROLE_THRESHOLD_PTS * ratio(points, on_court * team_points).fillna(0))
    return balance(with_prior(estimate, p.MIN, DEFAULT_ROLE), p.MIN, teams)


def raw_rating(per100, position, role, by_position, by_role, constants):
    """per100: box score per 100 team possessions, with points adjusted for team shooting."""
    at_guard, at_receiver = constants
    return (sum(between(ends, position) * per100[c] for c, ends in by_position.items())
            + sum(between(ends, role) * per100[c] for c, ends in by_role.items())
            + at_guard * (3 - position).clip(lower=0) / 2 + at_receiver * (role - 3) / 2)


def team_targets(t, league_ortg: float) -> tuple:
    """What a team's BPM and OBPM must add up to: its schedule adjusted rating, corrected for
    teams playing worse with a lead. The offense gets half of the correction."""
    average_lead = t.ADJ_NETRTG * t.PACE / 100 / 2
    bonus = LEAD_EFFECT / 2 * average_lead
    return t.ADJ_NETRTG + bonus, t.ADJ_ORTG - league_ortg + bonus / 2


def vorp(bpm, minutes_share, team_games):
    return (bpm - REPLACEMENT_LEVEL) * minutes_share * team_games / 82


def team_bpm(p: pd.DataFrame, t, league_ortg: float, teams=0) -> pd.DataFrame:
    """BPM for the players of a team. p needs MIN > 0 and the listed POSITION.

    For many teams at once, `teams` has the team of every player, and t the totals of that team in the same rows."""
    position, role = estimate_position(p, t, teams), estimate_role(p, t, teams)
    per100 = p[BOX].div(p.MIN * t.PACE / 48, axis=0) * 100
    context = t.PTS / shot_attempts(t) - BASELINE_PTS_PER_ATTEMPT
    per100["PTS"] -= context * shot_attempts(per100)
    on_court = p.MIN / (t.MIN / 5)
    team = np.broadcast_to(teams, len(p))
    out = {"BPM_POSITION": position, "BPM_ROLE": role}
    models = (("BPM", BPM_BY_POSITION, BPM_BY_ROLE, BPM_CONSTANTS),
              ("OBPM", OBPM_BY_POSITION, OBPM_BY_ROLE, OBPM_CONSTANTS))
    for target, (name, *model) in zip(team_targets(t, league_ortg), models, strict=True):
        raw = raw_rating(per100, position, role, *model)
        # Shares of minutes add up to 5, give or take rounded minutes in the game logs.
        out[name] = raw + ((target - (raw * on_court).groupby(team).transform("sum"))
                           / on_court.groupby(team).transform("sum"))
    out["DBPM"] = out["BPM"] - out["OBPM"]
    out["VORP"] = vorp(out["BPM"], on_court, t.GP)
    return pd.DataFrame(out)
