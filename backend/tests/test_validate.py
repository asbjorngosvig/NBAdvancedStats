import pytest

from nbastats import calculate, db
from nbastats.datasets import build_catalog
from nbastats.validate import BOX_SCORE, main, validate

S, ST = "2026-27", "Regular Season"
COLUMNS = ["GAME_ID", "TEAM_ID", "TEAM_NAME", "PLAYER_ID", "GAME_DATE", "WL", "PLUS_MINUS", *BOX_SCORE]


def line(game, team, player, wl, pm, fgm):
    box = dict.fromkeys(BOX_SCORE, 0) | {"FGM": fgm, "FGA": 2 * fgm, "PTS": 2 * fgm}
    return [game, team, f"Team {team}", player, "2026-12-01", wl, pm, *box.values()]


@pytest.fixture
def con(tmp_path):
    """30 teams, 15 games; each team has two players."""
    c = db.connect(tmp_path / "t.sqlite")
    teams, players = [], []
    for g in range(15):
        for team, wl, pm, fgm in ((2 * g + 1, "W", 20, 50), (2 * g + 2, "L", -20, 40)):
            teams.append(line(g, team, None, wl, pm, fgm))
            players += [line(g, team, 10 * team + i, wl, 0, fgm // 2) for i in (0, 1)]
    db.save_slice(c, "team_games", COLUMNS, teams, S, ST, {})
    db.save_slice(c, "player_games", COLUMNS, players, S, ST, {})
    db.save_slice(c, "standings", ["TEAMID", "WINS", "LOSSES"],
                  [[t, t % 2, 1 - t % 2] for t in range(1, 31)], S, ST, {})
    db.save_slice(c, "team_base_totals", ["TEAM_ID", "PTS"],
                  [[t, 100 if t % 2 else 80] for t in range(1, 31)], S, ST, {})
    for table in ("calc_team", "calc_team_last_10"):
        db.save_slice(c, table, ["TEAM_ID", "GP", "W", "L", "PTS"],
                      [[t, 1, t % 2, 1 - t % 2, 100 if t % 2 else 80] for t in range(1, 31)], S, ST, {})
    for table in ("calc_player", "calc_player_last_10"):
        db.save_slice(c, table, ["PLAYER_ID", "GP", "PTS", "FG3M", "FG3A"],
                      [[10 * t + i, 1, 50 if t % 2 else 40, 0, 0] for t in range(1, 31) for i in (0, 1)], S, ST, {})
    db.save_slice(c, "schedule", ["GAME_ID", "GAME_DATE", "STATUS", "HOME_TEAM_ID", "HOME_SCORE",
                                    "AWAY_TEAM_ID", "AWAY_SCORE", "GAME_TYPE"],
                  [[g, "2026-12-01", "final", 2 * g + 2, 80, 2 * g + 1, 100, ST] for g in range(15)]
                  + [[99, "2026-12-02", "scheduled", 1, None, 2, None, ST]], S, "All", {})
    db.save_slice(c, "game_periods", ["GAME_ID", "TEAM_ID", "PERIOD", "PTS"],
                  [[g, t, p, 25 if t % 2 else 20] for g in range(15) for t in (2 * g + 1, 2 * g + 2)
                   for p in (1, 2, 3, 4)], S, "All", {})
    db.set_status(c, "schedule", S, "All", row_count=16)
    for t in range(1, 31):
        db.save_slice(c, "injury_reports", ["GAME_DATE", "REPORTED_AT"], [["2026-12-01", "2026-12-01T23:00:00+00:00"]],
                      S, "All", {"TEAM_ID": t})
    db.set_status(c, "injuries", S, "All", row_count=0)
    db.save_slice(c, "starters", ["GAME_ID", "PLAYER_ID"], [[g, 1] for g in range(15)], S, "All", {})
    db.set_status(c, calculate.STATUS, S, ST, 15)
    have = {"team_games": 30, "player_games": 60, "standings": 30, "team_base_totals": 30}
    for d in build_catalog(list(range(1, 31))):
        db.set_status(c, d.key, S, ST, 15, have.get(d.key, 0))
    yield c
    c.close()


def test_good_data_passes(con, tmp_path):
    assert validate(con, S, ST) == ([], [])
    assert main(["--db", str(tmp_path / "t.sqlite"), "--season", S]) == 0


@pytest.mark.parametrize("sql, message", [
    ("DELETE FROM team_games WHERE TEAM_ID = 1", "29 teams"),
    ("UPDATE team_games SET WL = 'W' WHERE GAME_ID = 0", "2 winners"),
    ("UPDATE team_games SET PLUS_MINUS = 19 WHERE TEAM_ID = 1", "margins sum to -1"),
    ("UPDATE player_games SET PLAYER_ID = 10 WHERE TEAM_ID = 1", "appears 2 times"),
    ("UPDATE player_games SET FGA = 1 WHERE PLAYER_ID = 10", "impossible shooting"),
    ("UPDATE team_games SET PTS = 101 WHERE TEAM_ID = 1", "impossible shooting"),
    ("UPDATE player_games SET GAME_ID = 77 WHERE TEAM_ID = 1", "not in team_games"),
    ("DELETE FROM team_base_totals WHERE TEAM_ID > 10", "team_base_totals: 10 rows, but 30 were downloaded"),
    ("DELETE FROM dataset_status WHERE dataset = 'schedule'", "schedule: never downloaded"),
    ("UPDATE dataset_status SET error = 'timeout' WHERE dataset = 'schedule'", "schedule: timeout"),
    ("DELETE FROM schedule WHERE GAME_ID = 3", "schedule: game 3 team 7 is missing"),
    ("UPDATE schedule SET STATUS = 'live' WHERE GAME_ID = 3", "schedule: game 3 team 7 is live"),
    ("UPDATE schedule SET AWAY_SCORE = 99 WHERE GAME_ID = 3", "with 99 points, 100 in the game log"),
    ("UPDATE schedule SET GAME_ID = 98 WHERE GAME_ID = 99 OR GAME_ID = 98 OR GAME_ID = 14", "listed twice"),
    ("DELETE FROM dataset_status WHERE dataset = 'calculated_stats'", "never calculated"),
    ("UPDATE dataset_status SET error = 'boom' WHERE dataset = 'calculated_stats'", "calculated stats: boom"),
    ("UPDATE dataset_status SET games = 14 WHERE dataset = 'calculated_stats'", "calculated stats: out of date"),
    ("UPDATE calc_team SET PTS = 1 WHERE TEAM_ID = 3", "calc_team: team 3"),
    ("DELETE FROM calc_team WHERE TEAM_ID = 3", "calc_team: team 3"),
    ("UPDATE calc_player SET GP = 2 WHERE PLAYER_ID = 10", "calc_player: 1 players"),
    ("DELETE FROM calc_player WHERE PLAYER_ID IN (10, 11)", "calc_player: 2 players"),
    ("INSERT INTO calc_player (SEASON, SEASON_TYPE, PLAYER_ID, GP) VALUES ('2026-27', 'Regular Season', 5, 1)",
     "calc_player: 1 players"),
    ("UPDATE calc_team_last_10 SET PTS = 1 WHERE TEAM_ID = 3", "calc_team_last_10: 1 rows"),
    ("UPDATE calc_player_last_10 SET GP = 2 WHERE PLAYER_ID = 10", "calc_player_last_10: 1 rows"),
    ("DELETE FROM calc_player_last_10", "calc_player_last_10: 60 rows"),
    ("UPDATE player_games SET AST = 5 WHERE PLAYER_ID = 10", "do not add up to the team in ['AST']"),
    ("DELETE FROM player_games WHERE TEAM_ID = 1", "do not add up"),
    ("UPDATE standings SET WINS = 9 WHERE TEAMID = 1", "9-0 in the standings"),
    ("DELETE FROM standings WHERE TEAMID = 1", "standings: 29 rows"),
    ("DELETE FROM dataset_status WHERE dataset = 'team_hustle'", "team_hustle: never downloaded"),
    ("UPDATE dataset_status SET error = 'timeout' WHERE dataset = 'team_hustle'", "team_hustle: timeout"),
    ("UPDATE dataset_status SET games = 14 WHERE dataset = 'team_hustle'", "out of date (14 of 15 games)"),
])
def test_finds_problems(con, sql, message):
    with con:
        assert con.execute(sql).rowcount
    errors, _ = validate(con, S, ST)
    assert any(message in e for e in errors), errors


def test_wrong_season_totals_are_only_a_warning(con):
    with con:
        con.execute("UPDATE team_base_totals SET PTS = 90 WHERE TEAM_ID = 1")
    errors, warnings = validate(con, S, ST)
    assert not errors and warnings == ["Team 1: 100 points in the game log, 90 in NBA.com's season totals"]


@pytest.mark.parametrize("sql, games", [("UPDATE game_periods SET PTS = 1 WHERE GAME_ID = 3 AND PERIOD = 1", 1),
                                        ("DELETE FROM game_periods WHERE GAME_ID IN (3, 4)", 2),
                                        ("DROP TABLE game_periods", 15)])
def test_quarters_that_do_not_add_up_are_a_warning(con, sql, games):
    with con:
        con.execute(sql)
    errors, warnings = validate(con, S, ST)
    assert not errors and len(warnings) == 1 and f"game_periods: {games} finished games" in warnings[0]


def test_live_games_are_ignored(con):
    with con:
        con.execute("INSERT INTO team_games (SEASON, SEASON_TYPE, GAME_ID, TEAM_ID) VALUES (?, ?, 99, 1)", (S, ST))
        con.execute("UPDATE dataset_status SET row_count = 31 WHERE dataset = 'team_games'")
    assert validate(con, S, ST) == ([], [])


def test_playoffs_need_no_standings_and_fewer_teams(con):
    with con:
        for t in ("team_games", "player_games", "team_base_totals", "calc_team", "calc_player", "calc_team_last_10",
                  "calc_player_last_10", "dataset_status"):
            con.execute(f"UPDATE {t} SET SEASON_TYPE = 'Playoffs'")
        con.execute("DELETE FROM standings")
        con.execute("DELETE FROM dataset_status WHERE dataset = 'standings'")
        for t in ("team_games", "player_games", "team_base_totals"):
            con.execute(f"DELETE FROM {t} WHERE TEAM_ID > 16")
        for last in ("", "_last_10"):
            con.execute(f"DELETE FROM calc_team{last} WHERE TEAM_ID > 16")
            con.execute(f"DELETE FROM calc_player{last} WHERE PLAYER_ID > 169")
        con.execute("UPDATE dataset_status SET games = 8")
        con.execute("UPDATE dataset_status SET season_type = 'All' WHERE dataset IN ('schedule', 'injuries')")
        for t, n in (("team_games", 16), ("player_games", 32), ("team_base_totals", 16)):
            con.execute("UPDATE dataset_status SET row_count = ? WHERE dataset = ?", (n, t))
    assert validate(con, S, "Playoffs") == ([], [])


def test_rows_are_counted_per_dataset_in_shared_tables(con):
    a, b = [d for d in build_catalog([1]) if d.table == "team_play_types"][:2]
    for d in (a, b):
        db.save_slice(con, d.table, ["TEAM_ID"], [[1], [2]], S, ST, d.const)
        db.set_status(con, d.key, S, ST, 15, 2)
    assert validate(con, S, ST) == ([], [])
    db.save_slice(con, b.table, ["TEAM_ID"], [[1]], S, ST, b.const)
    assert validate(con, S, ST) == ([f"{b.key}: 1 rows, but 2 were downloaded"], [])


def test_wrong_path_is_reported_and_creates_nothing(tmp_path, capsys):
    path = tmp_path / "typo.sqlite"
    assert main(["--db", str(path)]) == 1
    assert "does not exist" in capsys.readouterr().out and not path.exists()


def test_missing_season_is_an_error(con, tmp_path, capsys):
    assert main(["--db", str(tmp_path / "t.sqlite"), "--season", "1990-91"]) == 1
    assert "no game logs" in capsys.readouterr().out


@pytest.mark.parametrize("sql, message", [
    ("DELETE FROM injury_reports WHERE TEAM_ID > 28", "injuries: 2 teams have played since"),
    ("UPDATE injury_reports SET GAME_DATE = '2026-11-30' WHERE TEAM_ID = 1", "injuries: 1 teams have played since"),
    ("DROP TABLE injury_reports", "injuries: 30 teams have played since"),
    ("DELETE FROM dataset_status WHERE dataset = 'injuries'", "injuries: never downloaded"),
    ("UPDATE dataset_status SET error = 'timeout' WHERE dataset = 'injuries'", "injuries: timeout")])
def test_old_injury_reports_are_a_warning(con, sql, message):
    with con:
        con.execute(sql)
    errors, warnings = validate(con, S, ST)
    assert errors == [] and len(warnings) == 1 and warnings[0].startswith(message)


def test_guests_from_other_leagues_need_no_injury_report(con):
    db.save_slice(con, "schedule", ["GAME_ID", "GAME_DATE", "STATUS", "HOME_TEAM_ID", "HOME_SCORE", "AWAY_TEAM_ID",
                                    "AWAY_SCORE", "GAME_TYPE"],
                  [["pre", "2026-10-05", "final", 50015, 80, 1, 100, "Preseason"]], S, "Guests", {})
    db.save_slice(con, "game_periods", ["GAME_ID", "TEAM_ID", "PERIOD", "PTS"],
                  [["pre", 50015, 1, 80], ["pre", 1, 1, 100]], S, "Guests", {})
    assert validate(con, S, ST) == ([], [])


def test_games_without_starters_are_a_warning(con):
    with con:
        con.execute("DELETE FROM starters WHERE GAME_ID < 2")
    assert validate(con, S, ST) == ([], ["starters: 2 finished games have no starters"])
