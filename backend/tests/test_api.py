import math
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date, datetime
from pathlib import Path

import pytest
from calc_league import make_league, round_robin
from fastapi.testclient import TestClient

from nbastats import api, calculate, chances, db, nicknames, profile_html
from nbastats.calc.common import BOX

S, ST = "2026-27", "Regular Season"


def save(con, table, rows, season=S, const=None):
    db.save_slice(con, table, list(rows[0]), [list(r.values()) for r in rows], season, ST, const or {})


def edit(con, *statements):
    """Change data by hand, and announce it like every save does."""
    with con:
        for sql in statements:
            con.execute(sql)
        db.new_data_version(con)


@pytest.fixture(scope="module")
def league(tmp_path_factory):
    """Four teams with eight players each, 30 games, calculated by the real code."""
    path = tmp_path_factory.mktemp("league") / "t.sqlite"
    con = db.connect(path)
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
    save(con, "standings", [{"TEAMID": t, "CONFERENCE": "West", "DIVISION": "Pacific", "PLAYOFFRANK": 4 - t,
                             "WINS": 9, "LOSSES": 6, "RECORD": "9-6",
                             "HOME": "5-2", "ROAD": "4-4", "L10": "6-4", "STRCURRENTSTREAK": "W 2",
                             "CONFERENCEGAMESBACK": 1.5}
                            for t in (1, 2, 3)])
    save(con, "player_hustle", [{"PLAYER_ID": p, "PLAYER_NAME": f"P{p}", "TEAM_ID": 1, "DEFLECTIONS": d, "NOTE": "x"}
                                for p, d in ((101, 3.0), (102, 1.0), (103, 3.0), (104, None), (108, 9.0))])
    assert calculate.run(con, S, ST, lambda m: None)
    db.set_status(con, "team_games", S, ST, 30, 60)
    con.close()
    return path


@pytest.fixture
def con(league, tmp_path, monkeypatch):
    path = shutil.copy(league, tmp_path)
    monkeypatch.setenv("NBA_DB", str(path))
    con = db.connect()
    yield con
    con.close()


def test_profile_html(con, monkeypatch, tmp_path):
    shell = tmp_path / "index.html"
    shell.write_text('<title>TheStatsMerchant</title><div id="root"></div><script src="/assets/test.js"></script>')
    monkeypatch.setattr(profile_html, "SHELL", shell)
    client = TestClient(api.app)
    xml = client.get("/profiles.xml").text
    assert "/players/101</loc>" in xml and "/teams/1</loc>" in xml and "/players/999</loc>" not in xml
    edit(con, """UPDATE calc_player SET PLAYER_NAME='A & <B>', TS_PCT=0.637, PTS_PG=25.5 WHERE PLAYER_ID=101""")
    html = client.get("/profile/players/101").text
    assert "A &amp; &lt;B&gt; NBA Stats" in html and "<B>" not in html
    assert "63.7%" in html and ">25.5<" in html and "/assets/test.js" in html
    assert 'rel="canonical" href="https://thestatsmerchant.com/players/101"' in html
    assert "DRTG" in client.get("/profile/teams/1").text
    assert client.get("/profile/players/999").headers["X-Robots-Tag"] == "noindex"
    for kind in ("players", "teams"):
        assert client.get(f"/profile/{kind}/67890").status_code == 404
        oversized = client.get(f"/profile/{kind}/9999999999999999")
        assert oversized.status_code == 404 and "text/html" in oversized.headers["Content-Type"]
    save(con, "calc_player", [{"PLAYER_ID": 101, "GP": 25, "PTS_PG": 23.5}], "2025-26")
    history = client.get("/profile/players/101").text
    assert 'href="/players/101?season=2025-26"' in history and ">23.5<" in history and "–" in history
    edit(con, "DELETE FROM calc_player WHERE PLAYER_ID=101")
    assert "/players/101</loc>" not in client.get("/profiles.xml").text
    edit(con, "DROP TABLE calc_player")
    assert client.get("/profile/players/101").status_code == client.get("/profiles.xml").status_code == 503
    edit(con, "DELETE FROM dataset_status")
    assert client.get("/profile/teams/1").status_code == 503


def test_directory(con, monkeypatch, tmp_path):
    shell = tmp_path / "index.html"
    shell.write_text('<title>TheStatsMerchant</title><div id="root"></div>')
    monkeypatch.setattr(profile_html, "SHELL", shell)
    client = TestClient(api.app)
    url = "/players/directory"
    edit(con, "UPDATE players SET PLAYER_LAST_NAME='Čapek' WHERE PERSON_ID=103",
         "UPDATE calc_player SET PLAYER_NAME='A & <Čapek>' WHERE PLAYER_ID=103")
    players = client.get("/api/player-directory").json()["players"]
    ids = [p["id"] for p in players]
    assert ids[:4] == [103, 102, 101, 201]
    assert players[0] == dict(id=103, name="A & <Čapek>", first=S, last=S, letter="C")
    assert players[-1]["letter"] == "#"
    html = client.get(url).text
    assert "A &amp; &lt;Čapek&gt;" in html and "<Čapek>" not in html
    assert 'href="#letter-C"' in html and 'id="letter-C"' in html and 'id="letter-other"' in html
    assert f'rel="canonical" href="{profile_html.ORIGIN}{url}"' in html
    assert [int(i) for i in re.findall(r'href="/players/(\d+)"', html)] == ids
    assert 999 not in ids
    edit(con, "DELETE FROM calc_player WHERE PLAYER_ID=103")
    assert 'href="/players/103"' not in client.get(url).text
    edit(con, "DELETE FROM calc_player")
    assert client.get(url).status_code == client.get("/api/player-directory").status_code == 503


def test_single_name_with_blank_first_name():
    assert api.full_name({"PLAYER_FIRST_NAME": " ", "PLAYER_LAST_NAME": "Nene "}) == "Nene"
    assert api.full_name({"PLAYER_FIRST_NAME": " ", "PLAYER_LAST_NAME": None}) == ""


def test_profiles_of_retired_players(con, monkeypatch, tmp_path):
    shell = tmp_path / "index.html"
    shell.write_text('<title>TheStatsMerchant</title><div id="root"></div>')
    monkeypatch.setattr(profile_html, "SHELL", shell)
    names = {977: "Kobe", 2: "Two seasons", 3: "Few games", 4: "One season", 5: "No points", 6: None, 7: "Playoffs"}
    db.save_slice(con, "all_players", ["PERSON_ID", "PLAYER_FIRST_NAME", "PLAYER_LAST_NAME"],
                  [[i, name, "Bryant" if i == 977 else None] for i, name in names.items()], "All", "All", {})

    def played(season, rows, season_type=ST):
        db.save_slice(con, "calc_player", ["PLAYER_ID", "PLAYER_NAME", "GP", "PTS_PG"],
                      [[i, "Name in the logs", gp, points] for i, gp, points in rows], season, season_type, {})
    played("2005-06", [(977, 80, 35.4), (2, 41, 5.0), (3, 41, 5.0), (5, 82, None), (6, 82, 9.0), (7, 82, 9.0),
                       (8, 82, 9.0), (999, 50, 7.0)])
    played("2015-16", [(977, 66, 17.6), (2, 41, 5.0), (3, 40, 5.0), (4, 82, 9.0), (5, 82, 9.0), (6, 82, 9.0),
                       (8, 82, 9.0), (999, 50, 7.0)])
    played("2015-16", [(7, 82, 9.0)], "Playoffs")
    client = TestClient(api.app)
    xml = client.get("/profiles.xml").text
    listed = [int(i) for i in re.findall(r"/players/(\d+)</loc>", xml)]
    assert "?" not in xml and listed == sorted(set(listed)) and {101, 201} <= set(listed)
    # Exactly 82 games in two seasons are enough. 6 and 8 have no name, and 999 is injured this season.
    assert set(listed) & {977, *range(2, 9), 999} == {977, 2, 999}
    directory = client.get("/api/player-directory").json()["players"]
    assert sorted(p["id"] for p in directory) == listed
    assert next(p for p in directory if p["id"] == 977) == dict(
        id=977, name="Kobe Bryant", letter="B", first="2005-06", last="2015-16")
    pages = {i: client.get(f"/profile/players/{i}") for i in (977, *range(2, 9), 999)}
    assert {i for i, r in pages.items() if r.status_code == 200 and "X-Robots-Tag" not in r.headers} == {977, 2, 999}
    assert {i for i, r in pages.items() if r.status_code == 404} == {6, 8}

    html = pages[977].text
    assert "Stats for 2 regular seasons from 2005-06 to 2015-16, 146 games" in html
    assert "<h1>Kobe Bryant</h1>" in html and "Name in the logs" not in html
    assert "has not played this season" not in html
    assert re.findall(r'<th scope="row"[^>]*>(.*?)</th>', html) == [
        f'<a href="/players/977?season={s}">{s}</a>' for s in ("2015-16", "2005-06")]  # no row for this season
    assert ">35.4<" in html and 'rel="canonical" href="https://thestatsmerchant.com/players/977"' in html
    assert '"@type": "Person", "name": "Kobe Bryant"' in html
    assert client.get("/api/players/977").json()["name"] == "Kobe Bryant"  # what the website shows
    assert "Stats for" not in client.get("/profile/players/101").text


