from datetime import date

import pytest

from nbastats import db, update
from nbastats.source import SourceError, Table


class Source:
    seasons, error, finished = [], None, True

    def fetch(self, endpoint, params, season, season_type, result_set=None):
        if self.error:
            raise self.error
        if endpoint == "LeagueGameLog":
            self.seasons.append((season, season_type))
            return Table(["GAME_ID", "TEAM_ID", "WL"], [["g", 1, "W" if self.finished else None]])
        return Table(["TEAM_ID", "PTS"], [[1, 10]])


@pytest.fixture
def run(monkeypatch, tmp_path):
    Source.seasons, Source.quarters, Source.error, Source.finished = [], [], None, True
    Source.injuries, Source.starters = [], []
    monkeypatch.setattr(update, "NbaSource", Source)
    monkeypatch.setattr(update.periods, "fill", lambda con, source, season, log: Source.quarters.append(season) or 0)
    monkeypatch.setattr(update.injuries, "update", lambda con, source, season, log: Source.injuries.append(season) or 0)
    monkeypatch.setattr(update.starters, "fill",
                        lambda con, source, season, log, force=False: Source.starters.append((season, force)) or 0)
    Source.trophies = []
    monkeypatch.setattr(update.trophies, "fill", lambda con, source, season, log: Source.trophies.append(season) or 0)
    monkeypatch.setattr(update, "current_season", lambda: "2026-27")
    return lambda *args: update.main(["--db", str(tmp_path / "t.sqlite"), "--season", "2026-27", *args])


def test_no_finished_games_is_not_an_error(run, capsys):
    Source.finished = False
    assert run("--season-type", "PlayIn") == 0
    assert "no finished games" in capsys.readouterr().out


def test_only_filters_datasets(run, tmp_path):
    assert run("--season-type", "Playoffs", "--only", "team_hustle") == 0
    con = db.connect(tmp_path / "t.sqlite")
    assert [r["dataset"] for r in con.execute("SELECT dataset FROM dataset_status")] == ["team_hustle"]


def test_several_season_types(run):
    run("--season-type", "PlayIn", "--season-type", "Playoffs", "--only", "team_hustle")
    assert Source.seasons == [("2026-27", "PlayIn"), ("2026-27", "Playoffs")]


def test_schedule_is_downloaded_unless_something_else_was_asked_for(run, tmp_path):
    def datasets():
        con = db.connect(tmp_path / "t.sqlite")
        return {r["dataset"] for r in con.execute("SELECT dataset FROM dataset_status")}
    run("--season-type", "Playoffs", "--only", "hustle")
    assert "schedule" not in datasets()
    run("--season-type", "Playoffs", "--only", "schedule")
    assert datasets() == {"team_hustle", "player_hustle", "schedule"}


def test_allow_fewer_is_used_for_stats_and_schedule(run, monkeypatch):
    sizes = {"rows": 20}
    monkeypatch.setattr(Source, "fetch", lambda self, endpoint, *args: Table(
        ["GAME_ID", "TEAM_ID", "WL"], [["g", i, "W"] for i in range(sizes["rows"])]))
    only = ("--season-type", "Playoffs", "--force", "--only")
    for dataset in ("team_hustle", "schedule"):
        sizes["rows"] = 20
        assert run(*only, dataset) == 0
        sizes["rows"] = 5
        assert run(*only, dataset) == 1
        assert run(*only, dataset, "--allow-fewer") == 0


def test_schedule_comes_last(run, monkeypatch):
    # Then every game in the game logs is also final in the schedule.
    order = []
    monkeypatch.setattr(update, "update", lambda *args: order.append("stats") or 0)
    monkeypatch.setattr(update, "update_schedule", lambda *args: order.append("schedule") or 0)
    assert run("--season-type", "PlayIn", "--season-type", "Playoffs") == 0
    assert order == ["stats", "stats", "schedule", "schedule"]  # this season and the last one


