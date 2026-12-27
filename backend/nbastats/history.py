"""Download what careers need from earlier seasons:  python -m nbastats.history

Run it once after the first download. For every season since the longest career began, it asks for the game
logs, calculates that season in memory like the current one, and stores one small row per player. The game logs
are not kept. It skips seasons that are done, so it is safe to stop and start again.

Everyone who played is stored, also those who are not in the league now, so that someone who returns has a career
at once. The update job runs this too when a season is missing, once it has been run by hand: that happens when a
new season starts, or if a player returns who began before all others.
"""
import argparse
import sys
import time

import pandas as pd

from . import calculate, career, db
from .calc.common import BOX
from .source import NbaSource, SourceError

MAX_FAILURES = 3  # seasons in a row without an answer
COLUMNS = ["PLAYER_ID", "GP", "MIN", "POSS", *BOX, "BPM"]
# Games in a regular season. The logs of a season that is over must have all of them.
GAMES = 1230
OTHER_GAMES = {"2003-04": 1189, "2011-12": 990, "2012-13": 1229, "2019-20": 1059, "2020-21": 1080}


class BadData(Exception):
    """NBA.com answered, but something is missing in the answer."""


def newest_season(con) -> str | None:
    if not con.execute("SELECT 1 FROM sqlite_master WHERE name = 'calc_player'").fetchone():
        return None
    return con.execute("SELECT MAX(SEASON) FROM calc_player WHERE SEASON_TYPE = ?",
                       (career.SEASON_TYPE,)).fetchone()[0]


def check_logs(season, team_games, player_games, allow_fewer=False):
    """Refuse a partial answer: a game or a player that is missing would make careers too small."""
    if team_games.empty or player_games.empty:
        raise BadData("empty response")
    games, expected = team_games.GAME_ID.nunique(), OTHER_GAMES.get(season, GAMES)
    if games < expected and not allow_fewer:
        raise BadData(f"only {games} of {expected} games. If that is right, use --allow-fewer")
    # Not turnovers, as teams also have turnovers that belong to no player.
    box, keys = [c for c in BOX if c != "TOV"], ["GAME_ID", "TEAM_ID"]
    teams, players = (f.groupby(keys)[box].sum() for f in (team_games, player_games))
    players = players.reindex(teams.index)  # missing when a team has no players
    if wrong := int((teams != players).any(axis=1).sum()):
        raise BadData(f"the players do not add up to the team {wrong} times")


def season_rows(season, team_games, player_games, positions, allow_fewer=False, log=print) -> pd.DataFrame:
    """One row per player, from everything NBA.com has in the two game logs of a season."""
    team_games, player_games = calculate.finished(team_games), calculate.finished(player_games)
    check_logs(season, team_games, player_games, allow_fewer)
    _, player = calculate.season_stats(team_games, player_games, positions, log)
    rows = player.reset_index()[COLUMNS]
    return rows.assign(POSS=rows.POSS.round(2), BPM=rows.BPM.round(4))


def store(con, season, rows: pd.DataFrame):
    columns, values = calculate.to_rows(rows.set_index("PLAYER_ID"))
    # The status comes last. Without it, a season that was interrupted here is done again.
    n = db.save_slice(con, career.HISTORY, columns, values, season, career.SEASON_TYPE, {})
    db.set_status(con, career.HISTORY, season, career.SEASON_TYPE, row_count=n)


def frame(table) -> pd.DataFrame:
    return pd.DataFrame(table.rows, columns=table.columns)


def fill(con, source, seasons: list[str], allow_fewer=False, log=print) -> int:
    """Returns the number of seasons that failed or were not tried."""
    if not seasons:
        return 0
    log(f"Career history: {len(seasons)} seasons to download")
    try:  # everyone who ever played, in one request
        index = frame(source.fetch("PlayerIndex", {"historical_nullable": 1}, seasons[0], career.SEASON_TYPE))
        positions = index.drop_duplicates("PERSON_ID").set_index("PERSON_ID").POSITION  # some have none
    except Exception as e:
        log(f"Career history: FAILED, no list of players: {str(e)[:200]}")
        return len(seasons)
    failed = streak = 0
    for i, season in enumerate(seasons, 1):
        started = time.time()
        try:
            teams, players = (frame(source.fetch("LeagueGameLog", {"player_or_team_abbreviation": who}, season,
                                                 career.SEASON_TYPE)) for who in "TP")
            rows = season_rows(season, teams, players, positions, allow_fewer, log)
            store(con, season, rows)
            streak = 0
            games = teams[teams.WL.notna()].GAME_ID.nunique()
            log(f"[{i}/{len(seasons)}] {season}: {len(rows)} players from {games} games "
                f"({time.time() - started:.1f}s)")
        except Exception as e:  # one bad season must not stop the others, and what was stored before stays
            failed += 1
            db.set_status(con, career.HISTORY, season, career.SEASON_TYPE, error=f"{type(e).__name__}: {e}"[:500])
            log(f"[{i}/{len(seasons)}] {season}: FAILED {str(e)[:200]}")
            streak = streak + 1 if isinstance(e, SourceError) else 0
            if streak >= MAX_FAILURES:
                log("Stopping: NBA.com is not responding. The next run continues from here.")
                return failed + len(seasons) - i
    return failed


def wanted(con) -> list[str]:
    """The seasons that are missing, the latest first, so that most careers are complete soon."""
    newest = newest_season(con)
    return (career.missing_seasons(con, newest) or [])[::-1] if newest else []


def keep_complete(con, source, log=print) -> int:
    """For the update job. The first, long download only happens when someone asks for it."""
    return fill(con, source, wanted(con), log=log) if career.stored_seasons(con) else 0


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--season", action="append", help="only this season, also if it is done already")
    p.add_argument("--allow-fewer", action="store_true", help="accept a season with fewer games than expected")
    p.add_argument("--db")
    a = p.parse_args(argv)
    try:
        con = db.connect(a.db, create=False)
    except FileNotFoundError as e:
        print(f"ERROR: {e}")
        return 1
    newest = newest_season(con)
    if not newest:
        print("No calculated stats in the database. Run nbastats.update first.")
        return 1
    if late := [s for s in a.season or [] if s >= newest]:
        print(f"Only for seasons before {newest}, not {', '.join(late)}")
        return 1
    seasons = a.season or wanted(con)
    if not seasons:
        print("Career history is complete")
    return 1 if fill(con, NbaSource(), seasons, a.allow_fewer, lambda m: print(m, flush=True)) else 0


if __name__ == "__main__":
    sys.exit(main())
