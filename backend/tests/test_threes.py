"""Real 3P%: the numbers by hand, and what the API answers."""
import pytest
from fastapi.testclient import TestClient

from nbastats import api, career, db
from nbastats.calc.threes import real_percentage

S, ST = "2026-27", "Regular Season"


# --- The numbers ---

@pytest.mark.parametrize("made, attempted, earlier_made, earlier_attempted, league, expected", [
    # 90 of 200 now, 160 of 400 before, so 80 of 200, and 300 at 35%, so 105. That is 275 of 700.
    (90, 200, 160, 400, 0.35, 275 / 700),
    (50, 100, 0, 0, 0.35, 155 / 400),  # a rookie
    (0, 100, 0, 0, 0.35, 105 / 400),
    (1, 1, 80, 200, 0.35, 146 / 401),  # 1 and half of 200 is just enough
    (30, 99, 0, 0, 0.35, None), (1, 1, 60, 197, 0.35, None),  # 99 and 99.5 shots are not
    (0, 0, 500, 1000, 0.35, None),  # none this season
    (50, 100, 0, 0, None, None)])
def test_real_percentage_by_hand(made, attempted, earlier_made, earlier_attempted, league, expected):
    assert real_percentage(made, attempted, earlier_made, earlier_attempted, league) == (
        expected and pytest.approx(expected))


# --- From the database ---

def store(con, table, season, rows, season_type=ST):
    db.save_slice(con, table, list(rows[0]), [list(r.values()) for r in rows], season, season_type, {})


def player(id_, made, attempted, **more):
    return {"PLAYER_ID": id_, "PLAYER_NAME": f"P{id_}", "TEAM_ID": 1, "TEAM_ABBREVIATION": "T1", "TEAMS": "T1",
            "POSITION": "G", "GP": 41, "MIN": 1200, "FG3M": made, "FG3A": attempted,
            "FG3_PCT": made / attempted if attempted else None} | more


# Everybody's threes. The league: 100 of 300 in 2023-24, 50 of 100 in 2024-25, 150 of 400 in 2025-26 and 200 of 600 now.
SEASONS = {"2023-24": {1: (100, 300)}, "2024-25": {1: (10, 40), 2: (40, 60)}, "2025-26": {1: (110, 300), 3: (40, 100)},
           S: {1: (70, 200), 2: (30, 120), 4: (60, 150), 5: (0, 0), 6: (40, 130, "T1, T2")}}


@pytest.fixture
def con(tmp_path, monkeypatch):
    path = tmp_path / "t.sqlite"
    monkeypatch.setenv("NBA_DB", str(path))
    c = db.connect(path)
    for season, players in SEASONS.items():
        rows = [player(i, *shots[:2], TEAMS=shots[2] if len(shots) > 2 else "T1") for i, shots in players.items()]
        store(c, "calc_player", season, rows)
        store(c, "calc_team", season, [{"TEAM_ID": 1, "TEAM_NAME": "Team 1", "TEAM_ABBREVIATION": "T1", "GP": 41}])
        db.set_status(c, "calculated_stats", season, ST, 41, len(rows))
        if season != S:
            store(c, career.HISTORY, season, [{k: r[k] for k in ("PLAYER_ID", "GP", "FG3M", "FG3A")} for r in rows])
            db.set_status(c, career.HISTORY, season, ST, 41, len(rows))
    yield c
    c.close()


@pytest.fixture
def get(con):
    client = TestClient(api.app)

    def get(url, status=200, /, **params):
        response = client.get("/api" + url, params=params)
        assert response.status_code == status, response.text
        return response.json()
    return get


def real(get, **params):
    return {r["id"]: r["REAL_3P_PCT"] for r in get("/players", columns="REAL_3P_PCT", **params)["rows"]}


LEAGUE = 350 / 1000  # this season and the one before


def test_everyone_this_season(get):
    assert real(get) == {
        1: pytest.approx((70 + 220 / 2 + 300 * LEAGUE) / (200 + 640 / 2 + 300)),
        2: pytest.approx((30 + 40 / 2 + 300 * LEAGUE) / (120 + 60 / 2 + 300)),  # did not play last season
        4: pytest.approx((60 + 300 * LEAGUE) / (150 + 300)),
        5: None,
        6: pytest.approx((40 + 300 * LEAGUE) / (130 + 300))}


