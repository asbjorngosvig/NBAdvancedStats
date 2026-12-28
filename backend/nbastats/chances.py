"""The chance of winning a game that has not been played, from the scores of the games before it.

Every team has a strength: by how many points it beats an average team, found with least squares so that the opponents
and playing at home count. A few games say little, so all start from most of last season's strength, which counts like
a few games. Making more or fewer threes than usual is partly chance, so a part of that is taken out of each result. A
team that also played the day before is a little weaker. How far results are from what is expected follows a normal
curve.

The numbers below were chosen on the 4,155 games of 2023-24 to December 2026, so the gain may be smaller in new games.
Together the changes made the chances more accurate in all four seasons. Alone, threes made no difference in 2023-24.
The favorite won as often as before, 67%. Counting blowouts for less helped in some seasons only. Injuries are not
counted.
"""
import math
from datetime import date, timedelta

import numpy as np

from . import periods

TYPES = ("Regular Season", "NBA Cup Final")  # the games that say how strong a team is
PREDICTED = (*TYPES, "PlayIn", "Playoffs")
START = 6  # how many games the strength at the start of the season counts for
CARRY = 0.7  # how much of last season's strength is left
HOME, HOME_GAMES = 2.3, 300  # points for playing at home, and how many games that counts for
THREES, AVERAGE = 0.25, 0.36  # how much of the threes made above or below the average is taken out
TIRED = 2  # points lost by playing the day after another game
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
    """The results of a season before this day, corrected for threes where the box score is known."""
    games = [tuple(r) for r in con.execute(
        f"""SELECT GAME_ID, HOME_TEAM_ID, AWAY_TEAM_ID, HOME_SCORE - AWAY_SCORE, NEUTRAL FROM schedule
            WHERE SEASON = ? AND GAME_DATE < ? AND STATUS = 'final' AND GAME_TYPE IN ({', '.join('?' * len(TYPES))})
            AND HOME_SCORE IS NOT NULL AND AWAY_SCORE IS NOT NULL ORDER BY GAME_ID""", (season, day, *TYPES))]
    extra = {}  # points from threes above the average
    if periods.has_table(con, "team_games"):
        extra = {(game, team): 3 * (made - AVERAGE * tried) for game, team, made, tried in con.execute(
            """SELECT GAME_ID, TEAM_ID, FG3M, FG3A FROM team_games
               WHERE SEASON = ? AND FG3M IS NOT NULL AND FG3A IS NOT NULL""", (season,))}
    result = []
    for game, host, guest, margin, neutral in games:
        if (game, host) in extra and (game, guest) in extra:
            margin -= THREES * (extra[game, host] - extra[game, guest])
        result.append((host, guest, margin, neutral))
    return result


def tired(con, season: str, day: str) -> set[int]:
    """The teams that also play the day before."""
    before = (date.fromisoformat(day) - timedelta(days=1)).isoformat()
    return {team for row in con.execute(
        f"""SELECT HOME_TEAM_ID, AWAY_TEAM_ID FROM schedule WHERE SEASON = ? AND GAME_DATE = ?
            AND STATUS IN ('scheduled', 'live', 'final') AND GAME_TYPE IN ({', '.join('?' * len(PREDICTED))})""",
        (season, before, *PREDICTED)) for team in row}


def at(con, season: str, day: str) -> tuple[dict[int, float], float, set[int]]:
    """The strengths before the games of this day, points for playing at home, and the teams that are tired."""
    last = con.execute("SELECT MAX(SEASON) FROM schedule WHERE SEASON < ?", (season,)).fetchone()[0]
    return (*strengths(played(con, season, day), strengths(played(con, last, day))[0] if last else None),
            tired(con, season, day))


def of_home_team(game: dict, found: tuple[dict[int, float], float, set[int]]) -> float | None:
    """The home team's chance, or None when nothing is known about one of the teams, or the game does not count."""
    teams, advantage, weary = found
    host, guest = game["HOME_TEAM_ID"], game["AWAY_TEAM_ID"]
    if game["GAME_TYPE"] not in PREDICTED or host not in teams or guest not in teams:
        return None
    rest = TIRED * ((guest in weary) - (host in weary))
    return chance(teams[host] - teams[guest] + (0 if game["NEUTRAL"] else advantage) + rest)
