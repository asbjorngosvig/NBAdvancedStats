from datetime import date

import pytest
from fastapi.testclient import TestClient

from nbastats import api, db, depth, starters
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


def test_asks_only_for_finished_games_without_starters(con):
    source = Days(d26=lineup("b", 1) + lineup("b", 2) + lineup("c", 3) + lineup("c", 4),
                  d20=lineup("a", 1) + lineup("a", 2))
    assert fill(con, source) == 0 and source.asked == [26, 20]  # no preseason, and nothing in the future
    assert fill(con, source) == 0 and source.asked == [26, 20]
    assert starters.positions(con, S, 2) == {(g, 200 + i): i for g in "ab" for i in range(1, 6)}
    assert starters.missing(con, S) == {} and starters.positions(con, S, 9) == {}


@pytest.mark.parametrize("wrong", [
    lineup("c", 3), lineup("c", 3) + lineup("c", 4)[:4], lineup("c", 3) + [["c", 4, 1, p] for p in starters.POSITIONS],
    lineup("c", 3) + lineup("c", 4) + [["c", 4, 499, "PG"]]])
def test_incomplete_lineups_are_asked_for_again_until_the_game_is_old(con, wrong):
    source = Days(d26=lineup("b", 1) + lineup("b", 2) + wrong)  # and nothing for the 20th
    assert fill(con, source) == 0
    assert starters.missing(con, S) == {"2026-12-26": {"c": {3, 4}}}
    assert starters.positions(con, S, 3) == {}
    again = Days(d26=lineup("c", 3) + lineup("c", 4))
    assert fill(con, again) == 0 and again.asked == [26] and len(starters.positions(con, S, 3)) == 5


@pytest.mark.parametrize("answer", [None, []])
def test_nothing_is_given_up_when_no_file_can_be_used(con, answer):
    source = Days(d26=answer, d20=answer)
    assert fill(con, source) == 0 and list(starters.missing(con, S)) == ["2026-12-20", "2026-12-26"]


def test_a_game_that_was_given_up_can_be_asked_for_again(con):
    fill(con, Days(d26=lineup("b", 1) + lineup("b", 2)))
    assert "2026-12-20" not in starters.missing(con, S) and "2026-12-20" in starters.missing(con, S, given_up=True)
    source = Days(d20=lineup("a", 1) + lineup("a", 2))
    assert starters.fill(con, source, S, TODAY, lambda m: None, force=True) == 0 and source.asked == [26, 20]
    assert len(starters.positions(con, S, 1)) == 10


def test_a_failed_day_does_not_stop_the_others(con):
    source = Days(d26=SourceError("timeout"), d20=lineup("a", 1) + lineup("a", 2))
    assert fill(con, source) == 1
    assert list(starters.missing(con, S)) == ["2026-12-26"]


def test_stops_when_nobody_answers(con):
    db.save_slice(con, "schedule", ["GAME_ID", "GAME_DATE", "HOME_TEAM_ID", "AWAY_TEAM_ID", "STATUS", "GAME_TYPE"],
                  [[f"g{d}", f"2026-12-0{d}", 1, 2, "final", ST] for d in range(1, 7)], S, "All", {})
    source = Days(**{f"d{d}": SourceError("timeout") for d in range(1, 7)})
    assert fill(con, source) == 6 and source.asked == [6, 5, 4]


def test_roles_use_the_last_ten_games_of_each_player():
    games = [{"GAME_ID": n, "PLAYER_ID": 7, "MIN": 30 if n < 10 else 0} for n in range(12)]
    games += [{"GAME_ID": 50, "PLAYER_ID": 8, "MIN": None}]
    seven, eight = depth.roles(games, {(0, 7): 5, (1, 7): 5, (11, 7): 1}, {7: 2.0})
    # Two starts at center and a guess of 2 that counts as two starts: (5 + 5 + 2 * 2) / 4
    assert seven == {"id": 7, "games": 10, "starts": 2, "known": 2, "minutes": 30, "place": 3.5}
    assert eight == {"id": 8, "games": 1, "starts": 0, "known": 0, "minutes": 0, "place": 3}  # nothing is known


def player(id_, minutes, place, starts=0, games=10):
    return {"id": id_, "minutes": minutes, "place": place, "starts": starts, "known": games}


def ids(players):
    return [[p["id"] for p in place] for place in depth.chart(sorted(players, key=lambda p: -p["minutes"]))]


