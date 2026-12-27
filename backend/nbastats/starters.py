"""Who started every game, and at which position. NBA.com has one file with the lineups of all games of a day.

Part of the update job. It asks only for days with a finished game whose starters are missing, so it is safe to stop
and start again. The first run gets the whole season, one request per day.
"""
from collections import defaultdict
from datetime import date, timedelta

from . import db
from .datasets import SCHEDULE, WHOLE_SEASON
from .periods import has_table
from .source import SourceError

TABLE = "starters"
COLUMNS = ["TEAM_ID", "PLAYER_ID", "POSITION"]
POSITIONS = ["PG", "SG", "SF", "PF", "C"]
MAX_FAILURES = 3  # days in a row without an answer
GIVE_UP = timedelta(days=3)  # after this, a game that is not in the file never will be


def missing(con, season: str) -> dict[str, dict[str, set]]:
    """The finished games by day whose starters we do not have: game -> its teams. Preseason does not count."""
    if not has_table(con, SCHEDULE.table):
        return {}
    known = {r[0] for r in con.execute(f"SELECT DISTINCT GAME_ID FROM {TABLE} WHERE SEASON = ?", (season,))
             } if has_table(con, TABLE) else set()
    days = defaultdict(dict)
    for g in con.execute(f"""SELECT * FROM {SCHEDULE.table} WHERE SEASON = ? AND STATUS = 'final'
                             AND GAME_TYPE NOT IN ('Preseason', 'All-Star')""", (season,)):
        if g["GAME_ID"] not in known:
            days[g["GAME_DATE"]][g["GAME_ID"]] = {g["HOME_TEAM_ID"], g["AWAY_TEAM_ID"]}
    return dict(days)


def store(con, season: str, day: str, games: dict[str, set], rows: list, today: date) -> int:
    """Save the games where both teams have one starter at each position. Older ones without that are saved as empty,
    so that they are not asked for again."""
    lineups = defaultdict(dict)
    for game, team, player, position in rows:
        lineups[game, team][position] = player
    slices, good = [], 0
    for game, teams in games.items():
        full = all(set(lineups[game, t]) == set(POSITIONS) and len(set(lineups[game, t].values())) == 5 for t in teams)
        good += full
        if full or date.fromisoformat(day) < today - GIVE_UP:
            found = [[t, lineups[game, t][p], p] for t in sorted(teams) for p in POSITIONS] if full else [[None] * 3]
            slices.append((TABLE, COLUMNS, found, {"GAME_ID": game}))
    if slices:
        db.save_slices(con, slices, season, WHOLE_SEASON)
    return good


def fill(con, source, season: str, today: date | None = None, log=print) -> int:
    """Returns the number of days that failed or were not tried."""
    today, days = today or date.today(), missing(con, season)
    if not days:
        return 0
    log(f"Starters: {len(days)} days to download")
    failed = streak = 0
    for i, (day, games) in enumerate(sorted(days.items(), reverse=True), 1):  # the latest first
        try:
            table = source.starters(date.fromisoformat(day))
            n = store(con, season, day, games, table.rows if table else [], today)
            streak = 0
            log(f"[{i}/{len(days)}] {day}: {n} of {len(games)} games")
        except Exception as e:  # one bad day must not stop the others
            failed += 1
            log(f"[{i}/{len(days)}] {day}: FAILED {str(e)[:200]}")
            streak = streak + 1 if isinstance(e, SourceError) else 0
            if streak >= MAX_FAILURES:
                log("Stopping: NBA.com is not responding. The next run continues from here.")
                return failed + len(days) - i
    return failed


def positions(con, season: str, team: int) -> dict[tuple[str, int], int]:
    """The position from 1 to 5 of every start for a team, by game and player."""
    if not has_table(con, TABLE):
        return {}
    return {(r["GAME_ID"], r["PLAYER_ID"]): POSITIONS.index(r["POSITION"]) + 1
            for r in con.execute(f"SELECT * FROM {TABLE} WHERE SEASON = ? AND TEAM_ID = ?", (season, team))}