@pytest.fixture
def get(con):
    client = TestClient(api.app)

    def get(url, status=200, /, **params):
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
                                         ("okic", [101]), ("kic", []), ("%", []), ("nikola doncic", []),
                                         ("rookie", [999]),
                                         ("joker", [101]), ("doncich", [102]), ("jokci", [101]),
                                         ("donk", []), ("luka doncich", [102]),
                                         ("doncich nikola", []), ("nikola jokc", [101])])
def test_search(get, q, expected):
    assert [p["id"] for p in get("/search", q=q)["players"]] == expected


def test_search_puts_the_highest_rated_first(get, con):
    rated = {kind: {r["id"]: r["RATING"] or 0 for r in get(f"/{kind}", columns="RATING", limit=500)["rows"]}
             for kind in ("players", "teams")}
    for last_10 in (False, True):  # the last ten games have no ratings of their own
        found = get("/search", q="p 1", limit=50, last_10=last_10)["players"]
        ratings = [rated["players"].get(p["id"], 0) for p in found]
        assert ratings == sorted(ratings, reverse=True) and ratings[0] > ratings[1] > 0 == ratings[-1]
        teams = [rated["teams"][t["id"]] for t in get("/search", q="team", last_10=last_10)["teams"]]
        assert len(teams) == 4 and teams == sorted(teams, reverse=True) and teams[0] > teams[-1]


def test_search_orders_those_without_a_rating_by_minutes(get, con):
    edit(con, "UPDATE calc_player SET MIN = PLAYER_ID - 100, GP = 1")  # nobody plays enough
    assert [p["id"] for p in get("/search", q="p 1", limit=3)["players"]] == [108, 107, 106]


def test_search_finds_teams(get):
    assert [t["id"] for t in get("/search", q="team 2")["teams"]] == [2]


def test_search_knows_nicknames_of_teams(get, con):
    edit(con, "UPDATE calc_team SET TEAM_ABBREVIATION = 'PHI' WHERE TEAM_ID = 3")
    assert [t["id"] for t in get("/search", q="Sixers")["teams"]] == [3]


def test_search_puts_an_exact_nickname_first(get, con):
    edit(con, "UPDATE players SET PLAYER_FIRST_NAME = 'Anthony', PLAYER_LAST_NAME = 'Davis' WHERE PERSON_ID = 104")
    edit(con, "UPDATE players SET PLAYER_FIRST_NAME = 'Adam' WHERE PERSON_ID IN (103, 105)")
    assert [p["id"] for p in get("/search", q="ad")["players"]] == [104, 105, 103]
    assert [p["nickname"] for p in get("/search", q="ad")["players"]] == [True, False, False]
    edit(con, "UPDATE calc_team SET TEAM_ABBREVIATION = 'LAL' WHERE TEAM_ID = 3")
    edit(con, "UPDATE calc_team SET TEAM_NAME = 'Lakeside' WHERE TEAM_ID = 1")
    assert [t["id"] for t in get("/search", q="la")["teams"]] == [3, 1]
    assert [t["nickname"] for t in get("/search", q="la")["teams"]] == [True, False]


def test_nicknames_are_written_like_searches():
    for kind in (nicknames.TEAMS, nicknames.PLAYERS):
        assert all(api.plain(words) == words for words in kind.values())
    assert all(api.plain(name) == name for name in nicknames.PLAYERS)
    assert set(nicknames.TEAMS) <= {  # a wrong abbreviation would never be found
        "ATL", "BOS", "BKN", "CHA", "CHI", "CLE", "DAL", "DEN", "DET", "GSW", "HOU", "IND", "LAC", "LAL", "MEM", "MIA",
        "MIL", "MIN", "NOP", "NYK", "OKC", "ORL", "PHI", "PHX", "POR", "SAC", "SAS", "TOR", "UTA", "WAS"}


def test_groups(get):
    result = get("/groups")
    stats = {s["stat"]: s["lower_is_better"] for s in result["players"]["calculated"]}
    assert stats["PTS_PG"] is False and stats["TOV_PG"] is True
    assert not {"PLAYER_ID", "PLAYER_NAME", "TEAM_ID", "SEASON"} & set(stats)
    assert [s["stat"] for s in result["players"]["hustle"]] == ["DEFLECTIONS"]
    assert result["teams"]["shot_zones"] == []  # not downloaded


@pytest.mark.parametrize("column, lower", [
    *((c, True) for c in ("L", "TOV", "PF", "BLKA", "TM_TOV_PCT", "E_TOV_PCT", "TOV_PCT", "PCT_TOV", "PCT_PF",
                          "PCT_BLKA", "DEF_RATING", "E_DEF_RATING", "ADJ_DRTG", "EXPECTED_L", "DEF_RIM_FG_PCT",
                          "DEF_RIM_FGM", "OPP_EFG_PCT", "OPP_OREB_PCT", "POST_TOUCH_TOV_PCT", "SP_WORK_DEF_RATING")),
    *((c, False) for c in ("W", "PFD", "PCT_PFD", "PCT_PTS_OFF_TOV", "OPP_PF", "OPP_BLKA", "DREB", "DEF_WS", "ORTG")),
    ("PTS_PG", False), ("DRTG", True), ("TOV_PER36", True), ("OPP_PTS_PG", True), ("OPP_TOV_PG", False),
    ("OPP_TOV_PCT", False), ("DRIVE_TOV", True), ("PTS_OFF_TOV", False), ("OPP_PTS_OFF_TOV", True), ("BPM", False)])
def test_direction(column, lower):
    assert api.lower_is_better(column) is lower


@pytest.fixture
def games(con):
    def game(number, day, status="scheduled", home=1, away=2, start="20:00"):
        final = status == "final"
        return {"GAME_ID": f"g{number}", "GAME_TYPE": "Regular Season", "GAME_DATE": f"2026-12-{day}",
                "START_UTC": start and f"2026-12-{day}T{start}:00Z", "STATUS": status, "STATUS_TEXT": "x", "WEEK": 1,
                "LABEL": None, "SUB_LABEL": None, "SERIES_TEXT": None, "IF_NECESSARY": 0, "ARENA": "TD Garden",
                "ARENA_CITY": "Boston", "NEUTRAL": 0, "NATIONAL_TV": "ABC",
                **{f"{side}_{c}": v for side, team in (("HOME", home), ("AWAY", away)) for c, v in {
                    "TEAM_ID": team, "TEAM_ABBREVIATION": f"T{team}", "TEAM_NAME": f"Team {team}", "WINS": 1,
                    "LOSSES": 2, "SCORE": 100 + team if final else None}.items()}}
    rows = [game(1, 23, "final"), game(2, 24, "final", 3, 1), game(3, 25, "live"), game(4, 25, start=None),
            game(5, 25, home=3, away=4, start="18:00"), game(6, 26, "postponed"), game(7, 28)]
    db.save_slice(con, "schedule", list(rows[0]), [list(r.values()) for r in rows], S, "All", {})
    db.set_status(con, "schedule", S, "All", row_count=len(rows))