def test_the_schedule_of_last_season_is_downloaded_once(run, monkeypatch):
    asked, rows = [], {"n": 20}
    monkeypatch.setattr(update, "update", lambda *args: 0)

    def fetch(self, endpoint, params, season, season_type):
        asked.append(season)
        if season == "2025-26" and not rows["n"]:
            raise SourceError("timeout")
        return Table(["GAME_ID"], [[f"{season} {i}"] for i in range(20)])
    monkeypatch.setattr(Source, "fetch", fetch)
    rows["n"] = 0
    assert run("--only", "schedule") == 1
    rows["n"] = 20
    assert run("--only", "schedule") == 0  # asked for again after a failure
    assert run("--only", "schedule") == 0
    assert asked == ["2026-27", "2025-26", "2026-27", "2025-26", "2026-27"]


def test_quarters_follow_the_schedule_and_can_be_asked_for_alone(run, monkeypatch):
    monkeypatch.setattr(update, "update", lambda *args: 0)
    run("--only", "hustle")
    assert Source.quarters == []
    run("--only", "game_periods")
    run()
    assert Source.quarters == ["2026-27", "2026-27"]
    monkeypatch.setattr(update.periods, "fill", lambda *args: 1)
    assert run("--only", "game_periods") == 1


def test_injuries_are_only_for_the_current_season(run, monkeypatch):
    Source.finished = False
    run("--season-type", "PlayIn", "--only", "hustle")
    assert Source.injuries == []
    run("--season-type", "PlayIn", "--only", "injuries")
    run("--season-type", "PlayIn")
    assert Source.injuries == ["2026-27"] * 2
    monkeypatch.setattr(update, "current_season", lambda: "2027-28")
    assert run("--season-type", "PlayIn") == 0 and len(Source.injuries) == 2
    monkeypatch.setattr(update, "current_season", lambda: "2026-27")
    monkeypatch.setattr(update.injuries, "update", lambda *args, **kw: 1)
    assert run("--season-type", "PlayIn") == 1


def test_starters_can_be_asked_for_alone_and_can_fail(run, monkeypatch):
    Source.finished = False
    run("--season-type", "PlayIn", "--only", "hustle")
    assert Source.starters == []
    assert run("--season-type", "PlayIn", "--only", "starters") == 0
    assert Source.starters == [("2026-27", False), ("2025-26", False)]  # the season before is for the positions
    assert run("--season-type", "PlayIn", "--force") == 0
    assert Source.starters[2:] == [("2026-27", True), ("2025-26", False)]
    monkeypatch.setattr(update.starters, "fill", lambda *args, **kw: 2)
    assert run("--season-type", "PlayIn") == 1


def test_failed_schedule_gives_exit_code_1(run, monkeypatch):
    monkeypatch.setattr(update, "update", lambda *args: 0)
    Source.error = SourceError("timeout")
    assert run("--season-type", "Playoffs") == 1


def test_unreachable_source_gives_exit_code_1(run, capsys):
    Source.error = SourceError("timeout")
    assert run("--season-type", "Playoffs") == 1
    assert "could not read the game list" in capsys.readouterr().out


@pytest.mark.parametrize("day, count", [(date(2026, 12, 25), 1), (date(2027, 4, 1), 3), (date(2027, 6, 30), 3),
                                        (date(2027, 7, 1), 1)])
def test_season_types_follow_the_calendar(day, count):
    assert len(update.default_season_types(day)) == count


@pytest.mark.parametrize("day, season", [(date(2026, 9, 30), "2025-26"), (date(2026, 10, 1), "2026-27")])
def test_season_changes_in_october(day, season):
    assert update.current_season(day) == season


def test_trophies_are_asked_for_in_the_current_season_only(run):
    run("--season-type", "Playoffs", "--only", "team_hustle")
    assert Source.trophies == []
    run("--season-type", "Playoffs", "--only", "player_awards")
    run("--season-type", "Playoffs")
    assert Source.trophies == ["2026-27"] * 2
    run("--season-type", "Playoffs", "--season", "2025-26")
    assert len(Source.trophies) == 2
