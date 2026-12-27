"""The chance of winning a game that has not been played, from the scores of the games before it.

Every team has a strength: by how many points it beats an average team, found with least squares so that the opponents
and playing at home count. A few games say little, so all start from half of last season's strength, which counts like a
few games. How far results are from what the strengths say follows a normal curve.

The numbers below were chosen on the 1,215 games of 2025-26, where the favorite won 69%. In the first 466 games of
2026-27, which had no part in that, the favorite won 64%. Injuries are not counted.
"""
import math

import numpy as np

TYPES = ("Regular Season", "NBA Cup Final")  # the games that say how strong a team is
PREDICTED = (*TYPES, "PlayIn", "Playoffs")
START = 6  # how many games the strength at the start of the season counts for
CARRY = 0.5  # how much of last season's strength is left
HOME, HOME_GAMES = 2.3, 300  # points for playing at home, and how many games that counts for
SPREAD = 13  # points, the standard deviation of results around what was expected


def strengths(games: list[tuple], before: dict | None = None) -> tuple[dict[int, float], float]:
    """Points better than an average team by team, and points for playing at home.

    games: home team, away team, how many points the home team won by, and whether nobody was at home.
    before: the strengths at the end of last season."""
    before = before or {}
    teams = sorted({t for g in games for t in g[:2]} | set(before))
    place, home = {t: i for i, t in enumerate(teams)}, len(teams)
    left = np.diag([float(START)] * home + [float(HOME_GAMES)])
    right = np.array([START * CARRY * before.get(t, 0) for t in teams] + [HOME_GAMES * HOME])
    for host, guest, margin, neutral in games:
        row = np.zeros(home + 1)
        row[place[host]], row[place[guest]], row[home] = 1, -1, not neutral
        left += np.outer(row, row)
        right += margin * row
    *found, advantage = np.linalg.solve(left, right).tolist()
    return dict(zip(teams, found, strict=True)), advantage


def chance(margin: float) -> float:
    """Of winning, for a team that is expected to win by this many points. Nothing is certain before a game."""
    return min(max(0.5 * (1 + math.erf(margin / SPREAD / math.sqrt(2))), 0.01), 0.99)


def played(con, season: str, day: str) -> list[tuple]:
    """The results of a season before this day."""
    return [tuple(r) for r in con.execute(
        f"""SELECT HOME_TEAM_ID, AWAY_TEAM_ID, HOME_SCORE - AWAY_SCORE, NEUTRAL FROM schedule
            WHERE SEASON = ? AND GAME_DATE < ? AND STATUS = 'final' AND GAME_TYPE IN ({', '.join('?' * len(TYPES))})
            AND HOME_SCORE IS NOT NULL AND AWAY_SCORE IS NOT NULL ORDER BY GAME_ID""", (season, day, *TYPES))]


def at(con, season: str, day: str) -> tuple[dict[int, float], float]:
    """The strengths before the games of this day."""
    last = con.execute("SELECT MAX(SEASON) FROM schedule WHERE SEASON < ?", (season,)).fetchone()[0]
    return strengths(played(con, season, day), strengths(played(con, last, day))[0] if last else None)


def of_home_team(game: dict, found: tuple[dict[int, float], float]) -> float | None:
    """The home team's chance, or None when nothing is known about one of the teams, or the game does not count."""
    teams, advantage = found
    host, guest = game["HOME_TEAM_ID"], game["AWAY_TEAM_ID"]
    if game["GAME_TYPE"] not in PREDICTED or host not in teams or guest not in teams:
        return None
    return chance(teams[host] - teams[guest] + (0 if game["NEUTRAL"] else advantage))