@pytest.mark.parametrize("params, expected", [
    ({}, [5, 3, 4, 6, 7]), ({"limit": 2}, [5, 3]), ({"status": "scheduled"}, [5, 4, 7]),
    ({"team_id": 1, "status": "scheduled", "limit": 1}, [4]), ({"end": "2026-12-24"}, [1, 2]),
    ({"start": "2026-12-24", "end": "2026-12-25"}, [2, 5, 3, 4]), ({"season": S}, [1, 2, 5, 3, 4, 6, 7]),
    ({"season": S, "status": "final", "order": "desc"}, [2, 1]), ({"team_id": 77}, []),
    ({"team_id": 1, "end": "2026-12-24"}, [1, 2]), ({"status": "postponed"}, [6])])
def test_schedule(get, games, monkeypatch, params, expected):
    monkeypatch.setattr(api, "game_day", lambda: date(2026, 12, 25))
    assert [g["id"] for g in get("/schedule", **params)["rows"]] == [f"g{i}" for i in expected]


def test_trophies_of_a_player(get, con):
    assert get("/players/101")["trophies"] == []  # before they are downloaded
    db.save_slice(con, "player_awards", ["AWARD", "AWARD_SEASON"], [["NBA Champion", "2022-23"]], "All", "All",
                  {"PLAYER_ID": 101})
    assert get("/players/101")["trophies"] == [{"name": "NBA champion", "seasons": ["2022-23"]}]
    assert get("/players/102")["trophies"] == []


def test_schedule_contents(get, games):
    result = get("/schedule", end="2026-12-23")
    game, = result["rows"]
    assert result["total"] == 1 and result["season"] == S and result["updated_at"]
    assert game["home"] == {"id": 1, "team": "T1", "name": "Team 1", "score": 101, "wins": 1, "losses": 2,
                            "top_scorers": []}
    assert (game["away"]["score"], game["national_tv"], game["neutral"]) == (102, "ABC", False)
    assert [s["season_type"] for s in get("/status")["seasons"]] == [ST]  # the schedule is not a part of the season


def test_the_games_of_the_next_week_have_a_watchability(get, con, games, monkeypatch):
    monkeypatch.setattr(api, "game_day", lambda: date(2026, 12, 25))
    found = {}
    monkeypatch.setattr(api.watch, "stars",
                        lambda ratings, out=(): found.update(out=out) or {1: 0 if 101 in out else 30})

    def worth():
        with con:
            db.new_data_version(con)
        return {g["id"]: g["watch"] for g in get("/schedule", season=S)["rows"]}
    before = worth()
    # Not the finished, live and postponed games, nor those with a team that has not played: nothing is known about it.
    assert {i for i, w in before.items() if w} == {"g4", "g7"}
    assert set(before["g4"]) == {"score", "strength", "even", "stars"} and found["out"] == set()
    with monkeypatch.context() as m:
        m.setattr(api.watch, "DAYS", 2)
        assert {i for i, w in worth().items() if w} == {"g4"}  # g7 is three days away
    with con:
        con.executemany("UPDATE players SET PLAYER_FIRST_NAME = ?, PLAYER_LAST_NAME = 'Doe' WHERE PERSON_ID = ?",
                        [("Jo", 101), ("Di", 102)])
    # The one who rests can't play either, but someone who is only questionable may.
    report = [("Jo Doe", "Out", "Rest"), ("Di Doe", "Questionable", "Injury/Illness")]
    monkeypatch.setattr(api.injuries, "of_team", lambda con, season, team: ("now", [
        {"PLAYER_NAME": n, "STATUS": s, "KIND": kind, "REASON": ""} for n, s, kind in report if team == 1]))
    after = worth()
    assert found["out"] == {101}
    assert after["g4"]["stars"] < before["g4"]["stars"] and after["g4"]["strength"] == before["g4"]["strength"]
    monkeypatch.setattr(api.Season, "rated_players", lambda self: [])
    assert not any(worth().values())  # nobody has a rating at the start of a season


def test_schedule_has_the_top_scorers_of_finished_games(get, con, games):
    def play(season_type, *rows):
        con.executemany("INSERT INTO player_games (SEASON, SEASON_TYPE, GAME_ID, TEAM_ID, PLAYER_ID, PLAYER_NAME, PTS,"
                        f" MIN) VALUES ('{S}', '{season_type}', ?, ?, ?, ?, ?, ?)", rows)
        con.commit()
    play(ST, ("g1", 1, 101, "Ann", 20, 30), ("g1", 1, 102, "Bo", 31, 35), ("g1", 1, 103, "Cy", None, None),
         ("g1", 2, 201, "Di", 24, 20), ("g1", 2, 202, "Ed", 24, 33),  # both 24, Ed played more
         ("g3", 1, 101, "Ann", 9, 9))  # is not finished yet
    play("Playoffs", ("g2", 3, 301, "Flo", 12, 40))
    db.set_status(con, "player_games", S, ST, row_count=1)
    by_id = {g["id"]: g for g in get("/schedule", season=S)["rows"]}
    first, second, live = by_id["g1"], by_id["g2"], by_id["g3"]
    assert first["home"]["top_scorers"] == [{"id": 102, "name": "Bo", "points": 31}]
    assert [p["name"] for p in first["away"]["top_scorers"]] == ["Ed", "Di"]
    assert [p["name"] for p in second["home"]["top_scorers"]] == ["Flo"] and second["away"]["top_scorers"] == []
    assert live["home"]["top_scorers"] == []


def save_player_games(con, *lines):
    nothing = dict.fromkeys(["MIN", *BOX], 0)
    rows = [{"PLAYER_ID": 1, "PLAYER_NAME": "Ann", "TEAM_ID": 1, "TEAM_ABBREVIATION": "T1", "GAME_ID": "g1",
             "GAME_DATE": "2026-12-26", "MATCHUP": "T1 vs. T2", "WL": "W", **nothing, **line} for line in lines]
    db.save_slice(con, "player_games", list(rows[0]), [list(r.values()) for r in rows], S, ST, {})


def test_best_games_of_the_latest_games(get, con):
    everything = {"PTS": 30, "FGM": 10, "FGA": 20, "FTM": 7, "FTA": 10, "OREB": 2, "DREB": 10, "REB": 12, "STL": 3,
                  "AST": 10, "BLK": 1, "PF": 5, "TOV": 4}
    save_player_games(
        con, {**everything},
        {"PLAYER_ID": 2, "PLAYER_NAME": "Bo", "TEAM_ID": 2, "TEAM_ABBREVIATION": "T2", "MATCHUP": "T2 @ T1", "WL": "L",
         "PTS": 40},
        {"PLAYER_ID": 3, "TOV": 2}, {"PLAYER_ID": 4, "PTS": None},
        {"PLAYER_ID": 5, "PTS": 60, "GAME_DATE": "2026-12-23", "GAME_ID": "old"},  # not the latest day anywhere
        {"PLAYER_ID": 6, "PTS": 70, "GAME_DATE": "2026-12-27", "GAME_ID": "g2", "WL": None})  # not finished
    result = get("/best-games")
    assert [(r["id"], r["date"], r["start"]) for r in result["rows"]] == [
        (i, "2026-12-26", None) for i in (2, 1, 3)]  # not in the schedule, so without a start
    # 30 + 4 - 14 - 1.2 + 1.4 + 3 + 3 + 7 + 0.7 - 2 - 4 = 27.9
    assert [r["game_score"] for r in result["rows"]] == [40, 27.9, -2]
    best, second, _ = result["rows"]
    assert (best["home"], best["won"], best["opponent"], best["team"]) == (False, False, "T1", "T2")
    assert (second["home"], second["won"], second["PTS"], second["STL"]) == (True, True, 30, 3)
    assert [r["id"] for r in get("/best-games", limit=1)["rows"]] == [2]


