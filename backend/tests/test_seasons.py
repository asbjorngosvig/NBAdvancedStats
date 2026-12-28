"""Stats of the last ten games and of earlier seasons: the numbers, and what the API answers."""
import shutil

import pandas as pd
import pytest
from calc_league import make_league, round_robin
from fastapi.testclient import TestClient

from nbastats import api, calculate, db, history
from nbastats.calc.common import BOX
from nbastats.calc.player import calc_player
from nbastats.calc.recent import recent_players, recent_teams
from nbastats.calc.team import calc_team

S, OLD, ST = "2026-27", "2025-26", "Regular Season"


def game(number, sides, day=None):
    """Two teams of five who all play the whole game. Everyone has the points given for the team."""
    teams, players = [], []
    for team, (points, other) in sides.items():
        ids = {"GAME_ID": f"g{number:02}", "GAME_DATE": day or f"2026-11-{number:02}", "TEAM_ID": team,
               "TEAM_ABBREVIATION": f"T{team}", "WL": "W" if points > other else "L"}
        box = dict.fromkeys(BOX, 1) | {"PTS": points, "FGM": points // 2, "FGA": points, "FTM": 0, "FTA": 0,
                                       "FG3M": 0, "FG3A": 0, "REB": 2}
        for i in range(5):
            players.append({**ids, "PLAYER_ID": team * 10 + i, "PLAYER_NAME": "x", "MIN": 48, **box})
        teams.append({**ids, "TEAM_NAME": f"Team {team}", "MIN": 240, **{c: 5 * box[c] for c in BOX}})
    return teams, players


# --- The numbers ---

def test_last_ten_games_of_a_team_calculated_by_hand():
    """Team 1 plays team 2 in 12 games: it loses the first two by 10 and wins the others by 20."""
    teams = pd.DataFrame([r for n in range(1, 13) for r in game(n, {1: (20, 22), 2: (22, 20)} if n < 3 else
                                                                {1: (24, 20), 2: (20, 24)})[0]])
    t = recent_teams(teams, calc_team(teams))
    assert (t.GP[1], t.W[1], t.L[1], t.PTS[1], t.OPP_PTS[1]) == (10, 10, 0, 1200, 1000)
    assert (t.MOV[1], t.PTS_PG[1]) == (20, 120)
    # Over the season team 1 wins by (10 x 20 - 2 x 10) / 12 = 15, so the teams are worth +7.5 and -7.5.
    assert (t.SOS[1], t.SRS[1], t.SRS[2]) == pytest.approx((-7.5, 12.5, -12.5))


def test_fewer_than_ten_games_are_the_whole_season():
    teams, players, positions = make_league(round_robin(rounds=3))  # nine games each
    season = calc_team(teams)
    # The adjustment for opponents is a best fit in the season, so these can be off by a little.
    adjusted = ["ADJ_ORTG", "ADJ_DRTG", "ADJ_NETRTG", "BPM", "OBPM", "DBPM", "VORP"]
    for ours, theirs in ((recent_teams(teams, season), season),
                         (recent_players(players, teams, season, positions), calc_player(players, season, positions))):
        pd.testing.assert_frame_equal(ours, theirs, atol=0.2)
        same = [c for c in ours if c not in adjusted]
        pd.testing.assert_frame_equal(ours[same], theirs[same])


