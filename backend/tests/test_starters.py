from contextlib import closing
from datetime import date

import pytest
from fastapi.testclient import TestClient

from nbastats import api, db, starters
from nbastats.source import NbaSource, SourceError, Table, parse_lineups

S, ST, TODAY = "2026-27", "Regular Season", date(2026, 12, 27)
COLUMNS = ["GAME_ID", "TEAM_ID", "PLAYER_ID", "POSITION"]


def lineup(game, team, first=None):
    return [[game, team, (first or 100 * team) + i, p] for i, p in enumerate(starters.POSITIONS, 1)]


def test_only_confirmed_starters_are_read():
    def player(id_, position, status="Confirmed"):
        return {"personId": id_, "position": position, "lineupStatus": status}
    payload = {"games": [{"gameId": "g", "homeTeam": {"teamId": 1, "players": [player(5, "PG"), player(6, "")]},
                          "awayTeam": {"teamId": 2, "players": [player(7, "C"), player(8, "SG", "Expected")]}}]}
    assert parse_lineups(payload).rows == [["g", 1, 5, "PG"], ["g", 2, 7, "C"]]
    assert parse_lineups({"games": []}).rows == []


def test_the_file_of_a_day(monkeypatch):
    asked = []

    class Answer:
        status_code = 200

        def raise_for_status(self):
            pass

        def json(self):
            return {"games": []}
    monkeypatch.setattr("nbastats.source.time.sleep", lambda s: None)
    monkeypatch.setattr("nbastats.source.requests.get", lambda url, **_: asked.append(url) or Answer())
    assert NbaSource().starters(TODAY).rows == [] and asked[0].endswith("lineups_20261227.json")
    Answer.status_code = 404
    assert NbaSource().starters(TODAY) is None
    Answer.status_code = 403  # refused, which says nothing about the file
    monkeypatch.setattr(Answer, "raise_for_status", lambda self: 1 / 0)
    with pytest.raises(SourceError):
        NbaSource().starters(TODAY)
    Answer.status_code = 200
    monkeypatch.setattr(Answer, "raise_for_status", lambda self: None)
    monkeypatch.setattr(Answer, "json", lambda self: {"error": "no"})
    with pytest.raises(SourceError):
        NbaSource().starters(TODAY)


@pytest.fixture
def con(tmp_path):
    c = db.connect(tmp_path / "t.sqlite")
    games = [("a", "2026-12-20", 1, 2, "final", ST), ("b", "2026-12-26", 1, 2, "final", ST),
             ("c", "2026-12-26", 3, 4, "final", ST), ("d", "2026-12-28", 1, 3, "scheduled", ST),
             ("e", "2026-10-05", 1, 9, "final", "Preseason")]
    db.save_slice(c, "schedule", ["GAME_ID", "GAME_DATE", "HOME_TEAM_ID", "AWAY_TEAM_ID", "STATUS", "GAME_TYPE"],
                  [list(g) for g in games], S, "All", {})
    yield c
    c.close()


class Days:
    def __init__(self, **days):
        self.days, self.asked = days, []

    def starters(self, day):
        self.asked.append(day.day)
        found = self.days.get(f"d{day.day}")
        if isinstance(found, Exception):
            raise found
        return found and Table(COLUMNS, found)


def fill(con, source):
    return starters.fill(con, source, S, TODAY, lambda m: None)


def positions(con, team):
    return {(r["GAME_ID"], r["PLAYER_ID"]): r["POSITION"] for r in con.execute(
        "SELECT * FROM starters WHERE TEAM_ID = ?", (team,))}


def test_asks_only_for_finished_games_without_starters(con):
    source = Days(d26=lineup("b", 1) + lineup("b", 2) + lineup("c", 3) + lineup("c", 4),
                  d20=lineup("a", 1) + lineup("a", 2))
    assert fill(con, source) == 0 and source.asked == [26, 20]  # no preseason, and nothing in the future
    assert fill(con, source) == 0 and source.asked == [26, 20]
    assert positions(con, 2) == {(g, 200 + i): p for g in "ab" for i, p in enumerate(starters.POSITIONS, 1)}
    assert starters.missing(con, S) == {} and positions(con, 9) == {}


@pytest.mark.parametrize("wrong", [
    lineup("c", 3), lineup("c", 3) + lineup("c", 4)[:4], lineup("c", 3) + [["c", 4, 1, p] for p in starters.POSITIONS],
    lineup("c", 3) + lineup("c", 4) + [["c", 4, 499, "PG"]]])
def test_incomplete_lineups_are_asked_for_again_until_the_game_is_old(con, wrong):
    source = Days(d26=lineup("b", 1) + lineup("b", 2) + wrong)  # and nothing for the 20th
    assert fill(con, source) == 0
    assert starters.missing(con, S) == {"2026-12-26": {"c": {3, 4}}}
    assert positions(con, 3) == {}
    again = Days(d26=lineup("c", 3) + lineup("c", 4))
    assert fill(con, again) == 0 and again.asked == [26] and len(positions(con, 3)) == 5


@pytest.mark.parametrize("answer", [None, []])
def test_nothing_is_given_up_when_no_file_can_be_used(con, answer):
    source = Days(d26=answer, d20=answer)
    assert fill(con, source) == 0 and list(starters.missing(con, S)) == ["2026-12-20", "2026-12-26"]