def test_starters_come_first_at_the_position_that_fits_all_five():
    starting = [player(1, 35, 1.6, 10), player(2, 34, 1.5, 10), player(3, 30, 3, 10), player(4, 28, 4, 10),
                player(5, 20, 5, 5)]
    bench = [player(6, 32, 1.4, 4), player(7, 15, 4.9), player(8, 10, 2.0), player(9, 9, 1.4)]
    # 2 is the smallest guard, so 1 plays beside them. 6 plays more than 5, but starts less than half of the games.
    assert ids(starting + bench) == [[2, 6, 9], [1, 8], [3], [4], [5, 7]]


def test_games_with_unknown_starters_do_not_count_against_a_starter():
    regular, spare = {**player(1, 20, 1, 3), "known": 4}, player(6, 30, 1.5, 4)  # three of four, and four of ten
    assert ids([regular, spare, *[player(n, 25, n, 10) for n in range(2, 6)]])[0] == [1, 6]


def test_fills_up_with_others_when_few_have_started():
    assert ids([player(1, 10, 1, 10), *[player(n, 30 - n, n) for n in range(2, 6)]]) == [[1], [2], [3], [4], [5]]
    assert ids([player(1, 10, 1.2, 10), player(2, 30, 4.8)]) == [[1], [], [], [], [2]]
    assert ids([]) == [[], [], [], [], []]


def test_api(con, tmp_path, monkeypatch):
    def save(table, season_type, *rows):
        db.save_slice(con, table, list(rows[0]), [list(r.values()) for r in rows], S, season_type, {})
    everyone = [*range(101, 107), 108]
    save("players", "Regular Season", *[
        {"PERSON_ID": i, "PLAYER_FIRST_NAME": "P", "PLAYER_LAST_NAME": str(i), "TEAM_ID": 1, "POSITION": "G",
         "TEAM_ABBREVIATION": "T1"} for i in everyone if i != 108])
    save("player_games", "Regular Season", *[
        {"GAME_ID": g, "GAME_DATE": "2026-12-20", "PLAYER_ID": i, "TEAM_ID": 1, "MIN": 130 - i} for g in "ab"
        for i in everyone], {"GAME_ID": "x", "GAME_DATE": "2026-11-01", "PLAYER_ID": 106, "TEAM_ID": 5, "MIN": 48})
    save("calc_player", "Regular Season", *[
        {"PLAYER_ID": i, "TEAM_ID": 1, "MIN": 60, "GP": 2, "POSS": 1, "FG3M": 0, "FG3A": 0,
         "BPM_POSITION": min(i - 100, 5)}
        for i in everyone])
    db.set_status(con, "team_games", S, "Regular Season", 1, 1)
    fill(con, Days(d20=lineup("a", 1) + lineup("a", 2), d26=lineup("b", 1) + lineup("b", 2)))
    db.save_slices(con, [("injury_reports", ["REPORTED_AT"], [["2026-12-27T12:00:00+00:00"]], {"TEAM_ID": 1}),
                         ("injuries", ["PLAYER_NAME", "STATUS", "KIND", "REASON"],
                          [["P 102", "Out", "Injury/Illness", "Flu"]], {"TEAM_ID": 1})], S, "All")
    monkeypatch.setenv("NBA_DB", str(tmp_path / "t.sqlite"))
    client = TestClient(api.app)
    rows = client.get("/api/teams/1/depth").json()["rows"]
    assert [(r["position"], [p["id"] for p in r["players"]]) for r in rows] == [
        ("PG", [101]), ("SG", [102]), ("SF", [103]), ("PF", [104]), ("C", [105, 106])]  # 108 has left the team
    assert rows[1]["players"] == [
        {"id": 102, "name": "P 102", "games": 2, "starts": 2, "minutes": 28.0, "status": "Out"}]
    assert rows[4]["players"][1]["minutes"] == 24.0  # without the game for another team
    assert client.get("/api/teams/2/depth").json()["rows"] == []
    # 105 starts at center, but looks like a guard in the box score. 106 never starts, and looks like a forward.
    with con:
        con.execute("UPDATE calc_player SET BPM_POSITION = CASE PLAYER_ID WHEN 105 THEN 2.5 ELSE 3.5 END")
        db.new_data_version(con)
    save("lineups_base", "Regular Season",
         {"TEAM_ID": 1, "GROUP_ID": "-105-101-106-", "GROUP_NAME": "E - A - F", "MIN": 9})
    assert [p["name"] for p in client.get("/api/teams/1/lineups").json()["rows"][0]["PLAYERS"]] == ["A", "F", "E"]
