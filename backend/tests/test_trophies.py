from datetime import UTC, datetime, timedelta

import pytest

from nbastats import db, trophies, validate
from nbastats.source import SourceError, Table

NOW, S = datetime(2026, 12, 28, tzinfo=UTC), "2026-27"
COLUMNS = ["PERSON_ID", "FIRST_NAME", "DESCRIPTION", "ALL_NBA_TEAM_NUMBER", "SEASON", "WEEK"]


class Fake:
    def __init__(self, awards=None, fail=()):
        self.awards, self.fail, self.asked = awards or {}, set(fail), []

    def fetch(self, endpoint, params, season, season_type, result_set=None):
        player = params["player_id"]
        assert endpoint == "PlayerAwards"
        self.asked.append(player)
        if player in self.fail:
            raise SourceError("no answer")
        return Table(COLUMNS, [[player, "Ann", name, team, year, None]
                               for name, team, year in self.awards.get(player, [])])


@pytest.fixture
def con(tmp_path):
    con = db.connect(tmp_path / "t.sqlite")
    db.save_slice(con, "players", ["PERSON_ID"], [[1], [2], [3], [4]], S, "All", {})
    db.save_slice(con, "calc_player", ["PLAYER_ID"], [[1], [9]], "2020-21", "Regular Season", {})
    yield con
    con.close()


def fill(con, source, now=NOW, **options):
    return trophies.fill(con, source, S, now=now, log=lambda m: None, **options)


def test_honors_are_in_order_with_their_seasons(con):
    source = Fake({1: [("NBA All-Star", None, "2023-24"), ("NBA Player of the Week", None, "2023-24"),
                       ("All-NBA", "2", "2023-24"), ("All-NBA", "1", "2024-25"), ("NBA All-Star", None, "2024-25"),
                       ("NBA Champion", None, "2021-22"), ("NBA Champion", None, "2021-22"), (None, None, "2021-22"),
                       ("NBA All-Star", None, None)]})
    assert trophies.of_player(con, 1) == []
    assert fill(con, source) == 0
    assert trophies.of_player(con, 1) == [
        {"name": "NBA champion", "seasons": ["2021-22"]}, {"name": "All-NBA", "seasons": ["2024-25", "2023-24"]},
        {"name": "All-Star", "seasons": ["2024-25", "2023-24"]}]
    assert trophies.of_player(con, 2) == []
    assert validate.validate_trophies(con, S) == ([], [])


def test_asks_for_new_players_first_and_again_after_a_month(con):
    first = Fake()
    fill(con, first, limit=2)
    fill(con, first, limit=1, now=NOW + timedelta(days=1))
    assert first.asked == [1, 2, 3] and trophies.wanted(con, S, NOW) == [4]
    assert trophies.wanted(con, S, NOW + timedelta(days=30, seconds=1)) == [4, 1, 2]
    fill(con, first, limit=None, everyone=True)
    assert first.asked == [1, 2, 3, 4, 9]
    assert trophies.wanted(con, S, NOW, everyone=True) == []


def test_a_failure_keeps_what_was_there(con):
    fill(con, Fake({1: [("NBA Champion", None, "2021-22")]}))
    later = NOW + timedelta(days=40)
    assert fill(con, Fake(fail=[1]), later) == 1
    assert trophies.of_player(con, 1) == [{"name": "NBA champion", "seasons": ["2021-22"]}]
    assert trophies.wanted(con, S, later) == [1]
    fill(con, Fake({1: [("NBA Champion", None, "2021-22"), ("NBA Champion", None, "2025-26")]}), later)
    assert trophies.of_player(con, 1)[0]["seasons"] == ["2025-26", "2021-22"]


def test_stops_when_nobody_answers(con):
    source = Fake(fail=[1, 2, 3, 4])
    assert fill(con, source) == 4 and source.asked == [1, 2, 3]


def test_refuses_the_awards_of_someone_else(con):
    class Wrong(Fake):
        def fetch(self, *a, **k):
            return Table(COLUMNS, [[77, "Bo", "NBA Champion", None, "2021-22", None]])
    assert fill(con, Wrong()) == 4 and trophies.of_player(con, 1) == []


def test_validate_finds_impossible_trophies(con):
    assert validate.validate_trophies(con, S)[1] == ["trophies: none, run nbastats.trophies"]
    mvp = "NBA Most Valuable Player"
    fill(con, Fake({1: [(mvp, None, "2024-25")], 2: [(mvp, None, "2024-25"), ("All-NBA", "1", "2024-25"),
                                                     ("All-NBA", "2", "2024-25")]}), limit=3)
    errors, warnings = validate.validate_trophies(con, S)
    assert errors == []  # they must not stop the publishing of new games
    assert warnings == ["trophies: 1 are there twice for the same season",
                        f"trophies: 2 players have {mvp} in 2024-25", "trophies: 1 players were not asked for yet"]


def test_without_players(tmp_path, capsys):
    assert trophies.main(["--db", str(tmp_path / "none.sqlite")]) == 1
    db.connect(tmp_path / "empty.sqlite").close()
    assert trophies.main(["--db", str(tmp_path / "empty.sqlite")]) == 1


def test_the_same_trophy_with_different_empty_teams_is_kept_once(con):
    title = [("NBA Champion", team, "2021-22") for team in (None, "", " ", "0", "(null)")]
    fill(con, Fake({1: [*title, ("All-NBA", "2", "2021-22")]}))
    assert [tuple(r) for r in con.execute("SELECT AWARD, TEAM_NUMBER FROM player_awards")] == [
        ("NBA Champion", None), ("All-NBA", "2")]
    assert validate.validate_trophies(con, S) == ([], [])


def test_players_who_always_fail_do_not_keep_the_others_waiting(con):
    source = Fake(fail=[1, 2, 3])
    assert fill(con, source) == 4 and source.asked == [1, 2, 3]
    assert trophies.wanted(con, S, NOW) == [4, 1, 2, 3]
    fill(con, source, NOW + timedelta(days=1))
    assert source.asked[3] == 4


def test_everyone_also_asks_again_for_a_player_who_stopped(con):
    fill(con, Fake(fail=[9]), limit=None, everyone=True)
    assert trophies.wanted(con, S, NOW, everyone=True) == [9] and trophies.wanted(con, S, NOW) == []
