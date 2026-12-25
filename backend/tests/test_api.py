import sqlite3

import pytest
from calc_league import make_league, round_robin
from fastapi.testclient import TestClient

from nbastats import api, calculate, db

S, ST = "2026-27", "Regular Season"


def save(con, table, rows, season=S, const=None):
    db.save_slice(con, table, list(rows[0]), [list(r.values()) for r in rows], season, ST, const or {})


@pytest.fixture
def con(tmp_path, monkeypatch):
    """Four teams with eight players each, 30 games, calculated by the real code."""
    path = tmp_path / "t.sqlite"
    monkeypatch.setenv("NBA_DB", str(path))
    con = db.connect()
    team_games, player_games, positions = make_league(round_robin())
    player_games.loc[player_games.PLAYER_ID == 108, "MIN"] = 1  # not enough to be ranked
    save(con, "team_games", team_games.to_dict("records"))
    save(con, "player_games", player_games.to_dict("records"))
    names = {101: ("Nikola", "Jokić"), 102: ("Luka", "Dončić"), 201: ("Royce", "O'Neale"), 999: ("Rookie", "Jones")}
    save(con, "players", [
        {"PERSON_ID": i, "PLAYER_FIRST_NAME": names.get(i, ("P", ""))[0],
         "PLAYER_LAST_NAME": names.get(i, ("", str(i)))[1],
         "TEAM_ID": i // 100, "TEAM_ABBREVIATION": f"T{i // 100}", "POSITION": positions.get(i, "G"),
         "JERSEY_NUMBER": "15", "HEIGHT": "6-11", "WEIGHT": "284", "COLLEGE": None, "COUNTRY": "Serbia",
         "DRAFT_YEAR": 2014, "DRAFT_ROUND": 2, "DRAFT_NUMBER": 41} for i in [*positions.index, 999]])
    save(con, "standings", [{"TEAMID": t, "CONFERENCE": "West", "DIVISION": "Pacific", "PLAYOFFRANK": t,
                             "RECORD": "9-6", "HOME": "5-2", "ROAD": "4-4", "L10": "6-4", "STRCURRENTSTREAK": "W 2",
                             "CONFERENCEGAMESBACK": 1.5} for t in (1, 2, 3)])
    save(con, "player_hustle", [{"PLAYER_ID": p, "PLAYER_NAME": f"P{p}", "TEAM_ID": 1, "DEFLECTIONS": d, "NOTE": "x"}
                                for p, d in ((101, 3.0), (102, 1.0), (103, 3.0), (104, None), (108, 9.0))])
    assert calculate.run(con, S, ST, lambda m: None)
    db.set_status(con, "team_games", S, ST, 30, 60)
    yield con
    con.close()


@pytest.fixture
def get(con):
    client = TestClient(api.app)

    def get(url, status=200, **params):
        response = client.get("/api" + url, params=params)
        assert response.status_code == status, response.text
        return response.json()
    return get


def test_status(get, con):
    db.set_status(con, "team_hustle", S, ST, error="secret path C:/x")
    result = get("/status")
    assert len(result["seasons"]) == 1 and result["seasons"][0]["updated_at"]
    assert {"season": S, "season_type": ST, "games": 30, "failed_datasets": 1}.items() <= result["seasons"][0].items()
    assert "secret" not in str(result)


@pytest.mark.parametrize("q, expected", [("jokic", [101]), ("Jokić", [101]), ("DONCIC lu", [102]), ("oneale", [201]),
                                         ("okic", []), ("%", []), ("nikola doncic", []), ("rookie", [999])])
def test_search(get, q, expected):
    assert [p["id"] for p in get("/search", q=q)["players"]] == expected


def test_search_puts_the_most_used_players_first_and_finds_teams(get):
    assert [p["id"] for p in get("/search", q="p 1", limit=3)["players"]] == [105, 103, 104]
    assert [t["id"] for t in get("/search", q="team 2")["teams"]] == [2]


