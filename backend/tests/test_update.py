from datetime import date

import pytest
from fastapi.testclient import TestClient

from nbastats import api, calculate, db
from nbastats.datasets import build_catalog
from nbastats.source import SourceError, Table, parse
from nbastats.update import current_season, update, update_schedule

S, ST = "2026-27", "Regular Season"


class FakeSource:
    def __init__(self, games=2):
        self.games, self.calls, self.fail, self.empty = games, [], set(), set()

    def fetch(self, endpoint, params, season, season_type, result_set=None):
        self.calls.append(endpoint)
        if endpoint in self.fail:
            raise SourceError("timeout")
        if endpoint in self.empty:
            return Table(["TEAM_ID"], [])
        if endpoint == "LeagueGameLog":
            rows = [[f"g{i}", t, "W"] for i in range(self.games) for t in (1, 2)]
            return Table(["GAME_ID", "TEAM_ID", "WL"], rows + [["live", 1, None]])
        return Table(["TEAM_ID", "PTS", "PTS_RANK"], [[1, 10, 1], [2, 20, 2]])


@pytest.fixture
def con(tmp_path):
    c = db.connect(tmp_path / "t.sqlite")
    yield c
    c.close()


def run(con, src, **kw):
    return update(con, src, S, ST, log=lambda m: None, **kw)


def test_only_refreshes_after_new_finals(con):
    src = FakeSource()
    assert run(con, src) == 0
    assert len(src.calls) == 1 + len(build_catalog([1, 2]))
    src.calls.clear()
    run(con, src)
    assert len(src.calls) == 1
    src.games = 3
    run(con, src)
    assert len(src.calls) > 50


def test_rerun_replaces_rows_and_drops_ranks(con):
    src = FakeSource()
    run(con, src)
    run(con, src, force=True)
    rows = con.execute("SELECT * FROM team_base").fetchall()
    assert len(rows) == 2 and "PTS_RANK" not in list(rows[0].keys())
    plays = con.execute("SELECT COUNT(DISTINCT PLAY_TYPE || TYPE_GROUPING) FROM team_play_types").fetchone()[0]
    assert plays == 22


def test_empty_response_keeps_old_data_and_is_retried(con):
    src = FakeSource()
    run(con, src)
    src.empty = {"LeagueStandingsV3"}
    assert run(con, src, force=True) == 1
    assert con.execute("SELECT COUNT(*) FROM standings").fetchone()[0] == 2
    src.empty, src.calls = set(), []
    assert run(con, src) == 0
    assert src.calls == ["LeagueGameLog", "LeagueStandingsV3"]


def test_stops_after_repeated_failures(con):
    src = FakeSource()
    src.fail = {"LeagueStandingsV3", "PlayerIndex", "LeagueDashTeamStats"}
    assert run(con, src) > 3
    assert len(src.calls) < 12


def test_new_columns_are_added(con):
    db.save_slice(con, "x", ["A"], [[1]], S, ST, {})
    db.save_slice(con, "x", ["A", "B"], [[1, 2]], S, ST, {})
    assert con.execute("SELECT B FROM x").fetchone()[0] == 2


def test_parse_shot_zone_headers():
    t = parse({"resultSets": {"headers": [
        {"columnNames": ["Left Corner 3", "Mid-Range"], "columnsToSkip": 1, "columnSpan": 2},
        {"columnNames": ["TEAM_ID", "FGM", "FGA", "FGM", "FGA"]}], "rowSet": [[1, 2, 3, 4, 5]]}})
    assert t.columns == ["TEAM_ID", "LEFT_CORNER_3_FGM", "LEFT_CORNER_3_FGA", "MID_RANGE_FGM", "MID_RANGE_FGA"]


def test_current_season():
    assert current_season(date(2026, 12, 25)) == "2026-27"
    assert current_season(date(2027, 6, 1)) == "2026-27"
    assert current_season(date(1999, 11, 1)) == "1999-00"


def test_catalog_keys_unique():
    keys = [d.key for d in build_catalog([1, 2])]
    assert len(keys) == len(set(keys))


def test_lineups_are_requested_per_team():
    lineups = [d for d in build_catalog([1, 2]) if d.table.startswith("lineups_")]
    assert {(d.table, d.params["team_id_nullable"], d.const["TEAM_ID"]) for d in lineups} == {
        (t, i, i) for t in ("lineups_base", "lineups_advanced") for i in (1, 2)}


def test_interrupted_force_is_continued_by_a_normal_run(con):
    src = FakeSource()
    run(con, src)
    src.fail = {"LeagueDashTeamStats"}
    assert run(con, src, force=True) > 50
    src.fail, src.calls = set(), []
    assert run(con, src) == 0
    assert len(src.calls) == 1 + len(build_catalog([1, 2])) - 4  # the 4 before the outage are done


def test_standings_only_in_regular_season(con):
    src = FakeSource()
    assert update(con, src, S, "Playoffs", log=lambda m: None) == 0
    assert "LeagueStandingsV3" not in src.calls