def test_player_is_compared_to_the_team_in_the_same_games():
    """Player 101 misses the last 5 of 15 games, so his last ten are the first ten of the team."""
    teams, players, positions = make_league(round_robin())
    of_team = sorted(teams[teams.TEAM_ID == 1].GAME_ID)
    players = players[~((players.PLAYER_ID == 101) & players.GAME_ID.isin(of_team[10:]))]
    p = recent_players(players, teams, calc_team(teams), positions).loc[101]
    his, team = players[players.PLAYER_ID == 101], teams[(teams.TEAM_ID == 1) & teams.GAME_ID.isin(of_team[:10])]
    assert (10, his.PTS.sum(), 380) == (p.GP, p.PTS, p.MIN)

    def plays(f):
        return (f.FGA + 0.44 * f.FTA + f.TOV).sum()
    assert pytest.approx(100 * plays(his) / (380 / (2400 / 5) * plays(team))) == p.USG_PCT
    assert pytest.approx(100 * his.AST.sum() / (380 / 480 * team.FGM.sum() - his.FGM.sum())) == p.AST_PCT
    # A teammate who played everything is measured in the last ten games of the team.
    other = recent_players(players, teams, calc_team(teams), positions).loc[102]
    last = players[(players.PLAYER_ID == 102) & players.GAME_ID.isin(of_team[5:])]
    assert (10, last.PTS.sum()) == (other.GP, other.PTS)


def test_last_ten_of_a_traded_player_are_for_both_teams():
    teams, players, positions = make_league(round_robin(), traded=True)  # 7 or 8 games for each team
    p = recent_players(players, teams, calc_team(teams), positions).loc[101]
    own = players[players.PLAYER_ID == 101].sort_values(["GAME_DATE", "GAME_ID"]).tail(10)
    assert (10, "T1, T2", 2, own.PTS.sum()) == (p.GP, p.TEAMS, p.TEAM_ID, p.PTS)
    share = sum(38 / 240 * 5 * len(g) * teams[(t == teams.TEAM_ID) & teams.GAME_ID.isin(g.GAME_ID)]
                .eval("FGA + 0.44 * FTA + TOV").mean() for t, g in own.groupby("TEAM_ID"))
    assert pytest.approx(100 * own.eval("FGA + 0.44 * FTA + TOV").sum() / share) == p.USG_PCT


def test_a_player_without_minutes_has_no_rates():
    teams, players, positions = make_league(round_robin())
    players.loc[players.PLAYER_ID == 108, ["MIN", *BOX]] = 0
    p = recent_players(players, teams, calc_team(teams), positions)
    assert p.loc[108, ["PER", "BPM", "WS", "USG_PCT"]].isna().all() and p.PER.notna().sum() == 31


# --- The API ---

@pytest.fixture(scope="module")
def path(tmp_path_factory):
    """15 games per team now, and an earlier season from the game logs only. Player 408 only played then, and 407 only
    plays now. Player 101 has not played in the last games of his team."""
    path = tmp_path_factory.mktemp("two") / "t.sqlite"
    con = db.connect(path)
    teams, players, positions = make_league(round_robin())
    players = players[(players.PLAYER_ID != 408) & ~((players.PLAYER_ID == 101) & (players.GAME_ID > "g019"))]
    for frame in (teams, players):
        frame["MATCHUP"] = "T1 vs. T2"

    def save(table, rows):
        db.save_slice(con, table, list(rows[0]), [list(r.values()) for r in rows], S, ST, {})
        db.set_status(con, table, S, ST, 30, len(rows))
    save("team_games", teams.to_dict("records"))
    save("player_games", players.to_dict("records"))
    save("players", [{"PERSON_ID": int(p), "PLAYER_FIRST_NAME": "P", "PLAYER_LAST_NAME": str(p),
                      "TEAM_ID": int(p) // 100, "TEAM_ABBREVIATION": f"T{p // 100}", "POSITION": pos,
                      "FROM_YEAR": "2025", "JERSEY_NUMBER": "7"}
                     for p, pos in positions.items() if p != 408])
    save("standings", [{"TEAMID": t, "CONFERENCE": "West", "PLAYOFFRANK": t, "WINS": 9, "LOSSES": 6, "RECORD": "9-6"}
                       for t in (1, 2, 3, 4)])
    for kind in ("team", "player"):
        ids = (1, 2, 3, 4) if kind == "team" else [int(p) for p in positions.index]
        save(f"{kind}_hustle", [{f"{kind.upper()}_ID": i, f"{kind.upper()}_NAME": "x", "DEFLECTIONS": 1.5}
                                for i in ids])
        save(f"{kind}_play_types", [{f"{kind.upper()}_ID": i, "PLAY_TYPE": "Cut", "TYPE_GROUPING": "offensive",
                                     "PPP": 1.0} for i in ids])
    save("lineups_base", [{"TEAM_ID": 1, "GROUP_ID": "-1-2-", "GROUP_NAME": "A - B", "MIN": 50}])
    save("player_on_off", [{"TEAM_ID": 1, "TEAM_ABBREVIATION": "T1", "VS_PLAYER_ID": 101, "VS_PLAYER_NAME": "P",
                            "COURT_STATUS": s, "GP": 1, "MIN": 1, "OFF_RATING": 1, "DEF_RATING": 1, "NET_RATING": 0}
                           for s in ("On", "Off")])
    assert calculate.run(con, S, ST, lambda m: None)
    teams, players, positions = make_league(round_robin(), seed=2)
    history.store_index(con, pd.DataFrame([{
        "PERSON_ID": int(p), "PLAYER_FIRST_NAME": "P", "PLAYER_LAST_NAME": str(p), "POSITION": pos, "HEIGHT": "6-9",
        "FROM_YEAR": "2025", "TEAM_ID": 9} for p, pos in [*positions.items(), (999, "G")]]))
    team, player = history.season_stats(OLD, teams, players, positions, allow_fewer=True, log=lambda m: None)
    history.store(con, OLD, team, player.drop(407))
    con.close()
    return path