def test_groups(get):
    result = get("/groups")
    stats = {s["stat"]: s["lower_is_better"] for s in result["players"]["calculated"]}
    assert stats["PTS_PG"] is False and stats["TOV_PG"] is True
    assert not {"PLAYER_ID", "PLAYER_NAME", "TEAM_ID", "SEASON"} & set(stats)
    assert [s["stat"] for s in result["players"]["hustle"]] == ["DEFLECTIONS"]
    assert result["teams"]["shot_zones"] == []  # not downloaded


@pytest.mark.parametrize("column, lower", [
    ("PTS_PG", False), ("DRTG", True), ("TOV_PER36", True), ("OPP_PTS_PG", True), ("OPP_TOV_PG", False),
    ("OPP_TOV_PCT", False), ("DRIVE_TOV", True), ("PTS_OFF_TOV", False), ("OPP_PTS_OFF_TOV", True), ("BPM", False)])
def test_direction(column, lower):
    assert api.lower_is_better(column) is lower


def test_leaderboard(get, con):
    rows = get("/players", sort="PTS_PG", columns="PTS_PG,GP", limit=5)["rows"]
    expected = con.execute("SELECT PLAYER_ID FROM calc_player ORDER BY PTS_PG DESC LIMIT 5").fetchall()
    assert [r["id"] for r in rows] == [r[0] for r in expected]
    assert set(rows[0]) == {"id", "name", "team_id", "team", "position", "PTS_PG", "GP"}
    best = [r["DRTG"] for r in get("/teams", sort="DRTG")["rows"]]
    assert best == sorted(best)
    assert [r["DRTG"] for r in get("/teams", sort="DRTG", order="desc")["rows"]] == best[::-1]
    second = get("/players", sort="PTS_PG", columns="PTS_PG", limit=2, offset=2)
    assert [r["id"] for r in second["rows"]] == [r["id"] for r in rows[2:4]] and second["total"] == 32


def test_missing_values_come_last_in_both_directions(get):
    for order in ("asc", "desc"):
        assert get("/players", group="hustle", sort="DEFLECTIONS", order=order)["rows"][-1]["id"] == 104


def test_filters(get):
    assert {r["team"] for r in get("/players", team_id=2)["rows"]} == {"T2"}
    assert {r["id"] % 100 for r in get("/players", position="C")["rows"]} == {6, 7, 8}  # F-C counts as both
    assert 108 not in [r["id"] for r in get("/players", min_minutes=100)["rows"]]
    assert get("/players", min_games=16)["rows"] == []
    assert 108 not in [r["id"] for r in get("/players", qualified=True)["rows"]]
    hustle = get("/players", group="hustle", sort="DEFLECTIONS", qualified=True)["rows"]
    assert [r["id"] for r in hustle][:2] == [101, 103]


def test_shooting_needs_enough_made_shots(get, con):
    # 15 games: 82 threes in 82 games is one per game.
    with con:
        con.execute("UPDATE calc_player SET FG3M = 14 WHERE PLAYER_ID = 101")
        con.execute("UPDATE calc_player SET FG3M = 15 WHERE PLAYER_ID = 102")
    ids = [r["id"] for r in get("/players", sort="FG3_PCT", qualified=True)["rows"]]
    assert 101 not in ids and 102 in ids
    stats = get("/players/101")["stats"]
    assert stats["FG3_PCT"]["rank"] is None and stats["FG3_PCT"]["value"] and stats["PTS_PG"]["rank"]


def test_ranks_ties_and_percentiles(get):
    def deflections(player):
        return get(f"/players/{player}/stats/hustle")["stats"]["DEFLECTIONS"]
    # Of the ranked players two share first place; 108 leads but has hardly played.
    assert deflections(101) == deflections(103) == {"value": 3.0, "rank": 1, "of": 3, "percentile": 100.0}
    assert deflections(102) == {"value": 1.0, "rank": 3, "of": 3, "percentile": 0.0}
    assert deflections(108) == {"value": 9.0, "rank": None, "of": 3, "percentile": None}
    assert deflections(104)["rank"] is None


