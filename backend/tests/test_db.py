import sqlite3

import pytest

from nbastats import db

S, ST = "2026-27", "Regular Season"


@pytest.fixture
def con(tmp_path):
    c = db.connect(tmp_path / "sub" / "t.sqlite")
    yield c
    c.close()


def test_saving_a_slice_leaves_the_others_alone(con):
    db.save_slice(con, "x", ["ID"], [[1], [2]], S, ST, {"SIDE": "a"})
    db.save_slice(con, "x", ["ID"], [[3]], S, ST, {"SIDE": "b"})
    db.save_slice(con, "x", ["ID"], [[4]], "2025-26", ST, {"SIDE": "a"})
    db.save_slice(con, "x", ["ID"], [[5]], S, ST, {"SIDE": "a"})
    assert sorted(r["ID"] for r in con.execute("SELECT ID FROM x")) == [3, 4, 5]


def test_failed_save_changes_nothing(con):
    db.save_slice(con, "x", ["ID"], [[1]], S, ST, {})
    with pytest.raises(sqlite3.Error):
        db.save_slice(con, "x", ["ID", "NEW"], [[2, 3], [4, object()]], S, ST, {})
    assert [tuple(r) for r in con.execute("SELECT * FROM x")] == [(S, ST, 1)]


def test_error_keeps_row_count_and_success_clears_error(con):
    db.set_status(con, "d", S, ST, 5, 100)
    db.set_status(con, "d", S, ST, error="timeout")
    r = con.execute("SELECT * FROM dataset_status").fetchone()
    assert (r["row_count"], r["error"]) == (100, "timeout")
    db.set_status(con, "d", S, ST, 6, 110)
    r = con.execute("SELECT * FROM dataset_status").fetchone()
    assert (r["games"], r["row_count"], r["error"]) == (6, 110, None)


@pytest.mark.parametrize("write", [
    lambda con: db.save_slice(con, "x", ["ID"], [[1]], S, ST, {}),
    lambda con: db.save_slices(con, [("x", ["ID"], [[1]], {}), ("y", ["ID"], [[1]], {})], S, ST),
    lambda con: db.set_status(con, "d", S, ST, 1, 1),
    lambda con: db.set_status(con, "d", S, ST, error="timeout"),
    lambda con: db.mark_stale(con, ["d"], S, ST)])
def test_every_save_changes_the_data_version(con, write):
    versions = [db.data_version(con)]
    for _ in range(2):
        write(con)
        versions.append(db.data_version(con))
    assert len(set(versions)) == 3 and all(versions)


def test_data_version_stays_the_same_without_a_save(con, tmp_path):
    before = db.data_version(con)
    with pytest.raises(sqlite3.Error):
        db.save_slice(con, "x", ["ID"], [[object()]], S, ST, {})
    again = db.connect(tmp_path / "sub" / "t.sqlite")
    assert db.data_version(con) == db.data_version(again) == before
    again.close()


def test_data_version_without_a_row(con):
    con.execute("DELETE FROM data_version")
    assert db.data_version(con) is None


def test_missing_file_is_only_created_when_allowed(monkeypatch, tmp_path):
    monkeypatch.setenv("NBA_DB", str(tmp_path / "typo.sqlite"))
    with pytest.raises(FileNotFoundError, match="typo.sqlite does not exist"):
        db.connect(create=False)
    assert not (tmp_path / "typo.sqlite").exists()


def test_path_from_environment(monkeypatch, tmp_path):
    monkeypatch.setenv("NBA_DB", str(tmp_path / "env.sqlite"))
    db.connect().close()
    assert (tmp_path / "env.sqlite").exists()