@pytest.fixture
def get(path, tmp_path, monkeypatch):
    monkeypatch.setenv("NBA_DB", str(shutil.copy(path, tmp_path)))
    client = TestClient(api.app)

    def get(url, status=200, /, **params):
        response = client.get("/api" + url, params=params)
        assert response.status_code == status, response.text
        return response.json()
    return get


def test_status_tells_what_can_be_chosen(get):
    assert [(s["season"], s["games"], s["complete"], s["last_10"]) for s in get("/status")["seasons"]] == [
        (S, 30, True, True), (OLD, 30, False, False)]


def test_this_season_stays_the_default(get):
    for url in ("/teams", "/players", "/teams/1", "/players/101", "/standings", "/search", "/groups"):
        answer = get(url, **({"q": "p"} if url == "/search" else {}))
        assert (answer["season"], answer["last_10"]) == (S, False), url
    assert get("/players/102")["stats"]["GP"]["value"] == 15


def test_last_ten_games(get):
    rows = {r["id"]: r for r in get("/players", last_10=True, columns="GP,PTS")["rows"]}
    assert {r["GP"] for r in rows.values()} == {10}
    assert rows[102]["PTS"] == sum(g["PTS"] for g in get("/players/102/games")["rows"][:10])
    assert {r["GP"] for r in get("/teams", last_10=True, columns="GP")["rows"]} == {10}
    log = get("/players/102/games", last_10=True)["rows"]
    assert len(log) == 10 and log == get("/players/102/games")["rows"][:10]


def test_nothing_of_the_whole_season_is_shown_as_the_last_ten_games(get):
    """Everything NBA.com only has for whole seasons is left out, and so are the ratings, which need it."""
    stats = {s["stat"] for s in get("/groups", last_10=True)["players"]["calculated"]}
    assert "BPM" in stats and not {"RATING", "OFFENSE_RATING"} & stats
    assert get("/groups", last_10=True)["players"]["hustle"] == []
    assert get("/players", group="hustle", last_10=True)["rows"] == [] != get("/players", group="hustle")["rows"]
    get("/players", 422, columns="RATING", last_10=True)
    get("/teams", 422, columns="RATING", last_10=True)
    get("/players/101/stats/hustle", 404, last_10=True)
    get("/compare/players", 404, ids="101,102", group="hustle", last_10=True)
    for url in ("/players/101/play-types", "/players/101/on-off", "/teams/1/lineups", "/teams/1/play-types",
                "/standings"):
        assert get(url)["rows"] and get(url, last_10=True)["rows"] == [], url
    assert "RATING" not in get("/players/102", last_10=True)["stats"]