def test_best_games_are_enough_for_the_latest_day_in_every_time_zone(get, con):
    """The website picks the visitor's day, so every game that may be on it has to be there with its start."""
    starts = {"noon": "2026-12-26T17:00:00Z", "late": "2026-12-27T03:30:00Z", "tbd": None,
              "before": "2026-12-26T03:30:00Z"}
    db.save_slice(con, "schedule", ["GAME_ID", "START_UTC", "STATUS"], [[g, s, "final"] for g, s in starts.items()],
                  S, "All", {})
    save_player_games(con, *(
        {"GAME_ID": g, "PLAYER_ID": 10 * n + i, "PTS": 10 * n + i,
         "GAME_DATE": "2026-12-25" if g == "before" else "2026-12-26"}
        for n, g in enumerate(starts) for i in range(7)))
    rows = get("/best-games")["rows"]
    assert {r["game_id"]: r["start"] for r in rows} == starts
    assert next(r["date"] for r in rows if r["game_id"] == "before") == "2026-12-25"
    # The best of every game, as only one of them may be on the visitor's day.
    assert {g: [r["PTS"] for r in rows if r["game_id"] == g] for g in ("noon", "before")} == {
        "noon": [6, 5, 4, 3, 2], "before": [36, 35, 34, 33, 32]}
    assert len(get("/best-games", limit=1)["rows"]) == 4


def test_best_games_are_kept_once_for_everybody(get, con, monkeypatch):
    save_player_games(con, {})
    monkeypatch.setattr(api, "cache", api.Cache())
    for zone in ("Europe/Copenhagen", "Pacific/Auckland", "nonsense"):  # there is nothing to choose, so nothing to mix
        get("/best-games", time_zone=zone)
    assert [k for k in api.cache.entries if k[0] == "best_games"] == [("best_games", 5)]
    for wrong in ("0", "21", "x"):
        get("/best-games", 422, limit=wrong)


def test_game_log_of_a_player_has_the_game_score(get, con):
    line = {"PTS": 30, "FGM": 10, "FGA": 20, "FTM": 7, "FTA": 10, "OREB": 2, "DREB": 10, "REB": 12, "STL": 3,
            "AST": 10, "BLK": 1, "PF": 5, "TOV": 4, "PLAYER_ID": 9}
    save_player_games(con, line, {**line, "GAME_ID": "g2", "GAME_DATE": "2026-12-25", "PF": None},
                      {"PLAYER_ID": 9, "GAME_ID": "g3", "GAME_DATE": "2026-12-24"},
                      {"PLAYER_ID": 9, "GAME_ID": "g4", "GAME_DATE": "2026-12-23", "FGA": 5})
    # Worked out by hand above. A missing number gives none, nothing at all is 0, and five misses are -3.5.
    assert [g["GAME_SCORE"] for g in get("/players/9/games")["rows"]] == [27.9, None, 0, -3.5]
    assert get("/best-games")["rows"][0]["game_score"] == 27.9  # the same number


def test_game_log_of_a_team_has_no_game_score(get):
    assert all("GAME_SCORE" not in g for g in get("/teams/1/games")["rows"])


def test_no_best_games_before_the_first_game(get, con):
    con.execute("DROP TABLE IF EXISTS player_games")
    con.commit()
    assert get("/best-games") == {"rows": []}


def test_game(get, con, games):
    line = {"MIN": 240, "PTS": 0, "FGM": 0, "FGA": 80, "FG3M": 0, "FG3A": 20, "FTM": 0, "FTA": 0, "OREB": 5, "DREB": 30,
            "REB": 35, "AST": 9, "STL": 5, "BLK": 5, "TOV": 10, "PF": 10, "PLUS_MINUS": 1, "WL": "W"}

    for table in ("team_games", "player_games"):
        con.execute(f"ALTER TABLE {table} ADD COLUMN PLUS_MINUS")

    def played(table, **who):
        row = {"SEASON": S, "SEASON_TYPE": ST, "GAME_ID": "g1", **line, **who}
        con.execute(f"INSERT INTO {table} ({', '.join(row)}) VALUES ({', '.join('?' * len(row))})", [*row.values()])
    played("team_games", TEAM_ID=1, PTS=101)
    played("team_games", TEAM_ID=2, PTS=102)
    played("player_games", TEAM_ID=1, PLAYER_ID=101, PLAYER_NAME="Ann", MIN=20, FGA=0, FG3A=0)
    played("player_games", TEAM_ID=1, PLAYER_ID=102, PLAYER_NAME="Bo", MIN=35, PTS=30, FGM=12)
    played("player_games", TEAM_ID=2, PLAYER_ID=201, PLAYER_NAME="Di", MIN=30, PTS=20)
    con.commit()
    db.save_slice(con, "game_periods", ["GAME_ID", "TEAM_ID", "PERIOD", "PTS"],
                  [["g1", t, p, 25 + t * (p == 1)] for t in (1, 2) for p in (4, 3, 2, 1)], S, "All", {})
    g = get("/games/g1")
    home, away = g["home"], g["away"]
    assert (g["season"], g["status"], g["arena"]) == (S, "final", "TD Garden")
    assert (home["score"], home["periods"], away["periods"]) == (101, [26, 25, 25, 25], [27, 25, 25, 25])
    assert (home["wins"], home["losses"]) == (1, 2)
    assert home["record"] == {"wins": 0, "losses": 1} and away["record"] == {"wins": 1, "losses": 0}
    assert [p["name"] for p in home["players"]] == ["Bo", "Ann"]  # by minutes
    assert home["players"][0]["stats"]["FG_PCT"] == 0.15 and home["players"][1]["stats"]["FG_PCT"] is None
    assert home["stats"]["PTS"] == 101 and home["stats"]["NETRTG"] == -away["stats"]["NETRTG"] < 0
    assert home["top_scorers"] == [{"id": 102, "name": "Bo", "points": 30}]


def test_game_has_the_latest_meetings_of_the_two_teams(get, con, games):
    assert get("/games/g1")["meetings"] == []  # the others are not finished, or against others
    columns = [r[1] for r in con.execute("PRAGMA table_info(schedule)")]

    def add(number, season, day, **changes):
        row = {**dict(con.execute("SELECT * FROM schedule WHERE GAME_ID = 'g1'").fetchone()), "SEASON": season,
               "GAME_ID": number, "GAME_DATE": day, **changes}
        con.execute(f"INSERT INTO schedule VALUES ({', '.join('?' * len(columns))})", [row[c] for c in columns])
    add("old", "2025-26", "2026-05-01", GAME_TYPE="Playoffs", HOME_TEAM_ID=2, AWAY_TEAM_ID=1)
    add("warm-up", S, "2026-10-05", GAME_TYPE="Preseason")
    con.commit()
    found = get("/games/g7")["meetings"]
    assert [(m["id"], m["season"], m["home"]["id"]) for m in found] == [("g1", S, 1), ("old", "2025-26", 2)]
    assert found[0]["home"]["score"] == 101 and found[0]["away"]["score"] == 102
    for i in range(6):
        add(f"x{i}", "2025-26", f"2026-04-0{i + 1}")
    con.commit()
    assert [m["id"] for m in get("/games/g1")["meetings"]] == ["old", "x5", "x4", "x3", "x2"]
    edit(con, "UPDATE schedule SET HOME_TEAM_ID = NULL, AWAY_TEAM_ID = NULL WHERE GAME_ID = 'g7'")
    assert get("/games/g7")["meetings"] == []  # teams that are not known yet


def test_records_at_home_count_until_the_game(get, con, games):
    # Team 1 lost at home on the 23rd (g1). On the 24th it was away and lost (g2: 103-101).
    assert get("/games/g2")["away"]["record"] == {"wins": 0, "losses": 1}
    edit(con, "UPDATE schedule SET HOME_SCORE = 110 WHERE GAME_ID = 'g1'",
         "UPDATE schedule SET STATUS = 'final', HOME_SCORE = 1, AWAY_SCORE = 2 WHERE GAME_ID = 'g7'")
    assert get("/games/g1")["home"]["record"] == {"wins": 1, "losses": 0}  # g7 is later
    assert get("/games/g7")["home"]["record"] == {"wins": 1, "losses": 1}
    edit(con, "UPDATE schedule SET NEUTRAL = 1 WHERE GAME_ID = 'g1'")
    assert get("/games/g7")["home"]["record"] == {"wins": 0, "losses": 1}


