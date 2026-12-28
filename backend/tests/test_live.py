import threading
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from nbastats import api, db, live
from nbastats.source import NbaSource, SourceError, Table, endpoints, parse_live

NOW = datetime(2026, 12, 28, 2, 40, tzinfo=UTC)
COLUMNS = ["GAME_ID", "STATUS", "STATUS_TEXT", "HOME_SCORE", "AWAY_SCORE", "HOME_PERIODS", "AWAY_PERIODS", "UPDATED_AT"]


def row(number, home=50, status="live", at="02:30"):
    return [number, status, "3rd Qtr", home, 48, [30, home - 30], [20, 28], f"2026-12-28T{at}:00Z"]


class Source:
    """Answers with what is in `rows`, or fails when that is None."""
    def __init__(self, *rows):
        self.rows, self.asked = list(rows), []

    def scoreboard(self, day):
        self.asked.append(day)
        if self.rows is None:
            raise SourceError("refused")
        return Table(COLUMNS, self.rows)


class Clock:
    now = 1000.0

    def __call__(self):
        return self.now


@pytest.fixture
def clock():
    return Clock()


# --- The answer of NBA.com ---

def answer(*games, made="2026-12-27T16:20:34.2034Z"):
    return {"meta": {"time": made}, "scoreboard": {"games": list(games)}}


def played(number="0022600446", status=2, text="2nd Qtr             ", home=35, away=38, period=2, **changes):
    periods = [[27, home - 27, 0, 0], [31, away - 31, 0, 0]]
    sides = {f"{side}Team": {"score": score, "periods": [{"period": i, "score": s} for i, s in enumerate(points, 1)]}
             for side, score, points in (("home", home, periods[0]), ("away", away, periods[1]))}
    return {"gameId": number, "gameStatus": status, "gameStatusText": text, "period": period, **sides, **changes}


def test_scoreboard_is_read_with_the_time_in_new_york():
    now = datetime(2026, 12, 27, 21, 22, tzinfo=UTC)
    table = parse_live(answer(played()), now)
    assert dict(zip(table.columns, table.rows[0], strict=True)) == {
        "GAME_ID": "0022600446", "STATUS": "live", "STATUS_TEXT": "2nd Qtr", "HOME_SCORE": 35, "AWAY_SCORE": 38,
        "HOME_PERIODS": [27, 8], "AWAY_PERIODS": [31, 7],  # not the quarters to come
        "UPDATED_AT": "2026-12-27T21:20:34Z"}


@pytest.mark.parametrize("made, now, expected", [
    ("2027-06-10T21:00:00Z", datetime(2027, 6, 11, 1, 5, tzinfo=UTC), "2027-06-11T01:00:00Z"),  # summer time
    ("2026-12-27T21:20:00Z", datetime(2026, 12, 27, 21, 22, tzinfo=UTC), "2026-12-27T21:20:00Z"),  # really UTC
    ("2026-11-01T01:30:00Z", datetime(2026, 11, 1, 5, 35, tzinfo=UTC), "2026-11-01T05:30:00Z"),  # first 1:30 AM
    ("2026-11-01T01:30:00Z", datetime(2026, 11, 1, 6, 35, tzinfo=UTC), "2026-11-01T06:30:00Z"),  # and the second
])
def test_scoreboard_time_in_summer_and_if_it_is_corrected(made, now, expected):
    assert parse_live(answer(played(), made=made), now).rows[0][-1] == expected


def test_scoreboard_leaves_out_games_without_a_score():
    games = [played("a", homeTeam=None), played("b", status=9), played("c", awayTeam={"score": ""}), played("d")]
    assert [r[0] for r in parse_live(answer(*games), NOW).rows] == ["d"]
    assert parse_live(answer(), NOW).rows == []


@pytest.mark.parametrize("payload", [{}, {"scoreboard": None, "meta": {"time": "2026-12-27T16:20:34Z"}},
                                     {"meta": {"time": ""}, "scoreboard": {"games": []}}])
