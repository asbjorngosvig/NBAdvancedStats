import json
import re
from contextlib import closing

import pytest
from fastapi.testclient import TestClient

from nbastats import api, db, profile_html

URL = "/leaders/players/true-shooting-percentage"
ST = "Regular Season"


@pytest.fixture
def site(tmp_path, monkeypatch):
    monkeypatch.setenv("NBA_DB", str(tmp_path / "league.sqlite"))
    shell = tmp_path / "index.html"
    shell.write_text('<title>TheStatsMerchant</title><div id="root"></div>', encoding="utf-8")
    monkeypatch.setattr(profile_html, "SHELL", shell)
    with closing(db.connect()) as con:
        for season in ("2024-25", "2025-26"):
            db.set_status(con, "team_games", season, ST, 41, 82)
            db.save_slice(con, "calc_team", ["TEAM_ID", "TEAM_NAME", "GP", "PTS_PG", "DRTG"],
                          [[1, "A", 41, 119, 110], [2, "B", 41, 120, 103], [3, "C", 41, 101, 110]], season, ST, {})
            # At 41 team games exactly 410 minutes and 150 made field goals qualify.
            columns = ["PLAYER_ID", "PLAYER_NAME", "TEAM_ID", "GP", "MIN", "PTS_PG", "FGM", "TS_PCT", "PER"]
            rows = [[i, name, 1, 41, minutes, 12, made, ts, None] for i, (name, minutes, made, ts) in enumerate([
                ("A </script><b>", 410, 150, .72), ("B", 500, 160, .72), ("C", 500, 160, .67),
                ("D", 500, 160, .65), ("E", 410, 150, .60), ("F", 409, 160, .99),
                ("G", 500, 149, .98), ("H", 500, 160, None)], 1)]
            db.save_slice(con, "calc_player", columns, rows, season, ST, {})
        yield TestClient(api.app), con


def test_rank_minima_and_ties(site):
    client, _ = site
    board = client.get("/api/leaderboards/players/true-shooting-percentage").json()
    assert [(r["rank"], r["id"], r["value"]) for r in board["rows"]] == [
        (1, 1, "72.0%"), (1, 2, "72.0%"), (3, 3, "67.0%"), (4, 4, "65.0%"), (5, 5, "60.0%")]
    assert "10 minutes" in board["qualification"] and "300 made field goals" in board["qualification"]
    defense = client.get("/api/leaderboards/teams/defensive-rating").json()
    assert [(r["rank"], r["id"]) for r in defense["rows"]] == [(1, 2), (2, 1), (2, 3)]


def test_history_escaping_and_canonical(site):
    client, _ = site
    redirect = client.get(URL + "/2025-26", follow_redirects=False)
    assert redirect.status_code == 302 and redirect.headers["location"] == URL
    html = client.get(URL + "/2024-25?utm_source=test").text
    assert "A &lt;/script&gt;&lt;b&gt;" in html and "</script><b>" not in html
    assert f'rel="canonical" href="https://thestatsmerchant.com{URL}/2024-25"' in html
    assert 'href="/players/1?season=2024-25"' in html and 'href="/teams/1?season=2024-25"' in html
    assert '<a href="/players/1" aria-label="Seasons of A &lt;/script&gt;&lt;b&gt;">' in html
    assert "Seasons of" not in client.get(URL).text  # the names lead there already
    assert "Seasons of" not in client.get("/leaders/teams/defensive-rating/2024-25").text
    schema = json.loads(re.search('<script type="application/ld\\+json">(.*?)</script>', html)[1])
    crumbs, items = schema["@graph"]
    assert crumbs["itemListElement"][-1]["name"] == "2024-25"
    assert items["itemListElement"][0]["name"] == "A </script><b>"
    assert "72.0%" in items["itemListElement"][0]["description"]


def test_catalog_changes_with_database(site):
    client, con = site
    before = client.get("/leaderboards.xml").text
    assert URL + "/2024-25" in before and "/2025-26" not in before
    assert "/players/per" not in before
    for address in ("/leaders/players/per", "/leaders/teams/per", URL + "/2019-20", "/leaders/players/unknown"):
        assert client.get(address).status_code == 404
    with con:
        con.execute("UPDATE calc_player SET FGM=10 WHERE PLAYER_ID=1 AND SEASON='2024-25'")
        db.new_data_version(con)
    assert URL + "/2024-25" not in client.get("/leaderboards.xml").text
    assert client.get(URL + "/2024-25").status_code == 404
    assert client.get(URL).status_code == 200
    with con:
        con.execute("DELETE FROM dataset_status")
        db.new_data_version(con)
    assert client.get("/leaderboards.xml").status_code == client.get(URL).status_code == 503