@pytest.mark.parametrize("number, status", [(1, "final"), (3, "live"), (5, "scheduled"), (6, "postponed")])
def test_game_without_stats(get, games, number, status):
    g = get(f"/games/g{number}")  # g1 is final but not in the game logs, like preseason games
    assert g["status"] == status
    for side in (g["home"], g["away"]):
        assert (side["stats"], side["players"], side["periods"]) == (None, [], [])


def test_chance_of_winning_before_a_game(get, con, games):
    con.execute("UPDATE schedule SET HOME_SCORE = 140 WHERE GAME_ID = 'g1'")
    con.commit()
    db.new_data_version(con)
    before = get("/games/g4")["home_chance"]
    assert before == round(chances.of_home_team(
        {"GAME_TYPE": "Regular Season", "NEUTRAL": 0, "HOME_TEAM_ID": 1, "AWAY_TEAM_ID": 2},
        (*chances.strengths([(1, 2, 38, 0), (3, 1, 2, 0)], None), {1, 3})), 2) > 0.6  # both played on the 24th
    assert get("/games/g1")["home_chance"] is None and get("/games/g6")["home_chance"] is None  # final, postponed
    con.execute("UPDATE schedule SET GAME_TYPE = 'Preseason' WHERE GAME_ID = 'g4'")
    con.commit()
    db.new_data_version(con)
    assert get("/games/g4")["home_chance"] is None


def test_unknown_game(get, con, games):
    get("/games/nope", 404)
    get("/games/no.pe", 422)
    edit(con, "DROP TABLE schedule")
    get("/games/g1", 404)


def test_schedule_that_was_never_downloaded(get, con):
    get("/schedule", 404)
    db.set_status(con, "schedule", S, "All", error="timeout")
    get("/schedule", 404)
    get("/schedule", 422, start="tomorrow")


@pytest.mark.parametrize("utc, day", [
    ("2026-12-26T04:30", 25),  # 23:30 in New York
    ("2026-12-26T08:00", 25),  # 03:00, late games have just finished
    ("2026-12-26T11:30", 26)])
def test_game_day(utc, day):
    assert api.game_day(datetime.fromisoformat(utc + "+00:00")) == date(2026, 12, day)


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


def test_percentiles_in_a_table_match_the_player_page(get):
    rows = get("/players", columns="PTS_PG,TOV_PG", percentiles=True, team_id=1)["rows"]
    assert len(rows) == 8
    for r in rows:
        stats = get(f"/players/{r['id']}")["stats"]
        assert r["percentiles"] == {c: stats[c]["percentile"] for c in ("PTS_PG", "TOV_PG")}
    assert next(r for r in rows if r["id"] == 108)["percentiles"]["PTS_PG"] is None  # hardly played
    assert "percentiles" not in get("/players", limit=1)["rows"][0]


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


def test_filter_by_conference(get, con):
    edit(con, "UPDATE standings SET CONFERENCE = 'East' WHERE TEAMID = 2")
    assert {r["team"] for r in get("/players", conference="East")["rows"]} == {"T2"}
    assert {r["team"] for r in get("/players", conference="West")["rows"]} == {"T1", "T3"}  # team 4 is in neither
    assert [r["id"] for r in get("/teams", conference="East")["rows"]] == [2]
    assert get("/players", conference="East", team_id=1)["rows"] == []
    assert {r["id"] for r in get("/players", conference="East", position="C")["rows"]} == {206, 207, 208}
    # Also in tables that have another team, and compared with the whole league.
    assert get("/players", group="hustle", conference="East")["rows"] == []
    everyone = {r["id"]: r["percentiles"] for r in get("/players", percentiles=True)["rows"]}
    assert all(r["percentiles"] == everyone[r["id"]]
               for r in get("/players", percentiles=True, conference="East")["rows"])
    get("/players", 422, conference="North")


def test_filter_by_age(get, con):
    get("/players", 422, min_age=20)  # nobody's age is known
    save(con, "player_base", [{"PLAYER_ID": p, "PLAYER_NAME": "x", "AGE": age}
                              for p, age in ((101, 19.0), (102, 24.0), (103, 25.0), (104, None), (201, 38.0))])

    def ids(**params):
        return {r["id"] for r in get("/players", **params)["rows"]}
    assert ids(min_age=24) == {102, 103, 201}
    assert ids(max_age=24) == {101, 102}
    assert ids(min_age=24, max_age=25) == {102, 103}
    assert ids(min_age=24, team_id=2) == {201}
    assert ids(min_age=30, max_age=20) == set()
    assert {105, 104} <= ids()  # an unknown age only matters when it is asked for
    assert ids(group="hustle", min_age=25) == {103}
    assert len(get("/teams", min_age=30)["rows"]) == 4
    get("/players", 422, min_age=-1)


def test_only_players_who_can_win_awards(get, con):
    everyone = {r["id"] for r in get("/players")["rows"]}
    edit(con, "UPDATE player_games SET MIN = 30")
    assert {r["id"] for r in get("/players", award_eligible_only=True)["rows"]} == everyone
    # Too short to count, and two games more than are allowed.
    edit(con, "UPDATE player_games SET MIN = 14 WHERE PLAYER_ID = 102",
         "UPDATE player_games SET MIN = 19 WHERE PLAYER_ID = 101")
    assert everyone - {r["id"] for r in get("/players", award_eligible_only=True)["rows"]} == {101, 102}
    assert {r["id"] for r in get("/players")["rows"]} == everyone
    hustle = get("/players", group="hustle", award_eligible_only=True)["rows"]
    assert {101, 102}.isdisjoint(r["id"] for r in hustle) and hustle
    assert len(get("/teams", award_eligible_only=True)["rows"]) == 4  # not for teams


def test_awards_do_not_hide_anyone_in_the_playoffs(get, con):
    team_games, player_games, _ = make_league([(1, 2)] * 4)
    player_games["MIN"] = 10  # too short to count
    for table, frame in (("team_games", team_games), ("player_games", player_games)):
        rows = frame.to_dict("records")
        db.save_slice(con, table, list(rows[0]), [list(r.values()) for r in rows], S, "Playoffs", {})
    assert calculate.run(con, S, "Playoffs", lambda m: None)
    everyone = get("/players", season_type="Playoffs")["rows"]
    assert everyone and get("/players", season_type="Playoffs", award_eligible_only=True)["rows"] == everyone


def test_overall_rating(get, con):
    players = get("/players", columns="RATING", sort="RATING", percentiles=True)["rows"]
    rated = [r["RATING"] for r in players if r["RATING"] is not None]
    assert rated == sorted(rated, reverse=True) and all(0 <= r <= 100 for r in rated) and rated[0] > 50 > rated[-1]
    assert next(r for r in players if r["id"] == 108)["RATING"] is None  # hardly played
    best = get(f"/players/{players[0]['id']}")["stats"]
    assert best["RATING"]["rank"] == 1
    # The halves are combined before the last step, which moves ratings above 50 closer to 100.
    def before(name):
        value = best[name]["value"]
        return value if value <= 50 else 50 + 50 * math.tanh(math.atanh(value / 50 - 1) / 1.3)
    assert before("RATING") == pytest.approx(
        0.75 * before("OFFENSE_RATING") + 0.25 * before("DEFENSE_RATING"), abs=0.2)
    assert [get("/players/108")["stats"][s]["value"] for s in ("OFFENSE_RATING", "DEFENSE_RATING")] == [None, None]
    teams = get("/teams", columns="RATING", sort="RATING")["rows"]
    assert len(teams) == 4 and teams[0]["RATING"] > 50 > teams[-1]["RATING"]

    # A better record alone moves a team up, and on/off data a player.
    last = teams[-1]["id"]
    edit(con, f"UPDATE calc_team SET W_PCT = 1 WHERE TEAM_ID = {last}")
    assert next(t for t in get("/teams", columns="RATING")["rows"] if t["id"] == last)["RATING"] > teams[-1]["RATING"]
    save(con, "player_on_off", [{"VS_PLAYER_ID": 102, "TEAM_ID": 1, "COURT_STATUS": s, "MIN": 400,
                                 "OFF_RATING": n, "DEF_RATING": 100}
                                for s, n in (("On", 120), ("Off", 90))])
    before = next(r for r in players if r["id"] == 102)["RATING"]
    after = get("/players/102")["stats"]
    assert after["RATING"]["value"] > before
    save(con, "player_shot_defense", [{"CLOSE_DEF_PERSON_ID": p, "PCT_PLUSMINUS": d, "D_FGA": 15}
                                      for p, d in ((101, 0.1), (102, -0.1))],
         const={"DEFENSE_CATEGORY": "Overall"})
    assert get("/players/102")["stats"]["DEFENSE_RATING"]["value"] > after["DEFENSE_RATING"]["value"]