def test_an_answer_with_something_else_in_it_is_a_failure(monkeypatch, payload):
    asked = []

    class Endpoint:
        def __init__(self, **params):
            asked.append(params)

        def get_dict(self):
            return payload
    monkeypatch.setattr(endpoints, "ScoreboardV3", Endpoint)
    with pytest.raises(SourceError):
        NbaSource(delay=0, timeout=8, attempts=1).scoreboard(date(2026, 12, 27))
    assert asked == [{"game_date": "2026-12-27", "timeout": 8}]


# --- When it is asked ---

def test_everyone_gets_the_same_answer_for_a_minute(clock):
    source = Source(row("a"), row("b", status="scheduled"), row("other"))
    scores, wanted = live.Scores(source, clock), {"a": "2026-12-27", "b": "2026-12-27", "new": "2026-12-27"}
    assert [[g["GAME_ID"] for g in scores.games(wanted)] for _ in range(3)] == [["a"]] * 3
    assert source.asked == [date(2026, 12, 27)]
    source.rows = [row("a", home=60)]
    clock.now += live.WAIT
    assert scores.games(wanted)[0]["HOME_SCORE"] == 60
    assert len(source.asked) == 2


def test_nothing_is_asked_without_games_or_when_all_are_over(clock):
    source = Source(row("a", status="final"), row("b"))
    scores = live.Scores(source, clock)
    assert scores.games({}) == [] and source.asked == []
    scores.games({"a": "2026-12-27"})
    clock.now += 1000
    assert scores.games({"a": "2026-12-27"})[0]["STATUS"] == "final"
    assert len(source.asked) == 1
    scores.games({"a": "2026-12-27", "b": "2026-12-27"})
    assert len(source.asked) == 2


def test_games_of_two_days_take_turns(clock):
    """Also when one of them never gets a score, such as a postponed game."""
    source, first, second = Source(row("a")), date(2026, 12, 27), date(2026, 12, 28)
    scores, wanted = live.Scores(source, clock), {"never": "2026-12-27", "a": "2026-12-28"}
    seen = []
    for _ in range(4):
        scores.games(wanted)
        seen.append([g["GAME_ID"] for g in scores.games(wanted)])
        clock.now += live.WAIT
    assert source.asked == [first, second, first, second]  # one a minute for everybody together
    assert seen == [[], ["a"], ["a"], ["a"]]


def test_a_failure_keeps_the_last_score_and_waits_longer_every_time(clock):
    source, wanted = Source(row("a")), {"a": "2026-12-27"}
    scores = live.Scores(source, clock)
    scores.games(wanted)
    source.rows, waits = None, []
    clock.now += live.WAIT
    for _ in range(7):
        assert scores.games(wanted)[0]["HOME_SCORE"] == 50
        asked, since = len(source.asked), clock.now
        while len(source.asked) == asked:
            clock.now += 60
            scores.games(wanted)
        waits.append((clock.now - since) / 60)
    assert waits == [1, 2, 4, 8, 15, 15, 15]
    source.rows = [row("a", home=70)]
    clock.now += live.LONGEST_WAIT
    assert scores.games(wanted)[0]["HOME_SCORE"] == 70
    clock.now += live.WAIT
    scores.games(wanted)
    assert scores.failures == 0


def test_a_final_score_stays_until_the_database_has_the_result(clock):
    source = Source(row("a", status="final"), row("b"), row("c", status="final"))
    scores, day = live.Scores(source, clock), "2026-12-27"
    scores.games({"a": day, "b": day, "c": day})
    clock.now += 7 * 24 * 3600
    late = {"a": day, "b": day}  # the database has c now
    assert [g["GAME_ID"] for g in scores.games({}, late)] == ["a"]  # b was never seen to end
    assert len(source.asked) == 1  # and nobody asked about games that are this old
    source.rows = [row("d")]
    scores.games({"d": "2027-01-03"}, late)
    assert {d: set(games) for d, games in scores.known.items()} == {day: {"a", "b"}, "2027-01-03": {"d"}}
    clock.now += live.WAIT
    scores.games({"d": "2027-01-03"})
    assert set(scores.known) == {"2027-01-03"}  # nothing is kept after that


