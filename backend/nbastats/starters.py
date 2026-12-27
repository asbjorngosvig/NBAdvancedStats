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


def missing(con, season: str, given_up: bool = False) -> dict[str, dict[str, set]]:
    """The finished games by day whose starters we do not have: game -> its teams. Preseason does not count.
    Those that were given up are only included when asked for."""
    if not has_table(con, SCHEDULE.table):
        return {}
    known = {r[0] for r in con.execute(f"SELECT DISTINCT GAME_ID FROM {TABLE} WHERE SEASON = ?"
                                       + " AND PLAYER_ID IS NOT NULL" * given_up, (season,))
             } if has_table(con, TABLE) else set()
    days = defaultdict(dict)
    for g in con.execute(f"""SELECT * FROM {SCHEDULE.table} WHERE SEASON = ? AND STATUS = 'final'
                             AND GAME_TYPE NOT IN ('Preseason', 'All-Star')""", (season,)):
        if g["GAME_ID"] not in known:
            days[g["GAME_DATE"]][g["GAME_ID"]] = {g["HOME_TEAM_ID"], g["AWAY_TEAM_ID"]}
    return dict(days)


def store(con, season: str, games: dict[str, set], rows: list) -> set[str]:
    """Save the games where both teams have one starter at each position, and return them."""
    lineups = defaultdict(list)
    for game, team, player, position in rows:
        lineups[game, team].append([team, player, position])
    slices = []
    for game, teams in games.items():
        if all(sorted(p for *_, p in lineups[game, t]) == sorted(POSITIONS)
               and len({player for _, player, _ in lineups[game, t]}) == 5 for t in teams):
            slices.append((TABLE, COLUMNS, [r for t in sorted(teams) for r in lineups[game, t]], {"GAME_ID": game}))
    if slices:
        db.save_slices(con, slices, season, WHOLE_SEASON)
    return {const["GAME_ID"] for *_, const in slices}


def give_up(con, season: str, games: list[str]) -> None:
    """Save games as empty, so that they are not asked for again."""
    if games:
        db.save_slices(con, [(TABLE, COLUMNS, [[None] * 3], {"GAME_ID": g}) for g in games], season, WHOLE_SEASON)


def fill(con, source, season: str, today: date | None = None, log=print, force: bool = False) -> int:
    """Returns the number of days that failed or were not tried. `force` also asks for the games that were given up."""
    today, days = today or date.today(), missing(con, season, given_up=force)
    if not days:
        return 0
    log(f"Starters: {len(days)} days to download")
    failed = streak = found = 0
    hopeless = []
    for i, (day, games) in enumerate(sorted(days.items(), reverse=True), 1):  # the latest first
        try:
            table = source.starters(date.fromisoformat(day))
            good = store(con, season, games, table.rows if table else [])
            streak, found = 0, found + len(good)
            if date.fromisoformat(day) < today - GIVE_UP:
                hopeless += games.keys() - good
            log(f"[{i}/{len(days)}] {day}: {len(good)} of {len(games)} games")
        except Exception as e:  # one bad day must not stop the others
            failed += 1
            log(f"[{i}/{len(days)}] {day}: FAILED {str(e)[:200]}")
            streak = streak + 1 if isinstance(e, SourceError) else 0
            if streak >= MAX_FAILURES:
                log("Stopping: NBA.com is not responding. The next run continues from here.")
                failed += len(days) - i
                break
    if found:  # if nothing at all could be used, the files are more likely wrong than the games
        give_up(con, season, hopeless)
    return failed


def positions(con, season: str, team: int) -> dict[tuple[str, int], int]:
    """The position from 1 to 5 of every start for a team, by game and player."""
    if not has_table(con, TABLE):
        return {}
    return {(r["GAME_ID"], r["PLAYER_ID"]): POSITIONS.index(r["POSITION"]) + 1
            for r in con.execute(f"SELECT * FROM {TABLE} WHERE SEASON = ? AND TEAM_ID = ?", (season, team))}