def test_shooting_needs_enough_made_shots(get, con):
    # 15 games: 82 threes in 82 games is one per game.
    edit(con, "UPDATE calc_player SET FG3M = 14 WHERE PLAYER_ID = 101",
         "UPDATE calc_player SET FG3M = 15 WHERE PLAYER_ID = 102")
    ids = [r["id"] for r in get("/players", sort="FG3_PCT", qualified=True)["rows"]]
    assert 101 not in ids and 102 in ids
    stats = get("/players/101")["stats"]
    assert stats["FG3_PCT"]["rank"] is None and stats["FG3_PCT"]["value"] and stats["PTS_PG"]["rank"]


def test_shots_of_one_kind_need_one_attempt_per_team_game(get, con):
    # 15 games. Tracking tables hold averages per game, shot zones hold totals.
    save(con, "player_track_drives", [
        {"PLAYER_ID": p, "PLAYER_NAME": "x", "GP": gp, "DRIVES": 2, "DRIVE_FGA": a, "DRIVE_FG_PCT": pct}
        for p, gp, a, pct in ((101, 10, 1.4, 1.0), (102, 10, 1.5, 0.5), (103, 15, 1.0, 0.4))])
    save(con, "player_shot_zones", [
        {"PLAYER_ID": p, "PLAYER_NAME": "x", "MID_RANGE_FGA": a, "MID_RANGE_FG_PCT": pct}
        for p, a, pct in ((101, 14, 1.0), (102, 15, 0.5), (103, None, None))])
    rows = get("/players", group="track_drives", sort="DRIVE_FG_PCT", qualified=True, percentiles=True)["rows"]
    assert [(r["id"], r["percentiles"]["DRIVE_FG_PCT"]) for r in rows] == [(102, 100.0), (103, 0.0)]
    drives = get("/players/101/stats/track_drives")["stats"]
    assert drives["DRIVE_FG_PCT"] == {"value": 1.0, "rank": None, "of": 2, "percentile": None}
    assert drives["DRIVES"]["rank"] == 1  # only the percentage needs shots
    assert get("/players/101/stats/shot_zones")["stats"]["MID_RANGE_FG_PCT"]["rank"] is None
    assert get("/players/102/stats/shot_zones")["stats"]["MID_RANGE_FG_PCT"]["rank"] == 1

    # 14.6 attempts are enough because averages are rounded, 14.4 are not. Without attempts nobody is ranked.
    save(con, "player_track_drives", [
        {"PLAYER_ID": p, "PLAYER_NAME": "x", "GP": 1, "DRIVE_FGA": a, "DRIVE_FG_PCT": 0.5}
        for p, a in ((101, 14.6), (102, 14.4))])
    ranks = [get(f"/players/{p}/stats/track_drives")["stats"]["DRIVE_FG_PCT"]["rank"] for p in (101, 102)]
    assert ranks == [1, None]
    save(con, "player_track_efficiency", [{"PLAYER_ID": 101, "PLAYER_NAME": "x", "GP": 15, "DRIVE_FG_PCT": 1.0}])
    assert get("/players/101/stats/track_efficiency")["stats"]["DRIVE_FG_PCT"]["rank"] is None


def test_no_percentage_without_a_shot(get, con):
    save(con, "player_shot_zones", [{"PLAYER_ID": p, "PLAYER_NAME": "x", "MID_RANGE_FGA": a, "MID_RANGE_FG_PCT": 0.0}
                                    for p, a in ((101, 0), (102, 20))])
    rows = get("/players", group="shot_zones", columns="MID_RANGE_FG_PCT")["rows"]
    assert {r["id"]: r["MID_RANGE_FG_PCT"] for r in rows if r["id"] in (101, 102)} == {101: None, 102: 0.0}


def test_ranks_ties_and_percentiles(get):
    def deflections(player):
        return get(f"/players/{player}/stats/hustle")["stats"]["DEFLECTIONS"]
    # Of the ranked players two share first place, so one of the two others is worse. 108 has hardly played.
    assert deflections(101) == deflections(103) == {"value": 3.0, "rank": 1, "of": 3, "percentile": 50.0}
    assert deflections(102) == {"value": 1.0, "rank": 3, "of": 3, "percentile": 0.0}
    assert deflections(108) == {"value": 9.0, "rank": None, "of": 3, "percentile": None}
    assert deflections(104)["rank"] is None


def test_tied_for_last_is_the_bottom_percentile(get, con):
    save(con, "player_hustle", [{"PLAYER_ID": p, "PLAYER_NAME": "x", "DEFLECTIONS": d, "PCT_TOV": t}
                                for p, d, t in ((101, 5, 0.1), (102, 0, 0.3), (103, 0, 0.3))])
    stats = get("/players/102/stats/hustle")["stats"]
    assert stats["DEFLECTIONS"] == {"value": 0, "rank": 2, "of": 3, "percentile": 0.0}
    assert stats["PCT_TOV"] == {"value": 0.3, "rank": 2, "of": 3, "percentile": 0.0}
    assert get("/players/101/stats/hustle")["stats"]["PCT_TOV"]["percentile"] == 100.0


def test_spread_has_the_average_and_everyone_who_is_ranked(get):
    # 108 has 9 deflections but hardly played, and 104 has none known, so it is (3 + 3 + 1) / 3.
    answer = get("/spread/players", stat="DEFLECTIONS", group="hustle")
    assert answer["average"] == pytest.approx(7 / 3)
    assert sorted(answer["ranked"][:2]) == [[101, 3.0], [103, 3.0]] and answer["ranked"][2:] == [[102, 1.0]]


@pytest.mark.parametrize("kind, stat, one", [("teams", "DRTG", 2), ("teams", "PTS_PG", 1), ("players", "TS_PCT", 101)])
def test_spread_agrees_with_the_ranks_on_the_pages(get, kind, stat, one):
    ranked = get(f"/spread/{kind}", stat=stat)["ranked"]
    on_page = get(f"/{kind}/{one}")["stats"][stat]
    value = dict(ranked)[one]
    assert (value, len(ranked)) == (on_page["value"], on_page["of"])
    assert [v for _, v in ranked].index(value) + 1 == on_page["rank"]


def test_spread_when_nobody_is_ranked(get, con):
    save(con, "player_hustle", [{"PLAYER_ID": 108, "PLAYER_NAME": "x", "DEFLECTIONS": 5}])
    answer = get("/spread/players", stat="DEFLECTIONS", group="hustle")
    assert (answer["average"], answer["ranked"]) == (None, [])


@pytest.mark.parametrize("kind, params, status", [
    ("players", {"stat": "NOPE"}, 422), ("players", {"stat": "PLAYER_NAME"}, 422), ("players", {}, 422),
    ("players", {"stat": "PTS_PG", "group": "nope"}, 404), ("games", {"stat": "PTS"}, 422)])
def test_spread_of_something_unknown(get, kind, params, status):
    get(f"/spread/{kind}", status, **params)


def test_a_single_ranked_player_has_no_percentile(get, con):
    save(con, "player_hustle", [{"PLAYER_ID": 101, "PLAYER_NAME": "x", "DEFLECTIONS": 5}])
    assert get("/players/101/stats/hustle")["stats"]["DEFLECTIONS"] == {
        "value": 5, "rank": 1, "of": 1, "percentile": None}


