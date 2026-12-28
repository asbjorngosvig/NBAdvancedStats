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


GUARD, CENTER = depth.misfits(1, 0.1), depth.misfits(5, 0.1)


@pytest.mark.parametrize(("player", "guess", "expected"), [
    ({"POSITION": "G", "HEIGHT": "6-1", "WEIGHT": "180"}, 1, 0.45 * 1.6 + 0.25 + 0.1 + 0.2),
    ({"POSITION": "C", "HEIGHT": "7-1", "WEIGHT": "248"}, 5, 5),  # 1 + 12 / 3 and 1 + 68 / 17
    ({"POSITION": "F", "HEIGHT": "6-7", "WEIGHT": None}, 2, 0.45 * 3.4 + 0.35 * 3 + 0.2 * 2),  # the height instead
    ({"POSITION": "F", "HEIGHT": "", "WEIGHT": ""}, None, 3.4), ({"POSITION": None, "HEIGHT": None}, None, 3),
    ({}, 4, 4)])
def test_the_size_of_a_player(player, guess, expected):
    assert depth.size(player, guess) == pytest.approx(expected)


def test_who_has_the_ball():
    assert depth.ball({"MIN": 30, "GP": 10, "TIME_OF_POSS": 6}) == 0.2
    assert depth.ball({"MIN": 30, "GP": 10, "TIME_OF_POSS": 12}) == 0.25  # no more than that
    for unknown in (None, {"MIN": 0, "GP": 3, "TIME_OF_POSS": 0}, {"MIN": 5, "GP": 9, "TIME_OF_POSS": 1},
                    {"MIN": 30, "GP": 9, "TIME_OF_POSS": None}):
        assert depth.ball(unknown) == 0.1


def test_the_big_player_with_the_ball_is_the_point_guard():
    fits = {n: depth.misfits(n, 0.1) for n in range(1, 6)}
    assert depth.line_up([4, 2, 5, 1, 3], fits) == [1, 2, 3, 4, 5]
    # 3 has the ball 20% of the time, worth 35 * (0.2 - 0.1) = 3.5. 1 and 2 move up, which costs 1 each, and 3 pays 4.
    assert depth.line_up([4, 2, 5, 1, 3], {**fits, 3: depth.misfits(3, 0.2)}) == [1, 2, 3, 4, 5]
    assert depth.line_up([4, 2, 5, 1, 3], {**fits, 3: depth.misfits(3, 0.3)}) == [3, 1, 2, 4, 5]  # 7 is more than 6
    assert depth.line_up([4, 2, 9, 1, 5], fits) == [1, 2, 9, 4, 5]  # nothing is known about 9


def test_minutes_come_from_lineups_starts_and_size():
    fits = {n: depth.misfits(n, 0.1) for n in range(1, 6)} | {6: CENTER}
    at = depth.minutes_at([([1, 2, 3, 4, 5], 20), ([1, 2, 3, 5, 6], 10), ([1, 2, 3], 99)],
                          {("g", 5): 5, ("h", 5): 5}, fits)
    assert at[1] == [60, 0, 0, 0, 0]  # 20 + 10, and 30 for the size
    assert at[5][3] + at[6][3] == 10 and at[5][4] + at[6][4] == 140  # two centers: one is a forward for 10 minutes
    assert sum(at[5]) == 20 + 10 + 30 + 2 * 25 and sum(at[6]) == 10 + 30


def test_roles_use_the_last_ten_games_of_each_player():
    games = [{"GAME_ID": n, "PLAYER_ID": 7, "MIN": 30 if n < 10 else 0} for n in range(12)]
    games += [{"GAME_ID": 50, "PLAYER_ID": 8, "MIN": None}]
    seven, eight = depth.roles(games, {(0, 7): 5, (1, 7): 5, (11, 7): 1}, {7: [0, 0, 0, 25, 75]})
    assert seven == {"id": 7, "games": 10, "starts": 2, "known": 2, "minutes": 30, "shares": [0, 0, 0, 0.25, 0.75]}
    assert eight == {"id": 8, "games": 1, "starts": 0, "known": 0, "minutes": 0, "shares": [0, 0, 1, 0, 0]}  # not known


