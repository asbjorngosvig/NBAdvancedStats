"""Check public leaderboards against the sortable tables on the same fake seasons."""
import json
import shutil
from contextlib import closing

import demo
import pytest
from fastapi.testclient import TestClient

from nbastats import api, db

CATALOG = json.loads((demo.ROOT / "frontend/src/lib/leaderboards.json").read_text(encoding="utf-8"))
SHARES = {"FG_PCT", "FG3_PCT", "FT_PCT", "TS_PCT", "EFG_PCT"}


@pytest.fixture(scope="module")
def league(tmp_path_factory):
    path = tmp_path_factory.mktemp("leaderboards") / "demo.sqlite"
    with closing(db.connect(path)) as con:
        demo.fill(con)
    return path


@pytest.fixture
def get(league, monkeypatch):
    monkeypatch.setenv("NBA_DB", str(league))
    client = TestClient(api.app)

    def request(path, **params):
        response = client.get(f"/api/{path}", params=params)
        assert response.status_code == 200, response.text
        return response.json()

    return request


def test_catalog_matches_calculated_tables(get):
    assert len(CATALOG) == 50
    assert {m["kind"] for m in CATALOG} == {"players", "teams"}
    assert len({(m["kind"], m["metric"]) for m in CATALOG}) == len(CATALOG)
    assert len({(m["kind"], m["stat"]) for m in CATALOG}) == len(CATALOG)
    for kind in ("players", "teams"):
        metrics = [m for m in CATALOG if m["kind"] == kind]
        for season in (demo.SEASON, "2024-25"):
            rows = get(kind, season=season)["rows"]
            for m in metrics:
                stat = m["stat"]
                assert m["metric"] and m["label"].strip()
                assert any(row[stat] is not None for row in rows), (season, kind, stat)
                if stat.endswith("_PCT"):
                    assert m["format"] == ("share" if stat in SHARES else "percent")
                else:
                    assert m["format"] == ("three" if stat == "WS_PER48" else "one")


def display(stat, value):
    if stat in SHARES:
        return f"{value:.1%}"
    if stat.endswith("_PCT"):
        return f"{value:.1f}%"
    return f"{value:.3f}" if stat == "WS_PER48" else f"{value:.1f}"


@pytest.mark.parametrize("season", [demo.SEASON, "2024-25"])
@pytest.mark.parametrize("kind,metric,stat", [
    ("players", "points", "PTS_PG"),
    ("players", "true-shooting-percentage", "TS_PCT"),
    ("players", "three-point-percentage", "FG3_PCT"),
    ("players", "usage-rate", "USG_PCT"),
    ("players", "win-shares-per-48", "WS_PER48"),
    ("players", "bpm", "BPM"),
    ("teams", "points", "PTS_PG"),
    ("teams", "defensive-rating", "DRTG"),
    ("teams", "turnover-percentage", "TOV_PCT"),
    ("teams", "effective-field-goal-percentage", "EFG_PCT"),
])
def test_leaders_match_qualified_table(get, kind, metric, stat, season):
    table = get(kind, season=season, columns=f"GP,{stat}", sort=stat, qualified=True)
    rows = [row for row in table["rows"] if row[stat] is not None]
    assert len(rows) >= (5 if kind == "players" else 3)
    expected = []
    ranks = {}
    for place, row in enumerate(rows[:50], 1):
        value = row[stat]
        expected.append({
            "rank": ranks.setdefault(value, place),  # raw ties share a place, e.g. 1, 1, 3
            "id": row["id"], "name": row["name"], "team": row["team"], "team_id": row["team_id"],
            "games": row["GP"], "value": display(stat, value),
        })
    suffix = "" if season == demo.SEASON else f"/{season}"
    board = get(f"leaderboards/{kind}/{metric}{suffix}")
    assert (board["kind"], board["metric"], board["stat"]) == (kind, metric, stat)
    assert board["season"] == season
    assert board["latest"] == demo.SEASON
    assert season in board["seasons"] and demo.SEASON in board["seasons"]
    assert board["rows"] == expected


def test_points_stops_at_fifty_qualified_players(league, get, tmp_path, monkeypatch):
    # The unmodified demo has only 48 players. Add four qualifiers and a one-minute scorer.
    path = shutil.copy(league, tmp_path)
    monkeypatch.setenv("NBA_DB", str(path))
    with closing(db.connect(path)) as con, con:
        template = dict(con.execute("SELECT * FROM calc_player WHERE PLAYER_ID=101 AND SEASON=?",
                                    (demo.SEASON,)).fetchone())
        for i in range(901, 906):
            row = template | {"PLAYER_ID": i, "PLAYER_NAME": f"Extra {i}", "MIN": 300 if i < 905 else 1,
                              "PTS_PG": i - 870}
            con.execute(f"INSERT INTO calc_player VALUES ({','.join('?' for _ in row)})", list(row.values()))
        db.new_data_version(con)
    table = get("players", columns="GP,PTS_PG", sort="PTS_PG", qualified=True)
    assert table["total"] > 50
    board = get("leaderboards/players/points")
    assert [r["id"] for r in board["rows"]] == [r["id"] for r in table["rows"][:50]]
