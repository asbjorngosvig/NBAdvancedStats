"""Puts a finished database in place of the one the website uses:  python -m nbastats.load < copy.sqlite

For the server, which NBA.com does not answer. deploy/publish.py sends the copy. The website keeps running, and shows
either all of the old data or all of the new.
"""
import argparse
import os
import shutil
import sqlite3
import sys
import tempfile
from contextlib import closing
from pathlib import Path

from . import db


def newest(con) -> tuple[str, int]:
    """The latest season with game logs, and its number of games."""
    if not con.execute("SELECT 1 FROM sqlite_master WHERE name = 'team_games'").fetchone():
        return "", 0
    return tuple(con.execute("""SELECT SEASON, COUNT(DISTINCT GAME_ID) FROM team_games WHERE WL IS NOT NULL
                                GROUP BY SEASON ORDER BY SEASON DESC LIMIT 1""").fetchone() or ("", 0))


def load(copy: Path, con, allow_older=False) -> str | None:
    """Returns what is wrong with the copy. Then nothing was changed."""
    with closing(sqlite3.connect(f"{copy.resolve().as_uri()}?mode=ro", uri=True)) as new:
        try:
            if new.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                return "the copy is damaged"
            found, have = newest(new), newest(con)
            if not found[1]:
                return "the copy has no games"
            if not db.data_version(new):
                return "the copy is not from the download job"
        except sqlite3.DatabaseError as e:
            return f"the copy can't be read: {e}"
        if found < have and not allow_older:
            return f"the copy has {found[1]} games of {found[0]}, but there are already {have[1]} of {have[0]}"
        new.backup(con)  # in one transaction
        with con:
            db.new_data_version(con)
    print(f"Loaded {found[1]} games of {found[0]}", flush=True)
    return None


def main(argv=None, source=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--allow-older", action="store_true", help="also when it has fewer games than now")
    p.add_argument("--db")
    a = p.parse_args(argv)
    handle, name = tempfile.mkstemp(suffix=".sqlite")
    try:
        with os.fdopen(handle, "wb") as copy:
            shutil.copyfileobj(source or sys.stdin.buffer, copy)
        with closing(db.connect(a.db)) as con:
            wrong = load(Path(name), con, a.allow_older)
    finally:
        os.unlink(name)
    if wrong:
        print(f"ERROR: {wrong}. Nothing was changed.", flush=True)
    return bool(wrong)


if __name__ == "__main__":
    sys.exit(main())