def player(id_, minutes, *at, starts=0, games=10):
    """`at` is the positions from 1 to 5 with equal time at each."""
    return {"id": id_, "minutes": minutes, "shares": [(n in at) / len(at) for n in range(1, 6)], "starts": starts,
            "known": games, "games": games}


def ids(players):
    return [[p["id"] for p in place] for place in depth.chart(sorted(players, key=lambda p: -p["minutes"]))]


def five(*but):
    return [player(n, 25, n, starts=10) for n in range(1, 6) if n not in but]


def test_a_player_can_be_listed_at_two_positions():
    sexton = player(6, 20, 1, 2)
    assert ids([*five(), sexton, player(7, 15, 2), player(8, 5, 1)]) == [[1, 6, 8], [2, 7, 6], [3], [4], [5]]


def test_no_guard_starts_at_center_when_the_center_is_gone():
    third_guard = player(6, 30, 1, 2, starts=10)
    assert ids([*five(5), third_guard, player(7, 12, 5)])[4] == [7]


def test_a_starter_moves_to_make_room_for_another():
    star = player(6, 36, 3, 4, starts=10)
    assert [p[0] for p in ids([*five(3), star])] == [1, 2, 6, 4, 5]
    assert [p[0] for p in ids([*five(4), star])] == [1, 2, 3, 6, 5]


def test_starters_go_before_others_with_more_minutes():
    assert ids([*five(), player(6, 32, 1, starts=4)])[0] == [1, 6]  # starts less than half of the games
    unknown = {**player(1, 25, 1, starts=3), "known": 4}  # three of four, the starters of the others are not known
    assert ids([*five(1), unknown, player(6, 30, 1, starts=4)])[0] == [1, 6]
    hurt = player(6, 34, 1, starts=4, games=4)  # since the first weeks, and keeps the place
    assert ids([*five(1), player(1, 26, 1, starts=10), hurt])[0] == [6, 1]


def test_the_one_who_plays_the_position_goes_before_one_who_seldom_does():
    seldom = {**player(6, 30, 1, starts=10), "shares": [0.8, 0.2, 0, 0, 0]}
    assert [p[0] for p in ids([*five(2), seldom, player(7, 26, 2, starts=10)])] == [6, 7, 3, 4, 5]
    assert [p[0] for p in ids([*five(2), seldom, player(7, 19, 2, starts=10)])] == [1, 6, 3, 4, 5]


def test_a_team_without_five_players_has_no_starters_but_everyone_is_listed():
    assert ids([player(1, 10, 1, starts=10), player(2, 30, 5)]) == [[1], [], [], [], [2]]
    assert ids([]) == [[], [], [], [], []]


def test_api(con, tmp_path, monkeypatch):
    def save(table, season_type, *rows):
        db.save_slice(con, table, list(rows[0]), [list(r.values()) for r in rows], S, season_type, {})
    everyone = [*range(101, 107), 108]
    listed = {101: ("G", "6-1"), 102: ("G-F", "6-4"), 103: ("F-G", "6-7"), 104: ("F", "6-10"), 105: ("C", "7-1"),
              106: ("F-C", "7-1")}
    save("players", "Regular Season", *[
        {"PERSON_ID": i, "PLAYER_FIRST_NAME": "P", "PLAYER_LAST_NAME": str(i), "TEAM_ID": 1, "POSITION": position,
         "HEIGHT": height, "WEIGHT": None, "TEAM_ABBREVIATION": "T1"} for i, (position, height) in listed.items()])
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
    # 106 is a center alone, but the forward beside 105, who is bigger. The minutes there put them at both positions.
    save("lineups_base", "Regular Season",
         {"TEAM_ID": 1, "GROUP_ID": "-105-101-106-103-102-", "GROUP_NAME": "E - A - F - C - B", "MIN": 40},
         {"TEAM_ID": 1, "GROUP_ID": "-105-101-", "GROUP_NAME": "E - A - F", "MIN": 9})
    with con:
        db.new_data_version(con)
    first, broken = client.get("/api/teams/1/lineups").json()["rows"]
    assert [p["name"] for p in first["PLAYERS"]] == ["A", "B", "C", "F", "E"]
    assert broken["PLAYERS"] == [{"id": None, "name": n} for n in "EAF"]
    rows = client.get("/api/teams/1/depth").json()["rows"]
    assert [[p["id"] for p in r["players"]] for r in rows] == [[101], [102], [103], [104, 106], [105, 106]]
