import shutil
from functools import cache

import pandas as pd
import pytest
from calc_league import make_league, round_robin
from fastapi.testclient import TestClient

from nbastats import api, calculate, career, db, history, update
from nbastats.source import SourceError, Table
from nbastats.validate import validate_careers, validate_earlier, validate_threes

S, ST = "2026-27", "Regular Season"
QUIET = {"log": lambda m: None}


def row(**changes):
    return dict.fromkeys(("GP", "MIN", "POSS", "BPM", *career.BOX), 0) | changes


FIRST = row(GP=2, MIN=70, PTS=40, FGM=15, FGA=30, FG3M=5, FG3A=10, FTM=5, FTA=5, REB=9, AST=11, STL=3, BLK=1,
            POSS=100, BPM=4.0)
SECOND = row(GP=3, MIN=60, PTS=20, FGM=8, FGA=20, FG3A=10, FTM=4, FTA=5, REB=6, AST=4, STL=1, BLK=5,
             POSS=300, BPM=-2.0)


# --- The numbers ---

def test_career_calculated_by_hand():
    t = career.total([FIRST, SECOND])
    assert (t["GP"], t["PTS"], t["STOCKS"]) == (5, 60, 10)
    assert [t[f"{c}_PG"] for c in ("PTS", "AST", "REB", "STOCKS", "MIN")] == [12, 3, 3, 2, 26]
    # 23 of 50, 5 of 20 and 9 of 10. Averages of the two seasons would be 45%, 25% and 90%.
    assert (t["FG_PCT"], t["FG3_PCT"], t["FT_PCT"]) == (0.46, 0.25, 0.9)
    assert t["TS_PCT"] == pytest.approx(60 / (2 * (50 + 0.44 * 10)))
    assert t["BPM"] == pytest.approx((4 * 100 - 2 * 300) / 400)  # -0.5, by possessions


def test_career_without_shots_minutes_or_games():
    t = career.total([row(GP=1, BPM=None, POSS=None)])
    assert t["PTS_PG"] == 0
    assert [t[c] for c in ("FG_PCT", "FG3_PCT", "FT_PCT", "TS_PCT", "BPM")] == [None] * 5
    # A season without a full minute does not change BPM.
    assert career.total([FIRST, row(GP=1, BPM=None, POSS=None)])["BPM"] == 4
    assert career.total([]) is None and career.total([row()]) is None


def test_names_of_seasons():
    assert career.seasons_between(1998, "2001-02") == ["1998-99", "1999-00", "2000-01"]
    assert career.seasons_between(2026, S) == []


# --- Download ---

league = cache(lambda year: make_league(round_robin(), seed=year, traded=True))


class Source:
    """Four teams and 30 games in every season. Player 101 is traded in each of them."""

    def __init__(self):
        self.calls, self.broken = [], {}
        self.positions = league(2025)[2].copy()

    def fetch(self, endpoint, params, season, season_type, result_set=None):
        assert season_type == ST
        if endpoint == "PlayerIndex":
            self.calls.append("players")
            if "players" in self.broken:
                raise self.broken["players"]
            return Table(["PERSON_ID", "POSITION"], [[int(p), pos] for p, pos in self.positions.items()])
        who = params["player_or_team_abbreviation"]
        self.calls.append(f"{season} {who}")
        logs = league(int(season[:4]))[0 if who == "T" else 1]
        problem = self.broken.get(f"{season} {who}")
        if isinstance(problem, BaseException):
            raise problem
        logs = problem(logs) if problem else logs
        return Table(list(logs.columns), logs.astype(object).values.tolist())


@pytest.fixture(autouse=True, scope="module")
def calculated_once():
    """The same few seasons are used by all tests here, and calculating one takes a second."""
    known, real = {}, calculate.season_stats

    def season_stats(teams, players, positions, log=print):
        key = tuple(f.to_csv() for f in (teams, players, positions))
        if key not in known:
            known[key] = real(teams, players, positions, log)
        return known[key]
    with pytest.MonkeyPatch.context() as m:
        m.setattr(calculate, "season_stats", season_stats)
        yield


@pytest.fixture
def source(monkeypatch):
    monkeypatch.setattr(history, "GAMES", 30)
    monkeypatch.setattr(history, "OTHER_GAMES", {})
    return Source()


def save(con, table, rows, season=S):
    db.save_slice(con, table, list(rows[0]), [list(r.values()) for r in rows], season, ST, {})


