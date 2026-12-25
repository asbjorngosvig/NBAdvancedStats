import os
import sqlite3
from datetime import UTC, datetime
from pathlib import Path

DEFAULT_PATH = Path(__file__).resolve().parents[2] / "data" / "nba.sqlite"


def connect(path: str | Path | None = None, create: bool = True) -> sqlite3.Connection:
    path = Path(path or os.environ.get("NBA_DB", DEFAULT_PATH))
    if not create and not path.is_file():
        raise FileNotFoundError(f"{path} does not exist")
    path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(path, timeout=30)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("""CREATE TABLE IF NOT EXISTS dataset_status (
        dataset TEXT, season TEXT, season_type TEXT, games INTEGER, row_count INTEGER,
        updated_at TEXT, error TEXT, PRIMARY KEY (dataset, season, season_type))""")
    con.execute("CREATE TABLE IF NOT EXISTS data_version (id TEXT NOT NULL)")
    if not con.execute("SELECT 1 FROM data_version").fetchone():
        con.execute("INSERT INTO data_version VALUES (hex(randomblob(16)))")
    con.commit()
    return con


def connect_readonly() -> sqlite3.Connection:
    """For the API: cannot change anything.

    The API must not open the database's files in any other way. On Linux, closing them again would
    drop SQLite's own locks, and requests could crash or read half of a save.
    """
    path = Path(os.environ.get("NBA_DB", DEFAULT_PATH)).resolve()
    # A request can move between threads, but only one uses the connection at a time.
    con = sqlite3.connect(f"{path.as_uri()}?mode=ro", uri=True, timeout=5, check_same_thread=False)
    con.row_factory = sqlite3.Row
    return con


def data_version(con) -> str | None:
    """Different after every save. Missing in a database that no job has opened since this was added."""
    if not con.execute("SELECT 1 FROM sqlite_master WHERE name = 'data_version'").fetchone():
        return None
    found = con.execute("SELECT id FROM data_version").fetchone()
    return found and found[0]


def new_data_version(con):
    """Every save must do this in its own transaction, because the API keeps data in memory until then."""
    con.execute("UPDATE data_version SET id = hex(randomblob(16))")


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def save_slice(con, table: str, columns: list[str], rows: list, season: str, season_type: str,
               const: dict) -> int:
    """Atomically replace one season/season_type/const slice of a table."""
    return save_slices(con, [(table, columns, rows, const)], season, season_type)


def save_slices(con, slices: list[tuple], season: str, season_type: str) -> int:
    """Atomically replace several (table, columns, rows, const) slices: all of them or none."""
    with con:
        con.execute("BEGIN")
        new_data_version(con)
        return sum(_replace_slice(con, *s, season, season_type) for s in slices)


def _replace_slice(con, table, columns, rows, const, season, season_type) -> int:
    # Ranks are dropped: they are cheap to compute and would double the table width.
    fixed = {"SEASON": season, "SEASON_TYPE": season_type, **const}
    keep = [i for i, c in enumerate(columns) if not c.endswith("_RANK") and c not in fixed]
    names = list(fixed) + [columns[i] for i in keep]
    values = [list(fixed.values()) + [r[i] for i in keep] for r in rows]
    have = [r["name"] for r in con.execute(f"PRAGMA table_info({q(table)})")]
    if not have:
        con.execute(f"CREATE TABLE {q(table)} ({', '.join(q(n) for n in names)})")
        con.execute(f"CREATE INDEX {q('ix_' + table)} ON {q(table)} ({', '.join(q(n) for n in fixed)})")
    for n in names:
        if have and n not in have:
            con.execute(f"ALTER TABLE {q(table)} ADD COLUMN {q(n)}")
    where = " AND ".join(f"{q(n)} = ?" for n in fixed)
    con.execute(f"DELETE FROM {q(table)} WHERE {where}", list(fixed.values()))
    con.executemany(
        f"INSERT INTO {q(table)} ({', '.join(q(n) for n in names)}) VALUES ({', '.join('?' * len(names))})",
        values)
    return len(values)


def mark_stale(con, datasets, season, season_type):
    """Forget what these datasets were built from, so any later run refreshes them."""
    with con:
        new_data_version(con)
        con.executemany("UPDATE dataset_status SET games = NULL WHERE dataset=? AND season=? AND season_type=?",
                        [(d, season, season_type) for d in datasets])


def set_status(con, dataset, season, season_type, games=None, row_count=None, error=None):
    with con:
        new_data_version(con)
        if error:  # keep the last good row_count; a dataset with an error counts as stale
            con.execute("""INSERT INTO dataset_status (dataset, season, season_type, error) VALUES (?,?,?,?)
                ON CONFLICT DO UPDATE SET error = excluded.error""", (dataset, season, season_type, error))
        else:
            con.execute("INSERT OR REPLACE INTO dataset_status VALUES (?,?,?,?,?,?,NULL)",
                        (dataset, season, season_type, games, row_count, now()))
