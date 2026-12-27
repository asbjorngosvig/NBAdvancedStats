"""The points of every quarter and overtime. NBA.com gives them for all games of one day in one request.

Part of the update job. It asks only for days with a finished game whose quarters are missing, or do not add up
to the score in the schedule. So it is safe to stop and start again, and corrected scores are fetched again.
"""
from collections import defaultdict

from . import db
from .datasets import SCHEDULE, WHOLE_SEASON
from .source import SourceError

TABLE = "game_periods"
MAX_FAILURES = 3  # days in a row without an answer


def has_table(con, name: str) -> bool:
    return bool(con.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", (name,)).fetchone())


def of_season(con, season: str) -> dict[tuple, list[int]]:
    """Points by period, by game and team."""
    found = defaultdict(list)
    if has_table(con, TABLE):
        for r in con.execute(f"SELECT * FROM {TABLE} WHERE SEASON = ? ORDER BY PERIOD", (season,)):
            found[r["GAME_ID"], r["TEAM_ID"]].append(r["PTS"])
    return dict(found)


def missing(con, season: str) -> dict[str, dict]:
    """The finished games by day whose periods we do not have: game -> score by team."""
    if not has_table(con, SCHEDULE.table):
        return {}
    known, days = of_season(con, season), defaultdict(dict)
    for g in con.execute(f"SELECT * FROM {SCHEDULE.table} WHERE SEASON = ? AND STATUS = 'final'", (season,)):
        score = {g["HOME_TEAM_ID"]: g["HOME_SCORE"], g["AWAY_TEAM_ID"]: g["AWAY_SCORE"]}
        if any(sum(known.get((g["GAME_ID"], team), [])) != points for team, points in score.items()):
            days[g["GAME_DATE"]][g["GAME_ID"]] = score
    return dict(days)


def store(con, season: str, day: str, games: dict, rows: list) -> int:
    """Save the games that add up to their score, and leave everything else as it is."""
    points = defaultdict(dict)
    for game, team, period, pts in rows:
        points[game, team][period] = pts
    good = [game for game, score in games.items()
            if all(sum(points[game, team].values()) == pts for team, pts in score.items())]
    slices = [(TABLE, ["TEAM_ID", "PERIOD", "PTS"],
               [[team, period, pts] for team in games[game] for period, pts in sorted(points[game, team].items())],
               {"GAME_ID": game}) for game in good]
    if slices:
        db.save_slices(con, slices, season, WHOLE_SEASON)
    return len(good)


def fill(con, source, season: str, log=print) -> int:
    """Returns the number of days that failed or were not tried."""
    days = missing(con, season)
    if not days:
        return 0
    log(f"Points per quarter: {len(days)} days to download")
    failed = streak = 0
    for i, (day, games) in enumerate(sorted(days.items(), reverse=True), 1):  # the latest first
        try:
            table = source.fetch("ScoreboardV3", {"game_date": day}, season, WHOLE_SEASON)
            n = store(con, season, day, games, table.rows)
            streak = 0
            # Not a failure: the schedule and the scoreboard can differ for a while, and the next run asks again.
            log(f"[{i}/{len(days)}] {day}: {n} of {len(games)} games")
        except Exception as e:  # one bad day must not stop the others
            failed += 1
            log(f"[{i}/{len(days)}] {day}: FAILED {str(e)[:200]}")
            streak = streak + 1 if isinstance(e, SourceError) else 0
            if streak >= MAX_FAILURES:
                log("Stopping: NBA.com is not responding. The next run continues from here.")
                return failed + len(days) - i
    return failed