@pytest.fixture(scope="module")
def this_season(tmp_path_factory, calculated_once):
    """This season. Players 101 to 108 began in 2023, 201 to 208 in 2025, 301 to 308 now, and of 401 it is unknown."""
    path = tmp_path_factory.mktemp("season") / "t.sqlite"
    c = db.connect(path)
    teams, players, positions = make_league(round_robin())
    save(c, "team_games", teams.to_dict("records"))
    save(c, "player_games", players.to_dict("records"))
    began = {1: "2023", 2: "2025", 3: "2026", 4: "2026"}
    save(c, "players", [{"PERSON_ID": int(p), "PLAYER_FIRST_NAME": "P", "PLAYER_LAST_NAME": str(p), "TEAM_ID": p // 100,
                         "TEAM_ABBREVIATION": "T", "POSITION": pos, "FROM_YEAR": None if p == 401 else began[p // 100]}
                        for p, pos in [*positions.items(), (199, "G")]])
    assert calculate.run(c, S, ST, **QUIET)
    db.set_status(c, "team_games", S, ST, 30, 60)
    c.close()
    return path


@pytest.fixture
def con(this_season, tmp_path, monkeypatch):
    path = shutil.copy(this_season, tmp_path)
    monkeypatch.setenv("NBA_DB", str(path))
    c = db.connect()
    yield c
    c.close()


def fill(con, source, **kw):
    return history.fill(con, source, history.wanted(con), **QUIET, **kw)


def stored(con, columns="*", where="1"):
    return [tuple(r) for r in con.execute(
        f"SELECT {columns} FROM player_history WHERE {where} ORDER BY SEASON, PLAYER_ID")]


def test_download_starts_with_the_longest_career_and_the_latest_season(con, source):
    assert fill(con, source) == 0
    assert source.calls == ["players"] + [f"{s} {who}" for s in ("2025-26", "2024-25", "2023-24") for who in "TP"]
    assert stored(con, "SEASON, COUNT(*)", "1 GROUP BY SEASON") == [(s, 32) for s in ("2023-24", "2024-25", "2025-26")]
    source.calls.clear()
    assert fill(con, source) == 0 and source.calls == []  # nothing left to ask for


def test_season_is_calculated_like_the_current_one(con, source):
    fill(con, source)
    teams, players, positions = league(2025)
    _, expected = calculate.season_stats(teams, players, positions)
    for p, gp, pts, poss, bpm in stored(con, "PLAYER_ID, GP, PTS, POSS, BPM", "SEASON = '2025-26'"):
        e = expected.loc[p]
        assert (gp, pts) == (e.GP, e.PTS) and (poss, bpm) == pytest.approx((e.POSS, e.BPM), abs=0.01)
    assert expected.TEAM_COUNT[101] == 2  # one row for a traded player, for both teams
    assert stored(con, "COUNT(*)", "PLAYER_ID = 101 GROUP BY SEASON") == [(1,)] * 3


def test_interrupted_run_continues(con, source):
    source.broken["2024-25 P"] = KeyboardInterrupt()
    with pytest.raises(KeyboardInterrupt):
        fill(con, source)
    before = stored(con)
    assert {r[0] for r in before} == {"2025-26"}
    source.broken.clear()
    source.calls.clear()
    assert fill(con, source) == 0
    assert source.calls == ["players", "2024-25 T", "2024-25 P", "2023-24 T", "2023-24 P"]
    assert set(before) < set(stored(con))


def test_season_interrupted_before_its_status_is_done_again(con, source, monkeypatch):
    with monkeypatch.context() as m:
        m.setattr(db, "set_status", lambda *a, **k: (_ for _ in ()).throw(KeyboardInterrupt()))
        with pytest.raises(KeyboardInterrupt):
            fill(con, source)
    assert len(stored(con)) == 32 and career.stored_seasons(con) == set()
    assert fill(con, source) == 0
    assert len(stored(con)) == 96  # replaced, not added


@pytest.mark.parametrize("who, partial, message", [
    ("T", lambda logs: logs[logs.GAME_ID < "g020"], "only 20 of 30 games"),
    ("T", lambda logs: logs.assign(WL=logs.WL.where(logs.GAME_ID != "g003")), "only 29 of 30 games"),
    ("P", lambda logs: logs[logs.PLAYER_ID != 203], "do not add up"),
    ("P", lambda logs: logs[logs.GAME_ID < "g020"], "do not add up"),
    ("P", lambda logs: logs.assign(STL=0), "do not add up"),
    ("T", lambda logs: logs[:0], "empty"),
    ("P", lambda logs: logs[:0], "empty"),
    ("P", lambda logs: logs.drop(columns="BLK"), "BLK"),
])
def test_partial_season_is_refused_and_the_others_are_kept(con, source, who, partial, message):
    source.broken[f"2024-25 {who}"] = partial
    assert fill(con, source) == 1
    assert career.stored_seasons(con) == {"2023-24", "2025-26"}
    error = con.execute("SELECT error FROM dataset_status WHERE season = '2024-25'").fetchone()[0]
    assert message in error
    source.broken.clear()
    assert fill(con, source) == 0 and career.missing_seasons(con, S) == []


def test_shorter_season_can_be_accepted(con, source):
    for who in "TP":
        source.broken[f"2024-25 {who}"] = lambda logs: logs[logs.GAME_ID < "g020"]
    assert fill(con, source) == 1
    assert fill(con, source, allow_fewer=True) == 0


def test_failed_repeat_keeps_the_season(con, source):
    fill(con, source)
    before = stored(con)
    source.broken["2024-25 T"] = SourceError("timeout")
    assert history.fill(con, source, ["2024-25"], **QUIET) == 1
    assert stored(con) == before and career.missing_seasons(con, S) == []


def test_stops_when_nba_com_does_not_answer(con, source):
    source.broken = {"players": SourceError("timeout")}
    assert fill(con, source) == 3 and source.calls == ["players"]
    con.execute("UPDATE players SET FROM_YEAR = '2020' WHERE PERSON_ID = 101")
    con.commit()
    source.broken = {f"{s} T": SourceError("timeout") for s in career.seasons_between(2020, S)}
    source.calls.clear()
    assert fill(con, source) == 6 and len(source.calls) == 4


def test_missing_positions_do_not_stop_a_season(con, source):
    source.positions[102] = None
    source.positions = source.positions.drop(103)
    assert fill(con, source) == 0
    assert None not in [r[0] for r in stored(con, "BPM", "PLAYER_ID IN (102, 103)")]


def test_update_job_only_fills_gaps_after_the_first_run(con, source):
    assert history.keep_complete(con, source, **QUIET) == 0 and source.calls == []  # never asked for
    fill(con, source)
    source.calls.clear()
    assert history.keep_complete(con, source, **QUIET) == 0 and source.calls == []
    # Someone returns who began before all others. A new season begins, so this one is over.
    con.execute("UPDATE players SET FROM_YEAR = '2022' WHERE PERSON_ID = 301")
    for table in ("players", "calc_player"):
        con.execute(f"INSERT INTO {table} SELECT * FROM {table}")
        con.execute(f"UPDATE {table} SET SEASON = '2027-28' WHERE rowid IN (SELECT MAX(rowid) FROM {table} GROUP BY "
                    f"{'PERSON_ID' if table == 'players' else 'PLAYER_ID'})")
    con.commit()
    assert history.keep_complete(con, source, **QUIET) == 0
    assert source.calls == ["players", "2026-27 T", "2026-27 P", "2022-23 T", "2022-23 P"]


@pytest.mark.parametrize("only", [None, "team_base"])
def test_update_job_looks_for_gaps(con, monkeypatch, only):
    asked = []
    monkeypatch.setattr(update, "update", lambda *a: 0)
    monkeypatch.setattr(update, "update_schedule", lambda *a: 0)
    monkeypatch.setattr(history, "keep_complete", lambda *a: asked.append(1) or 1)
    assert update.main(["--season", S, "--season-type", ST, *(["--only", only] if only else [])]) == (0 if only else 1)
    assert len(asked) == (0 if only else 1)


def test_command_line(con, source, monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(history, "NbaSource", lambda: source)
    assert history.main(["--db", str(tmp_path / "typo.sqlite")]) == 1
    assert "does not exist" in capsys.readouterr().out
    db.connect(tmp_path / "empty.sqlite").close()
    assert history.main(["--db", str(tmp_path / "empty.sqlite")]) == 1
    assert "Run nbastats.update first" in capsys.readouterr().out
    assert history.main(["--season", S]) == 1 and source.calls == []  # this season is not history
    assert history.main(["--season", "2024-25"]) == 0
    assert "[1/1] 2024-25: 32 players from 30 games" in capsys.readouterr().out
    assert history.main([]) == 0 and history.main([]) == 0
    assert "complete" in capsys.readouterr().out


# --- API ---

@pytest.fixture
def get(con):
    client = TestClient(api.app)

    def get(url, status=200, **params):
        response = client.get("/api" + url, params=params)
        assert response.status_code == status, response.text
        return response.json()
    return get


def test_career_until_now(con, source, get):
    fill(con, source)
    result = get("/players/101")
    c, now = result["career"], result["stats"]
    earlier = stored(con, "GP, PTS, POSS, BPM", "PLAYER_ID = 101")
    assert (c["seasons"], c["games"]) == (4, sum(e[0] for e in earlier) + now["GP"]["value"])
    points = sum(e[1] for e in earlier) + now["PTS"]["value"]
    assert c["stats"]["PTS"] == points and c["stats"]["PTS_PG"] == pytest.approx(points / c["games"])
    weights = [(e[3], e[2]) for e in earlier] + [(now["BPM"]["value"], now["POSS"]["value"])]
    assert c["stats"]["BPM"] == pytest.approx(sum(b * w for b, w in weights) / sum(w for _, w in weights))


@pytest.mark.parametrize("with_history", [False, True])
def test_career_of_a_rookie_is_this_season(con, source, get, with_history):
    if with_history:
        fill(con, source)
        con.execute("DELETE FROM player_history WHERE PLAYER_ID = 302")  # a real rookie has nothing there
        con.commit()
    result = get("/players/302")
    assert (result["career"]["seasons"], result["career"]["games"]) == (1, 15)
    for c, value in result["career"]["stats"].items():
        assert value == pytest.approx(result["stats"][c]["value"]), c


def test_career_with_a_missing_season_is_not_shown(con, source, get):
    assert get("/players/101")["career"] is None  # nothing downloaded
    source.broken["2024-25 T"] = SourceError("timeout")
    fill(con, source)
    assert get("/players/101")["career"] is None  # began in 2023
    assert get("/players/202")["career"]["seasons"] == 3  # began in 2025, so 2024 is not needed
    assert get("/players/401")["career"] is None  # nobody knows, so it needs all
    source.broken.clear()
    fill(con, source)
    assert get("/players/101")["career"]["seasons"] == get("/players/401")["career"]["seasons"] == 4


def test_career_of_players_without_games(con, source, get):
    fill(con, source)
    assert get("/players/199")["career"] is None  # never played
    con.execute("DELETE FROM calc_player WHERE PLAYER_ID = 102")  # injured this season
    con.execute("UPDATE data_version SET id = 'x'")
    con.commit()
    result = get("/players/102")
    assert result["stats"] == {} and (result["career"]["seasons"], result["career"]["games"]) == (3, 45)


def test_no_career_when_it_is_unknown_when_anyone_began(con, source, get):
    fill(con, source)
    con.execute("UPDATE players SET FROM_YEAR = NULL")
    con.commit()
    assert get("/players/101")["career"] is None
    con.execute("ALTER TABLE players DROP COLUMN FROM_YEAR")
    con.commit()
    assert get("/players/101")["career"] is None and history.wanted(con) == []


def test_seasons_stored_before_they_had_stats_cannot_be_chosen_and_are_completed(con, source, get):
    """Databases from before this could be chosen only have the careers."""
    before = get("/status")
    fill(con, source)
    with con:
        for table in ("calc_team", "calc_player"):
            con.execute(f"DELETE FROM {table} WHERE SEASON < ?", (S,))
        con.execute("DELETE FROM dataset_status WHERE dataset = 'calculated_stats' AND season < ?", (S,))
        con.execute("DROP TABLE all_players")
        db.new_data_version(con)
    assert get("/status") == before and get("/players/101")["career"]["seasons"] == 4
    get("/players/101", 404, season="2025-26")
    assert "3 have no stats" in validate_earlier(con, S)[1][0]
    assert history.keep_complete(con, source, **QUIET) == 0
    assert len(get("/status")["seasons"]) == 4 and history.wanted(con) == []


def test_playoffs_have_no_career(con, source, get):
    fill(con, source)
    db.save_slice(con, "players", ["PERSON_ID", "FROM_YEAR", "PLAYER_FIRST_NAME", "PLAYER_LAST_NAME"],
                  [[101, "2023", "P", "101"]], S, "Playoffs", {})
    db.set_status(con, "players", S, "Playoffs", 1, 1)
    assert get("/players/101", season_type="Playoffs")["career"] is None


def test_stocks_are_ranked(con, get):
    players = get("/players", sort="STOCKS_PG", columns="STOCKS_PG,STL_PG,BLK_PG")["rows"]
    assert all(p["STOCKS_PG"] == pytest.approx(p["STL_PG"] + p["BLK_PG"]) for p in players)
    best = get(f"/players/{players[0]['id']}")["stats"]
    assert (best["STOCKS_PG"]["rank"], best["STOCKS_PG"]["of"]) == (1, 32)
    assert best["STOCKS"]["value"] == best["STL"]["value"] + best["BLK"]["value"]
    assert best["STOCKS_PER36"]["value"] == pytest.approx(36 * best["STOCKS"]["value"] / best["MIN"]["value"])


# --- Data checks ---

def test_good_careers_pass(con, source):
    assert "3 earlier seasons are missing (2023-24 to 2025-26)" in validate_careers(con, S)[1][0]
    fill(con, source)
    assert validate_careers(con, S) == validate_earlier(con, S) == validate_threes(con, S) == ([], [])
    with con:
        con.execute("DELETE FROM dataset_status WHERE dataset = 'calculated_stats' AND season = '2024-25'")
        con.execute("DELETE FROM all_players WHERE PERSON_ID = 101")
    assert validate_earlier(con, S) == ([], [
        "earlier seasons: 1 have no stats (2024-25 to 2024-25), run nbastats.history",
        "all_players: 1 players of earlier seasons are missing"])


@pytest.mark.parametrize("sql, message", [
    ("DELETE FROM player_history WHERE SEASON = '2024-25' AND PLAYER_ID = 101", "2024-25: 31 players, but 32"),
    ("UPDATE player_history SET PLAYER_ID = 101 WHERE SEASON = '2024-25' AND PLAYER_ID = 102", "listed twice"),
    ("UPDATE player_history SET PTS = PTS + 1 WHERE SEASON = '2024-25' AND PLAYER_ID = 101", "impossible numbers"),
    ("UPDATE player_history SET BPM = BPM + 1 WHERE SEASON = '2024-25'", "BPM is 1.0"),
    ("UPDATE player_history SET PTS = -9999 WHERE PLAYER_ID = 101", "101 has less than this season"),
    ("UPDATE dataset_status SET error = 'timeout' WHERE season = '2024-25'", "2024-25: timeout"),
    ("DELETE FROM calc_team WHERE SEASON = '2024-25' AND TEAM_ID = 1", "calc_team: 2024-25 does not add up"),
    ("DELETE FROM calc_team WHERE SEASON = '2024-25'", "calc_team: 2024-25 does not add up"),
    ("UPDATE calc_team SET FORM = NULL WHERE SEASON = '2024-25' AND TEAM_ID = 1", "1 teams without form"),
    ("UPDATE calc_player SET PTS = PTS + 1 WHERE SEASON = '2024-25' AND PLAYER_ID = 101", "2024-25 has 1 players"),
    ("UPDATE calc_player SET FG3M = FG3M - 1 WHERE SEASON = '2024-25' AND PLAYER_ID = 101", "2024-25 has 1 players"),
    ("DELETE FROM calc_player WHERE SEASON = '2024-25'", "2024-25 has 32 players"),
])
def test_wrong_careers_and_earlier_seasons_are_found(con, source, sql, message):
    check = validate_earlier if "calc" in sql else validate_careers
    fill(con, source)
    with con:
        assert con.execute(sql).rowcount
    errors, _ = check(con, S)
    assert any(message in e for e in errors), errors


def test_warns_about_players_who_should_have_earlier_games(con, source):
    fill(con, source)
    with con:
        con.execute("DELETE FROM player_history WHERE PLAYER_ID = 101 OR PLAYER_ID = 301")
        con.execute("UPDATE dataset_status SET row_count = 30 WHERE dataset = 'player_history'")
    _, warnings = validate_careers(con, S)
    assert warnings == ["careers: 1 players have no earlier games, but NBA.com says that they began earlier"]
    with con:
        con.execute("UPDATE players SET FROM_YEAR = NULL")
    assert "does not say" in validate_careers(con, S)[1][0]


def test_box_columns_are_the_same_everywhere():
    assert career.BOX == history.BOX and isinstance(history.frame(Table(["A"], [])), pd.DataFrame)


@pytest.mark.parametrize("sql, message", [
    ("UPDATE calc_player SET FG3A = 1000, FG3M = 300 WHERE SEASON = '2024-25'", "2024-25 has a league average of 30"),
    ("UPDATE player_history SET FG3M = 0, FG3A = 20000 WHERE PLAYER_ID = 101", "players have an impossible Real 3P%"),
])
def test_wrong_threes_are_found(con, source, sql, message):
    fill(con, source)
    with con:
        assert con.execute(sql).rowcount
    assert any(message in e for e in validate_threes(con, S)[0])