def test_answers_follow_the_database(get, con, tmp_path, monkeypatch):
    def deflections():
        return get("/players/101/stats/hustle")["stats"]["DEFLECTIONS"]
    assert (deflections()["value"], deflections()["rank"]) == (3.0, 1)
    edit(con, "UPDATE player_hustle SET DEFLECTIONS = 0 WHERE PLAYER_ID = 101")
    assert (deflections()["value"], deflections()["rank"]) == (0, 3)
    other = tmp_path / "other.sqlite"  # another file, such as a restored backup
    con.execute("VACUUM INTO ?", (str(other),))
    monkeypatch.setenv("NBA_DB", str(other))
    with sqlite3.connect(other) as c:
        c.execute("UPDATE player_hustle SET DEFLECTIONS = 7 WHERE PLAYER_ID = 101")
    c.close()
    assert deflections()["value"] == 7


@pytest.mark.parametrize("put", [shutil.copyfile, os.replace])
def test_replacing_the_database_file(monkeypatch, tmp_path, put):
    path, client = tmp_path / "live.sqlite", TestClient(api.app)
    monkeypatch.setenv("NBA_DB", str(path))

    def write(file, name):
        con = db.connect(file)
        save(con, "calc_team", [{"TEAM_ID": 1, "TEAM_NAME": name, "TEAM_ABBREVIATION": "T", "PTS": 1}])
        db.set_status(con, "team_games", S, ST, 1, 1)
        con.close()

    def name():
        return client.get("/api/teams").json()["rows"][0]["name"]

    write(path, "first")
    assert name() == "first"
    write(path, "saved")
    assert name() == "saved"
    shutil.copyfile(path, tmp_path / "backup.sqlite")  # the main file alone is a complete backup
    write(tmp_path / "new.sqlite", "other")
    put(tmp_path / "new.sqlite", path)
    assert name() == "other"
    write(path, "later")
    assert name() == "later"
    put(tmp_path / "backup.sqlite", path)
    assert name() == "saved"


def test_a_request_keeps_its_version_when_something_is_saved(con):
    def points(season, *tables):
        return {r["PTS"] for table in tables for r in season.table(table)}
    edit(con, "UPDATE calc_team SET PTS = 1", "UPDATE calc_player SET PTS = 1")
    with closing(api.Database()) as before:
        old = api.Season(before, S, ST)
        assert points(old, "calc_team") == {1}
        edit(con, "UPDATE calc_team SET PTS = 2", "UPDATE calc_player SET PTS = 2")
        with closing(api.Database()) as after:
            new = api.Season(after, S, ST)
            assert points(new, "calc_player") == {2}
            assert points(old, "calc_team", "calc_player") == {1}
            assert points(new, "calc_team", "calc_player") == {2}


WRITER = """
import sys, time
from nbastats import db
for i in range(1, 80):
    con = db.connect()
    db.save_slice(con, "numbers", ["N"], [[i]] * 2000, "2026-27", "Regular Season", {})
    con.close()
    time.sleep(0.01)
"""


def test_requests_while_another_program_saves(con):
    """Reading must not disturb SQLite's locks, which on Linux gave crashes and half-saved data."""
    save(con, "numbers", [{"N": 0}] * 2000)
    con.close()

    def request(_):
        with closing(api.Database()) as database:
            first = database.con.execute("SELECT N FROM numbers LIMIT 1").fetchone()[0]
            time.sleep(0.02)
            return first, len(set(r["N"] for r in database.con.execute("SELECT N FROM numbers"))), {
                r["N"] for r in api.Season(database, S, ST).table("numbers")} == {first}
    writer = subprocess.Popen([sys.executable, "-c", WRITER], cwd=Path(__file__).parents[1])
    answers = []
    with ThreadPoolExecutor(4) as pool:
        while writer.poll() is None:
            answers += pool.map(request, range(8))
    assert writer.returncode == 0
    assert {a[1:] for a in answers} == {(1, True)} and len({a[0] for a in answers}) > 5
    assert request(0)[0] == 79


def test_database_from_before_versions_were_stored(get, con):
    with con:
        con.execute("DROP TABLE data_version")
    assert get("/teams/1")["stats"]["PTS"]["value"] != 1
    with con:
        con.execute("UPDATE calc_team SET PTS = 1")
    assert get("/teams/1")["stats"]["PTS"]["value"] == 1  # nothing is kept in memory


def test_recovers_after_a_wrong_path(get, monkeypatch, tmp_path):
    path = os.environ["NBA_DB"]
    monkeypatch.setenv("NBA_DB", str(tmp_path))
    get("/teams", 503)
    monkeypatch.setenv("NBA_DB", path)
    assert get("/teams")["total"] == 4


def test_tables_are_read_once_and_the_cache_is_limited(get, monkeypatch):
    reads = []
    original = api.Season.rows
    monkeypatch.setattr(api.Season, "rows", lambda self, table, *a: reads.append(table) or original(self, table, *a))
    first = get("/players", sort="PTS_PG")
    assert get("/players", sort="PTS_PG") == first and reads.count("calc_player") == 1
    monkeypatch.setattr(api.Cache, "SIZE", 3)
    monkeypatch.setattr(api, "cache", api.Cache())
    assert get("/groups") and len(api.cache.entries) <= 3
    assert get("/players", sort="PTS_PG") == first


def test_simultaneous_requests_while_the_data_changes(get, con):
    def request(_):
        rows = get("/players", columns="PTS")["rows"]
        return len(rows), len({r["PTS"] for r in rows})
    edit(con, "UPDATE calc_player SET PTS = 0")
    with ThreadPoolExecutor(8) as pool:
        answers = pool.map(request, range(40))
        for i in range(1, 10):
            edit(con, f"UPDATE calc_player SET PTS = {i}")
        assert set(answers) == {(32, 1)}  # everyone, and never a mix of two versions
    assert get("/players", columns="PTS")["rows"][0]["PTS"] == 9


def test_missing_names(get, con):
    edit(con, "UPDATE players SET PLAYER_FIRST_NAME = NULL WHERE PERSON_ID = 999")
    save(con, "player_on_off", [{"TEAM_ABBREVIATION": "T1", "VS_PLAYER_ID": 5, "VS_PLAYER_NAME": None, "GP": 1,
                                 "MIN": 1, "OFF_RATING": 1, "DEF_RATING": 1, "NET_RATING": 0}],
         const={"TEAM_ID": 1, "COURT_STATUS": "On"})
    assert get("/players/999")["name"] == "Jones"
    assert get("/teams/1/on-off")["rows"][0]["name"] == ""


def test_games_without_calculated_stats_give_an_empty_table(get, con):
    db.set_status(con, "team_games", S, "Playoffs", 1, 1)
    assert get("/players", season_type="Playoffs", sort="BPM")["rows"] == []


def test_team_page(get, con):
    result = get("/teams/1")
    assert result["name"] == "Team 1" and result["standing"]["record"] == "9-6"
    ratings = [r[0] for r in con.execute("SELECT DRTG FROM calc_team ORDER BY DRTG")]
    assert ratings[result["stats"]["DRTG"]["rank"] - 1] == result["stats"]["DRTG"]["value"]
    assert get("/teams/4")["standing"] is None


def test_standings(get):
    rows = get("/standings")["rows"]
    assert [(r["id"], r["conference_rank"]) for r in rows] == [(3, 1), (2, 2), (1, 3)]
    assert {"name": "Team 3", "team": "T3", "wins": 9, "losses": 6, "streak": "W 2"}.items() <= rows[0].items()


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


