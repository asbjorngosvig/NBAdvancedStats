import pytest

from nbastats import db, periods
from nbastats.source import SourceError, Table

S = "2026-27"


@pytest.fixture
def con(tmp_path):
    """Two games on one day, one the day after, and one that is not played."""
    c = db.connect(tmp_path / "t.sqlite")
    columns = ["GAME_ID", "GAME_DATE", "STATUS", "HOME_TEAM_ID", "HOME_SCORE", "AWAY_TEAM_ID", "AWAY_SCORE"]
    db.save_slice(c, "schedule", columns, [
        ["a", "2026-12-01", "final", 1, 100, 2, 90], ["b", "2026-12-01", "final", 3, 110, 4, 112],
        ["c", "2026-12-02", "final", 1, 80, 3, 81], ["d", "2026-12-03", "scheduled", 1, None, 2, None]], S, "All", {})
    yield c
    c.close()


def split(game, home, away, *scores):
    """scores: (home, away) of every period."""
    return [[game, team, n, s[i]] for i, team in enumerate((home, away)) for n, s in enumerate(scores, 1)]


FIRST_DAY = [*split("a", 1, 2, (30, 20), (20, 20), (25, 25), (25, 25)),
             *split("b", 3, 4, (25, 25), (25, 25), (25, 25), (25, 25), (10, 12))]
SECOND_DAY = split("c", 1, 3, (20, 20), (20, 20), (20, 20), (20, 21))


class Source:
    def __init__(self, days):
        self.days, self.asked = days, []

    def fetch(self, endpoint, params, season, season_type):
        self.asked.append(params["game_date"])
        answer = self.days.get(params["game_date"], [])
        if isinstance(answer, Exception):
            raise answer
        return Table(["GAME_ID", "TEAM_ID", "PERIOD", "PTS"], answer)


def quiet(message):
    pass


def test_downloads_every_day_once_the_latest_first(con):
    src = Source({"2026-12-01": FIRST_DAY, "2026-12-02": SECOND_DAY})
    assert periods.fill(con, src, S, quiet) == 0 and src.asked == ["2026-12-02", "2026-12-01"]
    points = periods.of_season(con, S)
    assert points["a", 1] == [30, 20, 25, 25] and points["b", 4] == [25, 25, 25, 25, 12]  # with an overtime
    assert periods.fill(con, src, S, quiet) == 0 and len(src.asked) == 2


def test_only_games_that_add_up_are_stored_and_the_others_are_asked_for_again(con):
    wrong = [r for r in FIRST_DAY if r != ["b", 3, 5, 10]]
    src = Source({"2026-12-01": wrong, "2026-12-02": SECOND_DAY})
    assert periods.fill(con, src, S, quiet) == 0
    assert {game for game, _ in periods.of_season(con, S)} == {"a", "c"}
    assert periods.missing(con, S) == {"2026-12-01": {"b": {3: 110, 4: 112}}}
    src.days["2026-12-01"] = FIRST_DAY
    periods.fill(con, src, S, quiet)
    assert not periods.missing(con, S) and src.asked == ["2026-12-02", "2026-12-01", "2026-12-01"]


def test_a_corrected_score_is_fetched_again_and_replaced(con):
    src = Source({"2026-12-01": FIRST_DAY, "2026-12-02": SECOND_DAY})
    periods.fill(con, src, S, quiet)
    with con:
        con.execute("UPDATE schedule SET HOME_SCORE = 82 WHERE GAME_ID = 'c'")
    src.days["2026-12-02"] = split("c", 1, 3, (22, 20), (20, 20), (20, 20), (20, 21))
    periods.fill(con, src, S, quiet)
    assert periods.of_season(con, S)["c", 1] == [22, 20, 20, 20] and not periods.missing(con, S)


@pytest.mark.parametrize("error", [SourceError("timeout"), KeyError("homeTeam")])
def test_a_failed_day_does_not_stop_the_others(con, error):
    src = Source({"2026-12-01": FIRST_DAY, "2026-12-02": error})
    assert periods.fill(con, src, S, quiet) == 1
    assert list(periods.missing(con, S)) == ["2026-12-02"]


def test_stops_when_nbacom_does_not_answer(con, monkeypatch):
    monkeypatch.setattr(periods, "MAX_FAILURES", 1)
    src = Source({"2026-12-02": SourceError("timeout")})
    assert periods.fill(con, src, S, quiet) == 2 and src.asked == ["2026-12-02"]


def test_without_a_schedule_there_is_nothing_to_do(tmp_path):
    con = db.connect(tmp_path / "empty.sqlite")
    assert periods.fill(con, Source({}), S, quiet) == 0 and periods.of_season(con, S) == {}
    con.close()
