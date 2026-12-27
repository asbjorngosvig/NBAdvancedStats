"""Calculate season stats from the downloaded game logs:  python -m nbastats.calculate

Fills calc_team and calc_player, and the same for the last ten games. No downloads: it only reads and writes
the database.
The download job runs this by itself after new game logs.
"""
import argparse
import sys

import numpy as np
import pandas as pd

from . import db
from .calc.common import BOX
from .calc.player import calc_player
from .calc.recent import recent_players, recent_teams
from .calc.team import calc_team

STATUS = "calculated_stats"  # the row in dataset_status
INPUTS = ("team_games", "player_games", "players")
# The tables, with the ones that have the same stats for the last ten games.
LAST_10 = {"calc_team": "calc_team_last_10", "calc_player": "calc_player_last_10"}


def read(con, table, columns, season, season_type=None) -> pd.DataFrame:
    where, args = "SEASON = ?", [season]
    if season_type:
        where, args = where + " AND SEASON_TYPE = ?", [season, season_type]
    rows = con.execute(f"SELECT {', '.join(columns)} FROM {table} WHERE {where}", args).fetchall()
    return pd.DataFrame([tuple(r) for r in rows], columns=columns)


def finished(games: pd.DataFrame) -> pd.DataFrame:
    games = games[games.WL.isin(["W", "L"])].copy()
    numbers = ["MIN", *BOX]
    games[numbers] = games[numbers].apply(pd.to_numeric).fillna(0)
    return games


def read_positions(con, season, season_type) -> pd.Series:
    rows = read(con, "players", ["PERSON_ID", "POSITION", "SEASON_TYPE"], season)
    # The list for this part of the season wins, another part fills the gaps.
    rows = rows[rows.POSITION.notna()].sort_values(
        "SEASON_TYPE", key=lambda s: s != season_type, kind="stable").drop_duplicates("PERSON_ID")
    return rows.set_index("PERSON_ID").POSITION


def to_rows(frame: pd.DataFrame) -> tuple[list[str], list]:
    frame = frame.reset_index().replace([np.inf, -np.inf], np.nan).astype(object)
    return list(frame.columns), frame.where(frame.notna(), None).to_numpy().tolist()


def shared_games(team_games, player_games, log=print) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """The usable part of the finished() game logs: all games with two teams, and the games that both logs have,
    for teams and for players."""
    complete = team_games.groupby("GAME_ID").TEAM_ID.transform("nunique") == 2
    if not complete.all():
        log(f"Skipped {team_games.GAME_ID[~complete].nunique()} games with only one team in team_games")
        team_games = team_games[complete]
        if team_games.empty:
            raise ValueError("no game has both teams")

    # Players are measured against their team, so both must cover the same games. They can differ
    # when one of the two downloads failed.
    sides = player_games.groupby("GAME_ID").TEAM_ID.nunique()
    shared = set(sides.index[sides == 2]) & set(team_games.GAME_ID)
    if not shared:
        raise ValueError("no finished games in player_games")
    if missing := team_games.GAME_ID.nunique() - len(shared):
        log(f"Player stats leave out {missing} games that are not in player_games")
    return (team_games, *(f[f.GAME_ID.isin(shared)] for f in (team_games, player_games)))


def season_stats(team_games, player_games, positions, log=print) -> tuple[pd.DataFrame, pd.DataFrame]:
    """calc_team and calc_player from the finished() game logs of one part of a season."""
    team_games, shared, player_games = shared_games(team_games, player_games, log)
    team = calc_team(team_games)
    context = team if len(shared) == len(team_games) else calc_team(shared)
    return team, calc_player(player_games, context, positions)


def last_10_stats(team_games, player_games, positions) -> tuple[pd.DataFrame, pd.DataFrame]:
    """The same for the last ten games of every team, and the last ten that every player played."""
    team_games, shared, player_games = shared_games(team_games, player_games, lambda message: None)
    return (recent_teams(team_games, calc_team(team_games)),
            recent_players(player_games, shared, calc_team(shared), positions))