def test_players_with_too_few_minutes_get_the_percentile_they_would_have(get, con):
    ranked = [i for (i,) in con.execute("SELECT PLAYER_ID FROM calc_player WHERE PLAYER_ID != 101").fetchall()
              if get(f"/players/{i}")["qualified"]]
    # The others score 1, 2, 3 and so on, and lose the ball as often.
    edit(con, *(f"UPDATE calc_player SET PTS_PG = {n}, TOV_PG = {n} WHERE PLAYER_ID = {i}"
                for n, i in enumerate(ranked, 1)))
    everyone = get("/players/102")["stats"]
    assert not any("would_be" in s for s in everyone.values())
    edit(con, "UPDATE calc_player SET MIN = 30, GP = 2, PTS_PG = 8, TOV_PG = 8, FG3M = 2, FG3_PCT = 0.9 "
              "WHERE PLAYER_ID = 101")
    stats, others = get("/players/101")["stats"], len(ranked)
    assert (stats["PTS_PG"]["rank"], stats["PTS_PG"]["percentile"], stats["PTS_PG"]["of"]) == (None, None, others)
    assert stats["PTS_PG"]["would_be"] == round(100 * 7 / others, 1)  # better than those with 1 to 7
    assert stats["TOV_PG"]["would_be"] == round(100 * (others - 8) / others, 1)  # and than those with 9 or more
    assert stats["FG3_PCT"]["would_be"] == 100  # two in two games are enough, one is not
    edit(con, "UPDATE calc_player SET FG3M = 1 WHERE PLAYER_ID = 101")
    assert "would_be" not in get("/players/101")["stats"]["FG3_PCT"]
    # The ranked players are only compared with each other.
    assert get("/players/102")["stats"]["PTS_PG"]["of"] == others == everyone["PTS_PG"]["of"] - 1


def test_game_log_is_newest_first(get):
    for url in ("/teams/1/games", "/players/101/games"):
        dates = [g["GAME_DATE"] for g in get(url)["rows"]]
        assert len(dates) == 15 and dates == sorted(dates, reverse=True)


def test_game_log_has_the_exact_start_when_it_is_known(get, con, games):
    assert {g["START_UTC"] for g in get("/teams/1/games")["rows"]} == {None}
    newest = get("/teams/1/games")["rows"][0]["GAME_ID"]
    edit(con, f"UPDATE schedule SET GAME_ID = '{newest}' WHERE GAME_ID = 'g1'")
    for url in ("/teams/1/games", "/players/101/games"):
        assert [g["START_UTC"] for g in get(url)["rows"]] == ["2026-12-23T20:00:00Z"] + [None] * 14


def test_game_log_has_the_score_from_the_side_of_the_team(get, con, games):
    newest = get("/teams/1/games")["rows"][0]["GAME_ID"]

    def scores(url):
        return [(g["TEAM_SCORE"], g["OPP_SCORE"]) for g in get(url)["rows"]][:2]
    assert scores("/teams/1/games") == [(None, None)] * 2
    edit(con, f"UPDATE schedule SET GAME_ID = '{newest}' WHERE GAME_ID = 'g1'")  # team 1 at home, 101-102
    assert scores("/teams/1/games") == scores("/players/101/games") == [(101, 102), (None, None)]
    edit(con, "UPDATE schedule SET HOME_TEAM_ID = 2, AWAY_TEAM_ID = 1")
    assert scores("/teams/1/games") == scores("/players/101/games") == [(102, 101), (None, None)]


def test_lineups(get, con):
    base = [{"GROUP_ID": g, "GROUP_NAME": n, "GP": 1, "MIN": m}
            for g, n, m in (("-1-2-", "A - B", 10), ("-101-7-8-9-102-", "J - G - H - I - D", 30), ("-5-6-", "x", 20))]
    save(con, "lineups_base", base, const={"TEAM_ID": 1})
    save(con, "lineups_advanced", [{"GROUP_ID": "-101-7-8-9-102-", "MIN": 999, "NET_RATING": 5.0}],
         const={"TEAM_ID": 1})
    result = get("/teams/1/lineups", min_minutes=15, limit=1)
    assert result["total"] == 2 and len(result["rows"]) == 1
    row = result["rows"][0]
    assert (row["MIN"], row["NET_RATING"]) == (30, 5.0)
    with con:
        con.execute("UPDATE calc_player SET BPM_POSITION = CASE PLAYER_ID WHEN 101 THEN 5 ELSE 1 END")
        con.execute("UPDATE players SET POSITION = CASE PERSON_ID WHEN 101 THEN 'C' ELSE 'G' END")
        db.new_data_version(con)
    rows = get("/teams/1/lineups", min_minutes=15)["rows"]
    assert [r["PLAYERS"] for r in rows] == [  # guard to center, and nothing is known about the others
        [{"id": i, "name": n} for i, n in ((102, "D"), (7, "G"), (8, "H"), (9, "I"), (101, "J"))],
        [{"id": None, "name": "x"}]]  # another number of names than of players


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


def test_on_off_ranks_the_difference_in_the_league(get, con):
    games = {t["id"]: t["GP"] for t in get("/teams", columns="GP")["rows"]}

    def save_sides(players):
        for status in ("On", "Off"):
            save(con, "player_on_off", [
                {"TEAM_ID": team, "TEAM_ABBREVIATION": "T", "VS_PLAYER_ID": p, "VS_PLAYER_NAME": "A", "GP": 5,
                 "MIN": 10 * games[team] - few, "OFF_RATING": 1.0, "DEF_RATING": 1.0,
                 "NET_RATING": net if status == "On" else 0.0} for p, team, net, few in players],
                 const={"COURT_STATUS": status})
    # 103 is best, but one minute short. 101 played for two teams, which count one by one.
    save_sides([(101, 1, 4.0, 0), (101, 2, -3.0, 0), (102, 1, 9.0, 0), (103, 2, 20.0, 1), (104, 2, 4.0, 0)])

    def ranks(url):
        return {(r["player_id"], r["team_id"]): (r["rank"], r["of"]) for r in get(url)["rows"]}
    assert ranks("/players/101/on-off") == {(101, 1): (2, 4), (101, 2): (4, 4)}
    assert ranks("/teams/2/on-off") == {(101, 2): (4, 4), (103, 2): (None, 4), (104, 2): (2, 4)}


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


def test_play_types_are_ranked_among_the_same_play(get, con):
    def save_play(play, side, points):
        save(con, "team_play_types", [{"TEAM_ID": t, "PPP": p} for t, p in points.items()],
             const={"PLAY_TYPE": play, "TYPE_GROUPING": side})
    save_play("Cut", "offensive", {1: 1.1, 2: 0.9, 3: 1.1, 4: None})
    save_play("Cut", "defensive", {1: 1.1, 2: 0.9})
    save_play("Postup", "offensive", {1: 0.8})

    def ranks(team):
        rows = get(f"/teams/{team}/play-types")["rows"]
        return {(r["PLAY_TYPE"], r["TYPE_GROUPING"]): (r["RANK"], r["OF"]) for r in rows}
    assert ranks(1) == {("Cut", "offensive"): (1, 3), ("Cut", "defensive"): (2, 2), ("Postup", "offensive"): (1, 1)}
    assert ranks(2) == {("Cut", "offensive"): (3, 3), ("Cut", "defensive"): (1, 2)}
    assert ranks(4) == {("Cut", "offensive"): (None, 3)}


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


def test_damaged_database(monkeypatch, tmp_path):
    (tmp_path / "bad.sqlite").write_bytes(b"this is not a database" * 100)
    monkeypatch.setenv("NBA_DB", str(tmp_path / "bad.sqlite"))
    assert TestClient(api.app, raise_server_exceptions=False).get("/api/teams").status_code == 503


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
    request = api.Database()
    reader, count = request.con, "SELECT COUNT(*) FROM calc_team"
    assert reader.execute(count).fetchone()[0] == 4
    with con:
        con.execute("DELETE FROM calc_team")
    assert reader.execute(count).fetchone()[0] == 4
    reader.close()


def test_answers_can_be_cached(con):
    assert "max-age" in TestClient(api.app).get("/api/teams").headers["Cache-Control"]


def test_a_few_shots_are_not_the_same_as_none(con, get):
    # Attempts per game are rounded to 0.0 after a few shots in many games.
    save(con, "player_shot_zones", [{"PLAYER_ID": p, "PLAYER_NAME": "x", "MID_RANGE_FGA": 0.0, "MID_RANGE_FG_PCT": pct}
                                    for p, pct in ((101, 1.0), (102, 0.0))])
    rows = get("/players", group="shot_zones", columns="MID_RANGE_FG_PCT")["rows"]
    assert {r["id"]: r["MID_RANGE_FG_PCT"] for r in rows if r["id"] in (101, 102)} == {101: 1.0, 102: None}
