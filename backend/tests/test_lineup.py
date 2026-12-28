import pytest
from fastapi.testclient import TestClient

from nbastats import api, db, lineup

S, ST = "2026-27", "Regular Season"


@pytest.mark.parametrize(("player", "guess", "expected"), [
    ({"POSITION": "G", "HEIGHT": "6-1", "WEIGHT": "180"}, 1, 0.45 * 1.6 + 0.25 + 0.1 + 0.2),
    ({"POSITION": "C", "HEIGHT": "7-1", "WEIGHT": "248"}, 5, 5),  # 1 + 12 / 3 and 1 + 68 / 17
    ({"POSITION": "F", "HEIGHT": "6-7", "WEIGHT": None}, 2, 0.45 * 3.4 + 0.35 * 3 + 0.2 * 2),  # the height instead
    ({"POSITION": "F", "HEIGHT": "", "WEIGHT": ""}, None, 3.4), ({"POSITION": None, "HEIGHT": None}, None, 3),
    ({}, 4, 4)])
def test_the_size_of_a_player(player, guess, expected):
    assert lineup.size(player, guess) == pytest.approx(expected)


def test_who_has_the_ball():
    assert lineup.ball({"MIN": 30, "GP": 10, "TIME_OF_POSS": 6}) == 0.2
    assert lineup.ball({"MIN": 30, "GP": 10, "TIME_OF_POSS": 12}) == 0.25  # no more than that
    for unknown in (None, {"MIN": 0, "GP": 3, "TIME_OF_POSS": 0}, {"MIN": 5, "GP": 9, "TIME_OF_POSS": 1},
                    {"MIN": 30, "GP": 9, "TIME_OF_POSS": None}):
        assert lineup.ball(unknown) == 0.1


def test_the_big_player_with_the_ball_is_the_point_guard():
    fits = {n: lineup.misfits(n, 0.1) for n in range(1, 6)}
    assert lineup.line_up([4, 2, 5, 1, 3], fits) == [1, 2, 3, 4, 5]
    # 3 has the ball 20% of the time, worth 35 * (0.2 - 0.1) = 3.5. 1 and 2 move up, which costs 1 each, and 3 pays 4.
    assert lineup.line_up([4, 2, 5, 1, 3], {**fits, 3: lineup.misfits(3, 0.2)}) == [1, 2, 3, 4, 5]
    assert lineup.line_up([4, 2, 5, 1, 3], {**fits, 3: lineup.misfits(3, 0.3)}) == [3, 1, 2, 4, 5]  # 7 is more than 6
    assert lineup.line_up([4, 2, 9, 1, 5], fits) == [1, 2, 9, 4, 5]  # nothing is known about 9


def test_api(tmp_path, monkeypatch):
    con = db.connect(tmp_path / "t.sqlite")

    def save(table, *rows):
        db.save_slice(con, table, list(rows[0]), [list(r.values()) for r in rows], S, ST, {})
    listed = {101: ("G", "6-1"), 102: ("G-F", "6-4"), 103: ("F-G", "6-7"), 104: ("F", "6-10"), 105: ("C", "7-1"),
              106: ("F-C", "7-1")}
    save("players", *[
        {"PERSON_ID": i, "PLAYER_FIRST_NAME": "P", "PLAYER_LAST_NAME": str(i), "TEAM_ID": 1, "POSITION": position,
         "HEIGHT": height, "WEIGHT": None, "TEAM_ABBREVIATION": "T1"} for i, (position, height) in listed.items()])
    save("calc_player", *[
        {"PLAYER_ID": i, "TEAM_ID": 1, "MIN": 60, "GP": 2, "POSS": 1, "FG3M": 0, "FG3A": 0,
         "BPM_POSITION": min(i - 100, 5)} for i in listed])
    db.set_status(con, "team_games", S, ST, 1, 1)
    # 106 is a center alone, but the forward beside 105, who is bigger.
    save("lineups_base",
         {"TEAM_ID": 1, "GROUP_ID": "-105-101-106-103-102-", "GROUP_NAME": "E - A - F - C - B", "MIN": 40},
         {"TEAM_ID": 1, "GROUP_ID": "-105-101-", "GROUP_NAME": "E - A - F", "MIN": 9})
    con.close()
    monkeypatch.setenv("NBA_DB", str(tmp_path / "t.sqlite"))
    client = TestClient(api.app)
    first, broken = client.get("/api/teams/1/lineups").json()["rows"]
    assert [p["name"] for p in first["PLAYERS"]] == ["A", "B", "C", "F", "E"]
    assert broken["PLAYERS"] == [{"id": None, "name": n} for n in "EAF"]
    assert client.get("/api/teams/1/depth").status_code == 404  # there are no depth charts anymore
