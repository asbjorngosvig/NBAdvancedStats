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

# Tables that nothing uses anymore. An older database still has them.
RETIRED = {"starters"}


def newest(con) -> tuple[str, int]:
    """The latest season with game logs, and its number of games."""
    if not con.execute("SELECT 1 FROM sqlite_master WHERE name = 'team_games'").fetchone():
        return "", 0
    return tuple(con.execute("""SELECT SEASON, COUNT(DISTINCT GAME_ID) FROM team_games WHERE WL IS NOT NULL
                                GROUP BY SEASON ORDER BY SEASON DESC LIMIT 1""").fetchone() or ("", 0))


def lost(new, live) -> str | None:
    """What visitors would miss with the new database. A computer that has not downloaded the earlier seasons, or an
    old backup, can have just as many games."""
    (season, games), (live_season, live_games) = newest(new), newest(live)
    if (season, games) < (live_season, live_games):
        return f"the copy has {games} games of {season}, but there are already {live_games} of {live_season}"

    def seasons(con):
        return {r[0] for r in con.execute("SELECT DISTINCT season FROM dataset_status WHERE updated_at IS NOT NULL")}

    def tables(con):
        names = [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type = 'table'")]
        return {n for n in names if con.execute(f"SELECT 1 FROM {db.q(n)} LIMIT 1").fetchone()}
    for what, found in (("seasons", seasons), ("tables", tables)):
        if missing := found(live) - found(new) - RETIRED:
            return f"the copy lacks {what}: {', '.join(sorted(missing))}"
    updated, live_updated = (con.execute("SELECT COALESCE(MAX(updated_at), '') FROM dataset_status").fetchone()[0]
                             for con in (new, live))
    if updated < live_updated:
        return f"the copy is from {updated or 'an unknown time'}, but there is already one from {live_updated}"
    return None


def load(copy: Path, con, allow_older=False) -> str | None:
    """Returns what is wrong with the copy. Then nothing was changed."""
    with closing(sqlite3.connect(f"{copy.resolve().as_uri()}?mode=ro", uri=True)) as new:
        try:
            pages, size = (new.execute(f"PRAGMA {p}").fetchone()[0] for p in ("page_count", "page_size"))
            # SQLite itself does not notice when only the last few bytes are missing.
            if copy.stat().st_size != pages * size or new.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                return "the copy is damaged"
            found = newest(new)
            if not found[1]:
                return "the copy has no games"
            if not db.data_version(new):
                return "the copy is not from the download job"
            if not allow_older and (missing := lost(new, con)):
                return missing
        except sqlite3.DatabaseError as e:
            return f"the copy can't be read: {e}"
        new.backup(con)  # in one transaction
        with con:
            db.new_data_version(con)
    print(f"Loaded {found[1]} games of {found[0]}", flush=True)
    return None


def main(argv=None, source=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--allow-older", action="store_true", help="also when it is older or has less than now")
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