def test_team_page(get, con):
    result = get("/teams/1")
    assert result["name"] == "Team 1" and result["standing"]["record"] == "9-6"
    ratings = [r[0] for r in con.execute("SELECT DRTG FROM calc_team ORDER BY DRTG")]
    assert ratings[result["stats"]["DRTG"]["rank"] - 1] == result["stats"]["DRTG"]["value"]
    assert get("/teams/4")["standing"] is None


def test_player_page(get):
    result = get("/players/101")
    assert (result["name"], result["team"], result["draft"]["pick"], result["qualified"]) == ("P101", "T1", 41, True)
    assert result["stats"]["PER"]["of"] == 31
    assert not get("/players/108")["qualified"]
    rookie = get("/players/999")
    assert rookie["name"] == "Rookie Jones" and rookie["stats"] == {} and not rookie["qualified"]


def test_compare(get):
    result = get("/compare/players", ids="102,101")
    assert [r["id"] for r in result["rows"]] == [102, 101]
    assert result["rows"][1]["stats"] == get("/players/101")["stats"]
    assert len(get("/compare/teams", ids="1,2,3")["rows"]) == 3


def test_game_log_is_newest_first(get):
    for url in ("/teams/1/games", "/players/101/games"):
        dates = [g["GAME_DATE"] for g in get(url)["rows"]]
        assert len(dates) == 15 and dates == sorted(dates, reverse=True)


def test_lineups(get, con):
    base = [{"GROUP_ID": g, "GROUP_NAME": "x", "GP": 1, "MIN": m}
            for g, m in (("-1-2-", 10), ("-3-4-", 30), ("-5-6-", 20))]
    save(con, "lineups_base", base, const={"TEAM_ID": 1})
    save(con, "lineups_advanced", [{"GROUP_ID": "-3-4-", "MIN": 999, "NET_RATING": 5.0}], const={"TEAM_ID": 1})
    result = get("/teams/1/lineups", min_minutes=15, limit=1)
    assert result["total"] == 2 and len(result["rows"]) == 1
    row = result["rows"][0]
    assert (row["PLAYER_IDS"], row["MIN"], row["NET_RATING"]) == ([3, 4], 30, 5.0)


def test_on_off(get, con):
    def rows(net, minutes):
        return [{"TEAM_ABBREVIATION": "T1", "VS_PLAYER_ID": p, "VS_PLAYER_NAME": name, "GP": 15, "MIN": minutes,
                 "OFF_RATING": 110.0, "DEF_RATING": 100.0, "NET_RATING": net}
                for p, name in ((101, "Jokić, Nikola"), (102, "Nene"))]
    save(con, "player_on_off", rows(5.3, 400), const={"TEAM_ID": 1, "COURT_STATUS": "On"})
    save(con, "player_on_off", rows(-11.3, 100)[:1], const={"TEAM_ID": 1, "COURT_STATUS": "Off"})
    first, second = get("/teams/1/on-off")["rows"]
    assert (first["name"], first["net_difference"], first["on"]["MIN"]) == ("Nikola Jokić", 16.6, 400)
    assert (second["name"], second["off"], second["net_difference"]) == ("Nene", None, None)
    assert get("/players/101/on-off")["rows"] == [first]


def test_shot_defense_has_the_same_columns_for_every_distance(get, con):
    shared = {"CLOSE_DEF_PERSON_ID": 101, "GP": 5, "FREQ": 1.0}
    save(con, "player_shot_defense", [{**shared, "D_FGM": 7, "D_FGA": 14, "D_FG_PCT": 0.5, "NORMAL_FG_PCT": 0.45,
                                       "PCT_PLUSMINUS": 0.05}], const={"DEFENSE_CATEGORY": "Overall"})
    save(con, "player_shot_defense", [{**shared, "FGM_LT_06": 0, "FGA_LT_06": 2, "LT_06_PCT": 0.0, "NS_LT_06_PCT": 0.6,
                                       "PLUSMINUS": -0.6}], const={"DEFENSE_CATEGORY": "Less Than 6Ft"})
    rows = {r["DEFENSE_CATEGORY"]: [r[c] for c in ("FGM", "FGA", "FG_PCT", "NORMAL_FG_PCT", "DIFFERENCE")]
            for r in get("/players/101/shot-defense")["rows"]}
    assert rows == {"Overall": [7, 14, 0.5, 0.45, 0.05], "Less Than 6Ft": [0, 2, 0.0, 0.6, -0.6]}