def calculate(con, season, season_type, log=print) -> int:
    """Replace the calculated stats of one part of a season. Returns the number of games used."""
    team_games = finished(read(
        con, "team_games", ["GAME_ID", "GAME_DATE", "TEAM_ID", "TEAM_ABBREVIATION", "TEAM_NAME",
                            "WL", "MIN", *BOX], season, season_type))
    if team_games.empty:
        log(f"{season} {season_type}: no finished games")
        return 0
    player_games = finished(read(
        con, "player_games", ["GAME_ID", "GAME_DATE", "PLAYER_ID", "PLAYER_NAME", "TEAM_ID",
                              "TEAM_ABBREVIATION", "WL", "MIN", *BOX], season, season_type))
    positions = read_positions(con, season, season_type)
    team, player = season_stats(team_games, player_games, positions, log)
    recent = last_10_stats(team_games, player_games, positions)
    games = int(team.GP.sum()) // 2

    tables = zip([*LAST_10, *LAST_10.values()], [team, player, *recent], strict=True)
    db.save_slices(con, [(table, *to_rows(stats), {}) for table, stats in tables], season, season_type)
    log(f"{season} {season_type}: calculated {len(team)} teams and {len(player)} players "
        f"from {games} games")
    return games


def run(con, season, season_type, log=print) -> bool:
    """calculate(), but a failure is logged and recorded instead of raised."""
    try:
        games = calculate(con, season, season_type, log)
        if games:
            db.set_status(con, STATUS, season, season_type, games)
        return True
    except Exception as e:  # the previous stats and all downloaded data stay as they are
        log(f"{season} {season_type}: calculation FAILED: {type(e).__name__}: {e}")
        db.set_status(con, STATUS, season, season_type, error=f"{type(e).__name__}: {e}"[:500])
        return False


def has_last_10(con, season, season_type) -> bool:
    table = LAST_10["calc_team"]
    return bool(con.execute("SELECT 1 FROM sqlite_master WHERE name = ?", (table,)).fetchone() and con.execute(
        f"SELECT 1 FROM {table} WHERE SEASON = ? AND SEASON_TYPE = ? LIMIT 1", (season, season_type)).fetchone())


def outdated(con, season, season_type) -> bool:
    """True if game logs or players were downloaded after the last successful calculation, or if that was made before
    there were stats for the last ten games."""
    status = {r["dataset"]: r for r in con.execute(
        "SELECT * FROM dataset_status WHERE season=? AND season_type=?", (season, season_type))}
    last = status.get(STATUS)
    downloaded = {d: status[d]["updated_at"] for d in INPUTS if d in status and status[d]["updated_at"]}
    if not {"team_games", "player_games"} <= downloaded.keys():
        return False  # nothing to calculate from yet
    if not has_last_10(con, season, season_type):
        return True
    # Times are in whole seconds, so equal can mean later.
    return not last or bool(last["error"]) or last["updated_at"] <= max(downloaded.values())


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--season", help="default: the latest season in the database")
    p.add_argument("--season-type", action="append", help="default: every part of the season in the database")
    p.add_argument("--db")
    a = p.parse_args(argv)
    try:
        con = db.connect(a.db, create=False)
    except FileNotFoundError as e:
        print(f"ERROR: {e}")
        return 1
    if not con.execute("SELECT 1 FROM sqlite_master WHERE name = 'team_games'").fetchone():
        print("No game logs in the database. Run nbastats.update first.")
        return 1
    season = a.season or con.execute("SELECT MAX(SEASON) FROM team_games").fetchone()[0]
    types = a.season_type or [r[0] for r in con.execute(
        "SELECT DISTINCT SEASON_TYPE FROM team_games WHERE SEASON = ?", (season,))]
    results = [run(con, season, st, lambda m: print(m, flush=True)) for st in types]
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
