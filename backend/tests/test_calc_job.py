import math

import pandas as pd
import pytest
from calc_league import make_league, round_robin

from nbastats import calculate, db, update

S, ST = "2026-27", "Regular Season"


def save(con, table, frame, season_type=ST):
    db.save_slice(con, table, list(frame.columns), frame.astype(object).values.tolist(), S, season_type, {})
    db.set_status(con, table, S, season_type, 1, len(frame))


def fill(con, season_type=ST, **kw):
    games, players, positions = make_league(kw.pop("pairs", round_robin()), **kw)
    save(con, "team_games", games, season_type)
    save(con, "player_games", players, season_type)
    save(con, "players", pd.DataFrame({"PERSON_ID": positions.index, "POSITION": positions.values}), season_type)


@pytest.fixture
def path(tmp_path):
    return str(tmp_path / "t.sqlite")


@pytest.fixture
def con(path):
    c = db.connect(path)
    yield c
    c.close()


def dump(con, table):
    return [tuple(r) for r in con.execute(f"SELECT * FROM {table}")]


def test_rerun_gives_the_same_tables(con):
    fill(con)
    assert calculate.run(con, S, ST, lambda m: None)
    first = dump(con, "calc_team"), dump(con, "calc_player")
    assert calculate.run(con, S, ST, lambda m: None)
    assert (dump(con, "calc_team"), dump(con, "calc_player")) == first
    assert [len(t) for t in first] == [4, 32]
    assert all(isinstance(v, (str, int, float, type(None))) for t in first for row in t for v in row)
    assert not any(isinstance(v, float) and not math.isfinite(v) for t in first for row in t for v in row)


def test_other_parts_of_the_season_are_kept(con):
    fill(con)
    fill(con, "Playoffs", pairs=[(1, 2)] * 4)
    for st in (ST, "Playoffs"):
        assert calculate.run(con, S, st, lambda m: None)
    counts = con.execute("SELECT SEASON_TYPE, COUNT(*), AVG(SRS) FROM calc_team GROUP BY 1 ORDER BY 1").fetchall()
    assert [tuple(r)[:2] for r in counts] == [("Playoffs", 2), (ST, 4)]
    assert all(abs(r[2]) < 1e-9 for r in counts)


def test_unfinished_games_do_not_count(con):
    fill(con)
    with con:
        con.execute("UPDATE team_games SET WL = NULL WHERE GAME_ID = 'g000'")
        con.execute("UPDATE player_games SET WL = NULL WHERE GAME_ID = 'g000'")
    assert calculate.calculate(con, S, ST, lambda m: None) == 29


def test_games_missing_from_player_games_are_left_out_of_player_stats(con):
    fill(con)
    with con:
        con.execute("DELETE FROM player_games WHERE GAME_ID = 'g000'")
    log = []
    assert calculate.calculate(con, S, ST, log.append) == 30
    assert "leave out 1 games" in log[0]
    # Usage still averages 20%, because the teams are compared over the same games.
    usage = con.execute("SELECT SUM(USG_PCT * MIN) / SUM(MIN) FROM calc_player").fetchone()[0]
    assert usage == pytest.approx(20, abs=1e-6)


def test_game_with_one_team_is_skipped(con):
    fill(con)
    with con:
        con.execute("DELETE FROM team_games WHERE GAME_ID = 'g000' AND TEAM_ID = 1")
    log = []
    assert calculate.calculate(con, S, ST, log.append) == 29
    assert "Skipped 1 games" in log[0]
    with con:
        con.execute("DELETE FROM team_games WHERE TEAM_ID != 1")
    assert not calculate.run(con, S, ST, lambda m: None)


def test_failure_keeps_both_old_tables_and_is_recorded(con, monkeypatch):
    fill(con)
    calculate.run(con, S, ST, lambda m: None)
    before = dump(con, "calc_team")
    with con:
        con.execute("DELETE FROM team_games WHERE GAME_ID > 'g003'")
    rows = calculate.to_rows
    # Break the second table only, while the first one is already being replaced.
    monkeypatch.setattr(calculate, "to_rows", lambda f: (rows(f)[0], [[1]]) if f.index.name == "PLAYER_ID" else rows(f))
    assert not calculate.run(con, S, ST, lambda m: None)
    assert dump(con, "calc_team") == before
    assert con.execute("SELECT error FROM dataset_status WHERE dataset = 'calculated_stats'").fetchone()[0]
    assert calculate.outdated(con, S, ST)


def test_outdated_only_after_new_downloads(con):
    assert not calculate.outdated(con, S, ST)  # nothing downloaded
    db.set_status(con, "players", S, ST, 1, 1)
    assert not calculate.outdated(con, S, ST)  # no game logs yet
    # A missing player list does not hold up the playoffs: positions also come from the regular season.
    for games in ("team_games", "player_games"):
        db.set_status(con, games, S, "Playoffs", 1, 1)
    assert calculate.outdated(con, S, "Playoffs")
    fill(con)
    assert calculate.outdated(con, S, ST)
    calculate.run(con, S, ST, lambda m: None)
    with con:
        con.execute("UPDATE dataset_status SET updated_at = '2026-01-01' WHERE dataset != 'calculated_stats'")
    assert not calculate.outdated(con, S, ST)
    db.set_status(con, "player_games", S, ST, 1, 1)
    assert calculate.outdated(con, S, ST)


def test_command_line(path, con, capsys):
    assert calculate.main(["--db", path + "typo"]) == 1
    assert "does not exist" in capsys.readouterr().out
    assert calculate.main(["--db", path]) == 1  # empty database
    fill(con)
    assert calculate.main(["--db", path]) == 0  # season and type from the database
    assert "4 teams and 32 players from 30 games" in capsys.readouterr().out
    assert calculate.main(["--db", path, "--season", "1999-00", "--season-type", ST]) == 0
    with con:
        con.execute("DELETE FROM player_games")
    assert calculate.main(["--db", path]) == 1


@pytest.mark.parametrize("broken", [False, True])
def test_update_calculates_after_a_download(path, con, monkeypatch, capsys, broken):
    def download(con, *args):
        fill(con)
        if broken:
            with con:
                con.execute("UPDATE player_games SET PTS = 'x'")
        return 0
    monkeypatch.setattr(update, "update", download)
    monkeypatch.setattr(update, "update_schedule", lambda *args: 0)
    monkeypatch.setattr(update.trophies, "fill", lambda *args, **options: 0)
    assert update.main(["--db", path, "--season", S, "--season-type", ST]) == (1 if broken else 0)
    assert ("calculation FAILED" in capsys.readouterr().out) == broken
    assert len(dump(con, "team_games")) == 60  # the download is kept either way