def test_play_types(get, con):
    save(con, "team_play_types", [{"TEAM_ID": 1, "PPP": 1.1}, {"TEAM_ID": 2, "PPP": 0.9}],
         const={"PLAY_TYPE": "Cut", "TYPE_GROUPING": "offensive"})
    assert [(r["PLAY_TYPE"], r["PPP"]) for r in get("/teams/1/play-types")["rows"]] == [("Cut", 1.1)]
    assert get("/players/101/play-types")["rows"] == []


def test_latest_season_is_the_default(get, con):
    save(con, "calc_team", [{"TEAM_ID": 1, "TEAM_NAME": "Old", "TEAM_ABBREVIATION": "OLD", "PTS": 1}], season="2025-26")
    db.set_status(con, "team_games", "2025-26", ST, 1, 1)
    assert get("/teams")["season"] == S and get("/teams")["total"] == 4
    assert [t["name"] for t in get("/teams", season="2025-26")["rows"]] == ["Old"]


@pytest.mark.parametrize("url, params, status", [
    ("/teams/77", {}, 404), ("/players/77", {}, 404), ("/teams/1/stats/nope", {}, 404),
    ("/teams/1/stats/hustle", {}, 404),
    ("/teams", {"season": "1999-00"}, 404), ("/teams", {"season_type": "Playoffs"}, 404), ("/referees", {}, 422),
    ("/players", {"sort": "PTS; DROP TABLE players"}, 422), ("/players", {"columns": "PLAYER_NAME"}, 422),
    ("/players/99999999999999999999", {}, 422), ("/teams", {"season": "x"}, 422), ("/players", {"limit": 0}, 422),
    ("/search", {"q": ""}, 422), ("/compare/players", {"ids": "101"}, 422),
    ("/compare/players", {"ids": "101,101"}, 422),
    ("/compare/players", {"ids": "101,x"}, 422), ("/compare/players", {"ids": "101,77"}, 404),
    ("/compare/players", {"ids": ",".join(map(str, range(101, 112)))}, 422)])
def test_bad_requests(get, url, params, status):
    assert get(url, status, **params)["detail"]


def test_database_problems_give_a_clean_error(monkeypatch, tmp_path, capsys):
    monkeypatch.setenv("NBA_DB", str(tmp_path / "missing.sqlite"))
    response = TestClient(api.app).get("/api/teams")
    assert response.status_code == 503 and "sqlite" not in response.text and "Cache-Control" not in response.headers
    assert not (tmp_path / "missing.sqlite").exists()


def test_empty_database(monkeypatch, tmp_path):
    monkeypatch.setenv("NBA_DB", str(tmp_path / "empty.sqlite"))
    db.connect().close()
    client = TestClient(api.app)
    assert client.get("/api/status").json() == {"seasons": []}
    assert client.get("/api/teams").status_code == 404


def test_api_connection_cannot_write(con):
    reader = db.connect_readonly()
    with pytest.raises(sqlite3.OperationalError, match="readonly"):
        reader.execute("DELETE FROM calc_team")
    reader.close()


def test_one_request_sees_one_version_of_the_data(con):
    reader = db.connect_readonly()
    count = "SELECT COUNT(*) FROM calc_team"
    assert reader.execute(count).fetchone()[0] == 4
    with con:
        con.execute("DELETE FROM calc_team")
    assert reader.execute(count).fetchone()[0] == 4
    reader.close()


def test_answers_can_be_cached(con):
    assert "max-age" in TestClient(api.app).get("/api/teams").headers["Cache-Control"]