def test_a_restart_forgets_old_scores_and_asks_again_for_the_new_ones(clock):
    source = Source(row("new", status="final"), row("old", status="final"))
    scores = live.Scores(source, clock)
    assert scores.games({}, {"old": "2026-12-26"}) == [] and source.asked == []
    found = scores.games({"new": "2026-12-27"}, {"old": "2026-12-26"})
    assert [g["GAME_ID"] for g in found] == ["new"] and source.asked == [date(2026, 12, 27)]


def test_nothing_is_known_when_the_first_request_fails(clock):
    source = Source()
    source.rows = None
    assert live.Scores(source, clock).games({"a": "2026-12-27"}) == []


def test_an_older_scoreboard_does_not_turn_the_score_back(clock):
    source, wanted = Source(row("a", home=60)), {"a": "2026-12-27"}
    scores = live.Scores(source, clock)
    scores.games(wanted)
    clock.now += live.WAIT
    source.rows = [row("a", home=50, at="02:20")]
    assert scores.games(wanted)[0]["HOME_SCORE"] == 60


def test_others_do_not_wait_for_a_slow_answer(clock):
    asked, go = threading.Event(), threading.Event()

    class Slow(Source):
        def scoreboard(self, day):
            asked.set()
            assert go.wait(10)
            return super().scoreboard(day)
    source, found = Slow(row("a")), []
    scores, wanted = live.Scores(source, clock), {"a": "2026-12-27"}
    first = threading.Thread(target=lambda: found.extend(scores.games(wanted)))
    first.start()
    assert asked.wait(10)
    assert scores.games(wanted) == []  # at once
    go.set()
    first.join(10)
    assert len(found) == 1 and len(source.asked) == 1


# --- The API ---

@pytest.fixture
def get(tmp_path, monkeypatch):
    monkeypatch.setenv("NBA_DB", str(tmp_path / "t.sqlite"))
    db.connect().close()
    client = TestClient(api.app)

    def get(*rows):
        source = Source(*rows)
        monkeypatch.setattr(api, "scores", live.Scores(source))
        response = client.get("/api/live")
        assert response.status_code == 200
        assert response.headers["Cache-Control"] == "public, max-age=15"
        return response.json()["games"], source.asked
    return get


def save_games(*games):
    con = db.connect()
    columns = ["GAME_ID", "GAME_DATE", "START_UTC", "STATUS"]
    db.save_slice(con, "schedule", columns, [list(g) for g in games], "2026-27", "All", {})
    con.close()


def test_the_api_keeps_a_result_after_a_day_until_the_schedule_has_it(get, monkeypatch):
    now, client = datetime.now(UTC), TestClient(api.app)

    def starts(hours, status="scheduled"):
        start = (now + timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")
        save_games(("a", "2026-12-27", start, status), ("b", "2026-12-27", start, status))

    def ids():
        return [g["id"] for g in client.get("/api/live").json()["games"]]
    starts(-15)
    games, asked = get(row("a", status="final"), row("b"))
    assert [g["id"] for g in games] == ["a", "b"]
    starts(-40)
    assert ids() == ["a"]
    starts(-40, "final")
    assert ids() == [] and len(asked) == 1


def test_only_games_that_have_begun_are_asked_for(get):
    now = datetime.now(UTC)

    def at(hours):
        return (now + timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")
    assert get() == ([], [])  # no schedule yet
    save_games(("later", "2026-12-27", at(1), "scheduled"), ("over", "2026-12-27", at(-17), "live"),
               ("final", "2026-12-27", at(-1), "final"), ("moved", "2026-12-27", at(-1), "postponed"),
               ("tbd", "2026-12-27", None, "scheduled"))
    assert get(row("later")) == ([], [])
    save_games(("on", "2026-12-27", at(-1), "scheduled"), ("later", "2026-12-27", at(1), "scheduled"))
    games, asked = get(row("on"), row("later"))
    assert asked == [date(2026, 12, 27)]
    assert games == [{"id": "on", "status": "live", "status_text": "3rd Qtr", "updated_at": "2026-12-28T02:30:00Z",
                      "home": {"score": 50, "periods": [30, 20]}, "away": {"score": 48, "periods": [20, 28]}}]