def test_minimums_fit_ten_games(get, monkeypatch):
    """100 minutes, and for FG% 300 x 10 / 82 = 36.6 made shots, whatever the player did in the season."""
    con = db.connect()
    with con:
        con.execute("UPDATE calc_player_last_10 SET MIN = 99 WHERE PLAYER_ID = 101")
        con.execute("UPDATE calc_player_last_10 SET MIN = 100, FGM = 36 WHERE PLAYER_ID = 102")
        con.execute("UPDATE calc_player_last_10 SET MIN = 100, FGM = 37 WHERE PLAYER_ID = 103")
        db.new_data_version(con)
    con.close()
    ranks = {i: get(f"/players/{i}", last_10=True)["stats"] for i in (101, 102, 103)}
    assert [ranks[i]["PTS_PG"]["rank"] is not None for i in ranks] == [False, True, True]
    assert [ranks[i]["FG_PCT"]["rank"] is not None for i in ranks] == [False, False, True]


def test_facts_and_career_do_not_change_with_the_last_ten_games(get):
    now, recent = get("/players/102"), get("/players/102", last_10=True)
    assert recent["career"] == now["career"] and recent["career"]["games"] == 30
    assert (recent["number"], recent["seasons"]) == ("7", [S, OLD])
    assert get("/teams/1", last_10=True)["standing"] == get("/teams/1")["standing"] is not None


def test_awards_count_the_whole_season_also_for_the_last_ten_games(get):
    eligible = {r["id"] for r in get("/players", award_eligible_only=True)["rows"]}
    assert 101 not in eligible and 102 in eligible
    assert {r["id"] for r in get("/players", award_eligible_only=True, last_10=True)["rows"]} == eligible
    get("/players", 422, award_eligible_only=True, season=OLD)  # no game logs


def test_earlier_season(get):
    rows = {r["id"]: r for r in get("/players", season=OLD, columns="GP,BPM", percentiles=True)["rows"]}
    assert len(rows) == 31 and 408 in rows and 407 not in rows and rows[408]["percentiles"]["BPM"] is not None
    get("/players", 422, columns="RATING", season=OLD)  # needs on/off and defended shots
    assert get("/players", group="hustle", season=OLD)["rows"] == []
    assert get("/players/102/games", season=OLD)["rows"] == get("/standings", season=OLD)["rows"] == []
    assert get("/teams/1", season=OLD)["standing"] is None
    get("/players", 404, season=OLD, last_10=True)
    get("/players", 404, season="1999-00")


def test_schedules_of_other_seasons_do_not_make_seasons(get):
    """The schedule of last season is kept for the games between two teams, also when nothing else of it is."""
    before = get("/status")["seasons"]
    con = db.connect()
    for season in ("2024-25", OLD, "2027-28"):
        row = [f"s{season}", f"{season[:4]}-11-01", "final"]
        db.save_slice(con, "schedule", ["GAME_ID", "GAME_DATE", "STATUS"], [row],
                      season, "All", {})
        db.set_status(con, "schedule", season, "All", row_count=1)
    con.commit()
    assert get("/status")["seasons"] == before
    assert get("/players")["season"] == get("/teams", last_10=True)["season"] == S
    assert get("/teams/1/games", season=OLD)["rows"] == []
    get("/teams", 404, season="2024-25")
    assert history.newest_season(con) == S


def test_teams_have_the_same_rating_when_their_season_is_over(get, path):
    """Nothing is missing for it, so it must not matter that the game logs are gone."""
    before = {r["id"]: r["RATING"] for r in get("/teams", columns="RATING")["rows"]}
    con = db.connect()
    logs = [calculate.finished(pd.DataFrame([dict(r) for r in con.execute(f"SELECT * FROM {t}")]))
            for t in ("team_games", "player_games")]
    positions = calculate.read_positions(con, S, ST)
    # Without 101's missing games the players do not add up to the team, which only the download checks.
    team, player = calculate.season_stats(*logs, positions)
    form = history.rating.form(team.reset_index().to_dict("records"), logs[0].to_dict("records"))
    history.store(con, "2024-25", team.assign(FORM=pd.Series(form)), player)
    con.close()
    after = {r["id"]: r["RATING"] for r in get("/teams", columns="RATING", season="2024-25")["rows"]}
    assert after == pytest.approx(before) and len(set(before.values())) == 4
    assert "FORM" not in {s["stat"] for s in get("/groups", season="2024-25")["teams"]["calculated"]}