def test_malformed_dataset_does_not_stop_the_others(con):
    class Odd(FakeSource):
        def fetch(self, endpoint, *a, **k):
            t = super().fetch(endpoint, *a, **k)
            return Table(["TEAM_ID", "X", "X"], [[1, 2, 3]]) if endpoint == "PlayerIndex" else t
    assert run(con, Odd()) == 1
    assert con.execute("SELECT error FROM dataset_status WHERE dataset='players'").fetchone()[0]
    assert con.execute("SELECT COUNT(*) FROM player_on_off").fetchone()[0] == 8


def test_partial_response_keeps_old_data(con):
    src = FakeSource(games=10)
    run(con, src)
    src.fetch, full = lambda e, p, s, st, rs=None: (
        Table(["GAME_ID", "TEAM_ID", "WL"], [["g0", 1, "W"]]) if p.get("player_or_team_abbreviation") == "P"
        else full(e, p, s, st, rs)), src.fetch
    assert run(con, src, force=True) == 1
    assert con.execute("SELECT COUNT(*) FROM player_games").fetchone()[0] == 21


def defended_plays(con):
    return con.execute("SELECT COUNT(*) FROM player_play_types WHERE TYPE_GROUPING='defensive'").fetchone()[0]


def test_empty_response_is_only_accepted_where_there_never_was_anything(con):
    src = FakeSource()
    full = src.fetch

    def fetch(e, p, *a):
        t = full(e, p, *a)
        gone = p.get("player_or_team_abbreviation") == "P" and p.get("type_grouping_nullable") == "defensive"
        return Table(t.columns, []) if gone else t
    src.fetch = fetch
    assert run(con, src) == 0
    src.fetch = full
    assert run(con, src, force=True) == 0
    assert defended_plays(con) == 22
    src.fetch = fetch
    assert run(con, src, force=True) == 11  # one for each play type
    assert defended_plays(con) == 22
    assert run(con, src, allow_fewer=True) == 0
    assert defended_plays(con) == 0


def test_force_is_remembered_when_nothing_could_be_read(con):
    src = FakeSource()
    run(con, src)
    src.fail = {"LeagueGameLog"}
    with pytest.raises(SourceError):
        run(con, src, force=True, only="hustle")
    src.fail, src.calls = set(), []
    assert run(con, src) == 0
    assert src.calls == ["LeagueGameLog", "LeagueHustleStatsTeam", "LeagueHustleStatsPlayer"]


@pytest.mark.parametrize("calculated", [True, False])
def test_the_site_stays_up_when_everything_is_being_refreshed(con, tmp_path, monkeypatch, calculated):
    monkeypatch.setenv("NBA_DB", str(tmp_path / "t.sqlite"))
    src, client = FakeSource(), TestClient(api.app)
    assert client.get("/api/groups").status_code == 404
    run(con, src)
    update_schedule(con, ScheduleSource(), S, log=lambda m: None)
    if calculated:
        db.set_status(con, calculate.STATUS, S, ST, 2)
    src.fail = {"LeagueGameLog"}
    with pytest.raises(SourceError):
        run(con, src, force=True)
    assert client.get("/api/groups").status_code == 200
    season, = client.get("/api/status").json()["seasons"]  # the schedule alone is not a season with stats
    assert (season["season"], season["season_type"], season["games"]) == (S, ST, 2 if calculated else None)


def test_a_smaller_table_is_accepted_on_request(con):
    src = FakeSource(games=10)
    run(con, src)
    src.games = 1
    assert run(con, src) == 2  # both game logs
    assert run(con, src, allow_fewer=True) == 0
    assert con.execute("SELECT COUNT(*) FROM team_games").fetchone()[0] == 3
    src.empty = {"LeagueStandingsV3"}
    assert run(con, src, force=True, allow_fewer=True) == 1  # but never an empty one


class ScheduleSource:
    games = 20

    def fetch(self, endpoint, params, season, season_type, result_set=None):
        assert endpoint == "ScheduleLeagueV2"
        if self.games is None:
            raise SourceError("timeout")
        return Table(["GAME_ID", "STATUS"], [[str(i), f"of {self.games}"] for i in range(self.games)])


def test_schedule_is_refreshed_every_time_and_kept_on_bad_answers(con):
    src, log = ScheduleSource(), []
    for games, failed, stored in ((20, 0, 20), (22, 0, 22), (0, 1, 22), (3, 1, 22), (None, 1, 22), (21, 0, 21)):
        src.games = games
        assert update_schedule(con, src, S, log.append) == failed
        assert con.execute("SELECT COUNT(*) FROM schedule").fetchone()[0] == stored
        status = con.execute("SELECT * FROM dataset_status WHERE dataset = 'schedule'").fetchone()
        assert bool(status["error"]) == bool(failed) and status["row_count"] == stored