def test_an_earlier_season_only_uses_what_was_known_then(get):
    league = 200 / 500  # 2024-25 and 2025-26
    assert real(get, season="2025-26") == {
        1: pytest.approx((110 + 110 / 2 + 300 * league) / (300 + 340 / 2 + 300)),
        3: pytest.approx((40 + 300 * league) / (100 + 300))}
    assert real(get, season="2023-24") == {1: pytest.approx((100 + 300 / 3) / 600)}  # nothing is known from before


def test_without_earlier_seasons(get, con):
    with con:
        con.execute("DROP TABLE player_history")
        con.execute("DELETE FROM dataset_status WHERE dataset = 'player_history'")
        db.new_data_version(con)
    assert real(get)[1] == pytest.approx((70 + 300 / 3) / 500)


def test_new_shots_and_new_history_count_at_once(get, con):
    before = real(get)
    with con:
        con.execute("UPDATE calc_player SET FG3M = 80 WHERE PLAYER_ID = 1 AND SEASON = ?", (S,))
        db.new_data_version(con)
    after = real(get)
    assert after[1] > before[1] and after[4] > before[4]  # the league average rose too
    store(con, career.HISTORY, "2022-23", [{"PLAYER_ID": 1, "GP": 41, "FG3M": 0, "FG3A": 100}])
    assert real(get)[1] < after[1]


def test_ranks_need_attempts_and_not_makes(get, con):
    """230 attempts in 82 games are 115 in 41. Player 2 is just above it, and hits few."""
    stats = {i: get(f"/players/{i}")["stats"] for i in (1, 2, 4, 5, 6)}
    ranks = {i: s["REAL_3P_PCT"]["rank"] for i, s in stats.items()}
    assert ranks == {4: 1, 1: 2, 2: 3, 6: 4, 5: None}
    assert (stats[4]["REAL_3P_PCT"]["percentile"], stats[2]["REAL_3P_PCT"]["percentile"]) == (100, 33.3)
    assert stats[2]["FG3_PCT"]["rank"] is None  # 30 makes are fewer than 41
    with con:
        con.execute("UPDATE calc_player SET FG3A = 114 WHERE PLAYER_ID = 2 AND SEASON = ?", (S,))
        db.new_data_version(con)
    few = get("/players/2")["stats"]["REAL_3P_PCT"]
    assert few["value"] and few["rank"] is None


def test_those_with_few_minutes_get_their_place_among_the_others(get, con):
    with con:
        con.execute("UPDATE calc_player SET MIN = 300 WHERE PLAYER_ID IN (4, 5) AND SEASON = ?", (S,))
        db.new_data_version(con)
    entry = get("/players/4")["stats"]["REAL_3P_PCT"]
    assert (entry["rank"], entry["would_be"]) == (None, 100)
    assert "would_be" not in get("/players/5")["stats"]["REAL_3P_PCT"]


def test_early_in_a_season_the_column_exists_before_anyone_has_a_value(get, con):
    with con:
        con.execute("UPDATE calc_player SET FG3M = 1, FG3A = 3 WHERE SEASON = ?", (S,))
        con.execute("DELETE FROM player_history")
        db.new_data_version(con)
    assert set(real(get, percentiles=True, sort="REAL_3P_PCT").values()) == {None}
    assert get("/players/1")["stats"]["REAL_3P_PCT"]["value"] is None


def test_only_for_players_in_whole_regular_seasons(get, con):
    store(con, "calc_player_last_10", S, [player(1, 5, 10)])
    store(con, "calc_team_last_10", S, [{"TEAM_ID": 1, "TEAM_NAME": "x", "TEAM_ABBREVIATION": "T1", "GP": 10}])
    store(con, "calc_player", S, [player(1, 50, 200)], "Playoffs")
    db.set_status(con, "calculated_stats", S, "Playoffs", 5, 1)
    get("/players", 422, columns="REAL_3P_PCT", last_10=True)
    get("/players", 422, columns="REAL_3P_PCT", season_type="Playoffs")
    get("/teams", 422, columns="REAL_3P_PCT")
    # Nor is it stored for every season, which the careers beside each other need.
    get("/careers", 422, ids="1", columns="REAL_3P_PCT")
    assert get("/careers", ids="1", columns="FG3M")["players"]
