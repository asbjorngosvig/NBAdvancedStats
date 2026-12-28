import io
import sqlite3
from contextlib import closing

import pytest

from nbastats import db, load


def make(path, games, season="2026-27", wal=True):
    with closing(db.connect(path)) as con:
        rows = [[f"g{i}", t, "W"] for i in range(games) for t in (1, 2)]
        db.save_slice(con, "team_games", ["GAME_ID", "TEAM_ID", "WL"], rows, season, "Regular Season", {})
        if not wal:
            con.execute("PRAGMA journal_mode=DELETE")
    return path


def games(path):
    with closing(sqlite3.connect(path)) as con:
        return con.execute("SELECT COUNT(DISTINCT GAME_ID) FROM team_games").fetchone()[0]


def send(copy, live, *options):
    return load.main([*options, "--db", str(live)], io.BytesIO(copy if isinstance(copy, bytes) else copy.read_bytes()))


def test_replaces_everything_while_the_website_reads(tmp_path, monkeypatch):
    live, copy = make(tmp_path / "live", 3), make(tmp_path / "copy", 5, wal=False)
    monkeypatch.setenv("NBA_DB", str(live))
    with closing(db.connect_readonly()) as reader:
        before = db.data_version(reader)
        reader.execute("BEGIN")
        assert reader.execute("SELECT COUNT(*) FROM team_games").fetchone()[0] == 6
        assert send(copy, live) == 0
        assert reader.execute("SELECT COUNT(*) FROM team_games").fetchone()[0] == 6  # until its request is over
        reader.rollback()
        assert reader.execute("SELECT COUNT(*) FROM team_games").fetchone()[0] == 10
        assert db.data_version(reader) != before
        assert reader.execute("PRAGMA journal_mode").fetchone()[0] == "wal"


def test_the_same_copy_twice_is_still_a_new_version(tmp_path):
    live, copy = tmp_path / "live", make(tmp_path / "copy", 2, wal=False)
    versions = set()
    for _ in range(2):
        assert send(copy, live) == 0  # the first time there is no database yet
        with closing(sqlite3.connect(live)) as con:
            versions.add(db.data_version(con))
    assert len(versions) == 2


@pytest.mark.parametrize("bad", ["empty", "cut off", "last byte missing", "not a database", "no games", "not ours"])
def test_a_bad_copy_changes_nothing(tmp_path, bad, capsys):
    live = make(tmp_path / "live", 3)
    if bad == "no games":
        with closing(db.connect(tmp_path / "copy")) as con:
            con.execute("PRAGMA journal_mode=DELETE")
    else:
        make(tmp_path / "copy", 400, wal=False)
    if bad == "not ours":
        with closing(sqlite3.connect(tmp_path / "copy")) as con:
            con.execute("DROP TABLE data_version")
    whole = (tmp_path / "copy").read_bytes()
    sent = {"empty": b"", "cut off": whole[:len(whole) // 2], "last byte missing": whole[:-1],
            "not a database": b"Permission denied" * 100}
    assert send(sent.get(bad, whole), live) == 1
    assert "Nothing was changed" in capsys.readouterr().out
    assert games(live) == 3


def test_an_older_copy_only_when_asked(tmp_path):
    live = make(tmp_path / "live", 3)
    fewer, earlier = make(tmp_path / "fewer", 2, wal=False), make(tmp_path / "earlier", 9, "2025-26", wal=False)
    assert send(fewer, live) == send(earlier, live) == 1
    assert games(live) == 3
    assert send(fewer, live, "--allow-older") == 0
    assert games(live) == 2


def test_a_table_that_nothing_uses_anymore_may_be_gone(tmp_path):
    live, new = make(tmp_path / "live", 3), make(tmp_path / "new", 4, wal=False)
    with closing(sqlite3.connect(live)) as con, con:
        con.execute("CREATE TABLE starters AS SELECT 1 AS PLAYER_ID")
    assert send(new, live) == 0
    assert games(live) == 4


@pytest.mark.parametrize("change, said", [
    ("DELETE FROM dataset_status WHERE season = '2025-26'", "lacks seasons: 2025-26"),
    ("DROP TABLE player_history", "lacks tables: player_history"),
    ("DELETE FROM player_history", "lacks tables: player_history"),
    ("UPDATE dataset_status SET updated_at = '2026-12-01T00:00:00+00:00'", "is from 2026-12-01"),
    ("UPDATE dataset_status SET error = 'x'", None),  # a failed download keeps its old data
])
def test_as_many_games_but_less_of_the_rest(tmp_path, capsys, change, said):
    live = make(tmp_path / "live", 3)
    with closing(db.connect(live)) as con:
        con.execute("CREATE TABLE player_history AS SELECT 1 AS PLAYER_ID")
        for season in ("2025-26", "2026-27"):
            db.set_status(con, "team_games", season, "Regular Season", 3, 6)
        con.execute("PRAGMA journal_mode=DELETE")
        con.execute("VACUUM INTO ?", (str(tmp_path / "copy"),))
    with closing(sqlite3.connect(tmp_path / "copy")) as con:
        con.execute(change)
        con.commit()
    assert send(tmp_path / "copy", live) == int(said is not None)
    if said:
        assert said in capsys.readouterr().out
        assert send(tmp_path / "copy", live, "--allow-older") == 0