def test_player_who_left_or_had_not_begun(get):
    old = get("/players/408", season=OLD)
    assert (old["name"], old["team"], old["height"], old["number"]) == ("P408", "T4", "6-9", None)
    assert old["seasons"] == [OLD] and old["career"]["games"] == 15
    gone = get("/players/408")  # not in the league now, but known
    assert (gone["name"], gone["stats"], gone["team"], gone["seasons"]) == ("P 408", {}, None, [OLD])
    early = get("/players/407", season=OLD)
    assert (early["stats"], early["seasons"]) == ({}, [S])
    get("/players/999", 404)  # nothing to show in any season
    assert [p["id"] for p in get("/search", q="p408", season=OLD)["players"]] == [408]
    assert get("/search", q="p408")["players"] == []


def test_career_until_the_chosen_season(get):
    assert get("/players/102", season=OLD)["career"]["games"] == 15
    assert get("/players/102")["career"]["games"] == 30


def season_logs(points, shots=10, threes=2, minutes=48, traded=False):
    """Three games of T1 against T2, where the first player of T1 has these numbers and all others have the usual."""
    teams, players = zip(*(game(n, {1: (24, 20), 2: (20, 24)}) for n in (1, 2, 3)), strict=True)
    teams, players = pd.DataFrame(sum(teams, [])), pd.DataFrame(sum(players, []))
    mine = players.PLAYER_ID == 10
    players.loc[mine, ["PTS", "FGA", "FGM", "FG3A", "FG3M", "MIN", "REB", "AST"]] = [
        [p, shots, shots // 2, threes, threes // 2, minutes, 6, n] for n, p in enumerate(points)]
    if traded:  # the last game is for the other team, in the place of one of its players
        last = players.GAME_ID == "g03"
        players = players[~(last & (players.PLAYER_ID == 20))]
        players.loc[last & mine, ["TEAM_ID", "TEAM_ABBREVIATION", "WL"]] = [2, "T2", "L"]
    return teams, players, pd.Series("G", index=sorted(players.PLAYER_ID.unique()))


def test_season_by_season_calculated_by_hand(get):
    """Player 10 plays in 2023-24 for two teams, not in 2024-25, and in 2025-26 without a shot."""
    con = db.connect()
    for season, logs in (("2023-24", season_logs([10, 20, 33], traded=True)),
                         ("2025-26", season_logs([0, 0, 3], shots=0, threes=0, minutes=20))):
        history.store(con, season, *calculate.season_stats(*logs, log=lambda m: None))
    con.close()
    late, early = get("/players/10/seasons")["rows"]
    assert (late["season"], late["teams"]) == ("2025-26", ["T1"])
    assert (early["season"], early["teams"]) == ("2023-24", ["T1", "T2"])
    s = early["stats"]
    assert [s[c] for c in ("GP", "MIN_PG", "PTS_PG", "REB_PG", "AST_PG")] == [3, 48, 21, 6, 1]
    assert (s["FG_PCT"], s["FG3_PCT"]) == (0.5, 0.5)  # 15 of 30, and 3 of 6
    assert s["TS_PCT"] == pytest.approx(63 / (2 * 30))  # no free throws
    s = late["stats"]
    assert [s[c] for c in ("GP", "MIN_PG", "PTS_PG")] == [3, 20, 1]
    assert [s[c] for c in ("FG_PCT", "FG3_PCT", "TS_PCT")] == [None] * 3  # and not 0%


def test_season_by_season_agrees_with_the_pages_of_the_seasons_and_the_career(get):
    rows = get("/players/102/seasons")["rows"]
    assert [r["season"] for r in rows] == [S, OLD]
    for r in rows:
        page = get("/players/102", season=r["season"])
        assert r["stats"] == {c: page["stats"][c]["value"] for c in r["stats"]}
    career = get("/players/102")["career"]
    assert set(rows[0]["stats"]) <= set(career["stats"]) and sum(r["stats"]["GP"] for r in rows) == career["games"]
    first = get("/players/102", season=OLD)["career"]["stats"]  # one season is a career until then
    assert rows[1]["stats"] == pytest.approx({c: first[c] for c in rows[1]["stats"]}, abs=1e-3)


def test_season_by_season_is_the_same_whatever_is_chosen(get):
    rows = get("/players/102/seasons")["rows"]
    assert get("/players/102/seasons", season=OLD)["rows"] == get("/players/102/seasons", last_10=True)["rows"] == rows
    assert [r["season"] for r in get("/players/408/seasons")["rows"]] == [OLD]  # has left
    assert [r["season"] for r in get("/players/407/seasons")["rows"]] == [S]  # a rookie
    assert get("/players/999/seasons")["rows"] == []
    get("/players/0/seasons", 422)
    con = db.connect()
    with con:  # only the regular season counts
        con.execute("UPDATE calc_player SET SEASON_TYPE = 'Playoffs' WHERE SEASON = ?", (OLD,))
    assert [r["season"] for r in get("/players/102/seasons")["rows"]] == [S]
    with con:
        con.execute("DROP TABLE calc_player")
    assert get("/players/102/seasons")["rows"] == []
    con.close()


def test_databases_without_last_ten_games(get):
    con = db.connect()
    with con:
        con.execute("DROP TABLE calc_team_last_10")
        con.execute("UPDATE dataset_status SET updated_at = '2026-01-01' WHERE dataset != 'calculated_stats'")
        db.new_data_version(con)
    get("/players", 404, last_10=True)
    assert get("/status")["seasons"][0]["last_10"] is False
    assert calculate.outdated(con, S, ST) and calculate.run(con, S, ST, lambda m: None)
    assert get("/players", last_10=True)["rows"] and not calculate.outdated(con, S, ST)
    con.close()


def test_only_the_seasons_used_last_stay_in_memory():
    cache, loaded = api.Cache(), []

    def ask(season):
        return cache.get(("v",), ("rows", "calc_team", season), lambda: loaded.append(season) or season)
    cache.get(("v",), ("without a season", ST), lambda: 1)
    for season in ("now", "a", "b", "now", "c", "d", "now", "e", "now"):
        assert ask(season) == season
    assert loaded == ["now", "a", "b", "c", "d", "e"]
    assert ask("b") and loaded[-1] == "e" and ask("a") and loaded[-1] == "a"  # only a was forgotten
    assert ("without a season", ST) in cache.entries


def test_conference_and_age_are_known_for_this_season_only(get):
    with db.connect() as con:
        db.save_slice(con, "player_base", ["PLAYER_ID", "AGE"], [[101, 22.0], [201, 30.0]], S, ST, {})
    assert len(get("/players", last_10=True, conference="West")["rows"]) == len(get("/players", last_10=True)["rows"])
    assert get("/players", last_10=True, conference="East")["rows"] == []
    assert [r["id"] for r in get("/players", last_10=True, min_age=25)["rows"]] == [201]
    assert "not known" in get("/players", 422, season=OLD, conference="West")["detail"]
    assert "not known" in get("/players", 422, season=OLD, max_age=25)["detail"]


# --- Careers beside each other ---

def careers(get, ids, **params):
    return {p["id"]: p for p in get("/careers", ids=ids, **params)["players"]}


def test_careers_begin_with_the_first_season(get):
    answer = get("/careers", ids="407,102,999,408", columns="PTS_PG,PTS,GP")
    assert [p["id"] for p in answer["players"]] == [407, 102, 408]  # in this order, without the one who never played
    rookie, both, left = answer["players"]
    assert [r["season"] for r in both["rows"]] == [OLD, S] and (both["began"], both["complete"]) == (OLD, True)
    assert [r["season"] for r in left["rows"]] == [OLD] and left["complete"]  # not in the league now
    assert [r["season"] for r in rookie["rows"]] == [S]
    for r in both["rows"]:
        page = get("/players/102", season=r["season"])["stats"]
        assert r["stats"] == {c: pytest.approx(page[c]["value"], abs=1e-3) for c in ("PTS_PG", "PTS", "GP")}
    assert get("/careers", ids="102", season=OLD)["players"][0]["rows"][0]["season"] == OLD


@pytest.mark.parametrize(("began", "expected"), [
    ("2025", (OLD, True)), ("2026", (S, True)), ("2024", ("2024-25", False)), ("1996", ("1996-97", False)),
    (None, (None, False)), ("", (None, False)), ("0", (None, False))])
def test_careers_from_before_the_first_season_are_not_complete(get, began, expected):
    con = db.connect()
    with con:
        con.execute("UPDATE players SET FROM_YEAR = ? WHERE PERSON_ID = 102", (began,))
        con.execute("UPDATE all_players SET FROM_YEAR = ? WHERE PERSON_ID IN (102, 408)", (began,))
        db.new_data_version(con)
    con.close()
    found = careers(get, "102,408")
    assert (found[102]["began"], found[102]["complete"]) == expected
    assert (found[408]["began"], found[408]["complete"]) == expected  # known from the list of everyone


def test_careers_with_a_missed_season_and_two_teams(get):
    con = db.connect()
    for season, logs in (("2023-24", season_logs([10, 20, 33], traded=True)), ("2024-25", make_league(round_robin())),
                         (OLD, season_logs([0, 0, 3], shots=0, threes=0, minutes=20))):
        history.store(con, season, *calculate.season_stats(*logs, log=lambda m: None))
    history.store_index(con, pd.DataFrame([{"PERSON_ID": 10, "PLAYER_FIRST_NAME": "A", "PLAYER_LAST_NAME": "B",
                                            "FROM_YEAR": "2023"}]))
    con.close()
    player = careers(get, "10", columns="PTS,TS_PCT")[10]
    assert player["complete"] and [(r["season"], r["teams"], r["stats"]["PTS"]) for r in player["rows"]] == [
        ("2023-24", ["T1", "T2"], 63), (OLD, ["T1"], 3)]
    assert player["rows"][1]["stats"]["TS_PCT"] is None  # no shots, and not 0%


@pytest.mark.parametrize(("games", "unfinished"), [
    ([], None), ([("Regular Season", "final")], None), ([("Regular Season", "final"), ("Playoffs", "scheduled")], None),
    ([("Regular Season", "final"), ("Regular Season", "scheduled")], S), ([("Regular Season", "live")], S)])
def test_a_season_with_games_left_is_not_finished(get, games, unfinished):
    con = db.connect()
    with con:
        con.execute("DROP TABLE IF EXISTS schedule")
    if games:
        db.save_slice(con, "schedule", ["GAME_ID", "GAME_TYPE", "STATUS"],
                      [[str(i), *g] for i, g in enumerate(games)], S, "All", {})
    con.close()
    assert get("/careers", ids="102")["unfinished"] == unfinished
    assert get("/careers", ids="102", season=OLD)["unfinished"] is None


def test_careers_of_nobody_and_wrong_questions(get):
    assert get("/careers", ids="999")["players"] == []
    get("/careers", 422)
    for ids in ("", "a", ",".join(map(str, range(1, 12))), "999999999999999999"):
        get("/careers", 422, ids=ids)
    for columns in ("NOPE", "PLAYER_NAME", ""):
        get("/careers", 422, ids="102", columns=columns)
    con = db.connect()
    with con:
        con.execute("DROP TABLE calc_player")
    con.close()
    assert get("/careers", ids="102")["players"] == []