def test_a_game_that_was_given_up_can_be_asked_for_again(con):
    fill(con, Days(d26=lineup("b", 1) + lineup("b", 2)))
    assert "2026-12-20" not in starters.missing(con, S) and "2026-12-20" in starters.missing(con, S, given_up=True)
    source = Days(d20=lineup("a", 1) + lineup("a", 2))
    assert starters.fill(con, source, S, TODAY, lambda m: None, force=True) == 0 and source.asked == [26, 20]
    assert len(positions(con, 1)) == 10


def test_a_failed_day_does_not_stop_the_others(con):
    source = Days(d26=SourceError("timeout"), d20=lineup("a", 1) + lineup("a", 2))
    assert fill(con, source) == 1
    assert list(starters.missing(con, S)) == ["2026-12-26"]


def test_stops_when_nobody_answers(con):
    db.save_slice(con, "schedule", ["GAME_ID", "GAME_DATE", "HOME_TEAM_ID", "AWAY_TEAM_ID", "STATUS", "GAME_TYPE"],
                  [[f"g{d}", f"2026-12-0{d}", 1, 2, "final", ST] for d in range(1, 7)], S, "All", {})
    source = Days(**{f"d{d}": SourceError("timeout") for d in range(1, 7)})
    assert fill(con, source) == 6 and source.asked == [6, 5, 4]


def start(con, season, player, **times):
    rows = [[1, player, position] for position, n in times.items() for _ in range(n)]
    for i, row in enumerate(rows):
        db.save_slice(con, "starters", starters.COLUMNS, [row], season, "All", {"GAME_ID": f"{player}-{i}"})


@pytest.mark.parametrize(("listed", "now", "before", "expected"), [
    ("G", {"PG": 5}, {}, "PG"), ("G", {"PG": 4}, {}, "G"), ("G-F", {}, {}, "G-F"),
    ("F-G", {"PG": 24}, {}, "PG"),  # Luka Dončić
    ("F-C", {"C": 13, "PF": 10}, {}, "C-PF"),  # 43%
    ("G", {"SG": 18, "PG": 7}, {}, "SG"), ("G", {"SG": 14, "PG": 6}, {}, "SG-PG"),  # 28% and exactly 30%
    ("G-F", {"SG": 5, "SF": 4, "PF": 4}, {}, "SG-SF"),  # never more than two, and the smaller one of equals
    ("F", {"PF": 5}, {"SF": 60}, "PF"),  # only this season counts when it is enough
    ("F", {"PF": 2}, {"SF": 5}, "SF"), ("F", {"PF": 3}, {"SF": 4}, "SF-PF"), ("C", {}, {"C": 9}, "C"),  # 2 of 7 is 29%
    ("G", {"SF": 20, "PG": 4, "SG": 3}, {}, "PG-SG"),  # a guard beside two others
    ("G", {"PF": 14, "SG": 1}, {}, "G"), ("F", {"SG": 9}, {}, "F"), ("F", {"C": 9}, {}, "C"),
    (None, {"SG": 9}, {}, "SG"), (None, {}, {}, None)])
def test_the_usual_position(tmp_path, listed, now, before, expected):
    with closing(db.connect(tmp_path / "u.sqlite")) as con:
        assert starters.starts(con) == {}
        start(con, "2025-26", 7, **before)
        start(con, S, 7, **now)
        assert starters.usual(starters.starts(con).get(7, []), listed) == expected


def test_the_site_shows_where_players_start_and_otherwise_the_list(con, tmp_path, monkeypatch):
    def save(table, *rows):
        db.save_slice(con, table, list(rows[0]), [list(r.values()) for r in rows], S, ST, {})
    save("players", *[{"PERSON_ID": i, "PLAYER_FIRST_NAME": "Luka", "PLAYER_LAST_NAME": str(i), "TEAM_ID": 1,
                       "POSITION": "F-G", "HEIGHT": None, "WEIGHT": None, "TEAM_ABBREVIATION": "T1"} for i in (7, 8)])
    save("calc_player", *[{"PLAYER_ID": i, "PLAYER_NAME": f"Luka {i}", "TEAM_ID": 1, "TEAM_ABBREVIATION": "T1",
                           "TEAMS": "T1", "POSITION": "F-G", "MIN": 60, "GP": 2, "POSS": 1, "FG3M": 0, "FG3A": 0}
                          for i in (7, 8)])
    db.set_status(con, "team_games", S, ST, 1, 1)
    start(con, S, 7, PG=9)
    db.save_slices(con, [("injury_reports", ["REPORTED_AT"], [["2026-12-27T12:00:00+00:00"]], {"TEAM_ID": 1}),
                         ("injuries", ["PLAYER_NAME", "STATUS", "KIND", "REASON"],
                          [["Luka 7", "Out", "Injury/Illness", "Flu"]], {"TEAM_ID": 1})], S, "All")
    monkeypatch.setenv("NBA_DB", str(tmp_path / "t.sqlite"))
    client = TestClient(api.app)

    def get(path):
        return client.get(f"/api/{path}").json()
    assert [get(f"players/{i}")["position"] for i in (7, 8)] == ["PG", "F-G"]
    assert {r["id"]: r["position"] for r in get("players")["rows"]} == {7: "PG", 8: "F-G"}
    assert {r["id"]: r["position"] for r in get("search?q=luka")["players"]} == {7: "PG", 8: "F-G"}
    assert [r["position"] for r in get("teams/1/injuries")["rows"]] == ["PG"]
    assert [[r["id"] for r in get(f"players?position={p}")["rows"]] for p in "GFC"] == [[7, 8], [8], []]
