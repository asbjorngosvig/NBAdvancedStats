import pytest

from nbastats import chances, db

S = "2026-27"


def test_strengths_by_hand():
    # Both start from 0 like 6 games, and home from 2.3 like 300. Team 1 won by 14 on neutral ground:
    # 6a + (a - b) = 14 and b = -a, so 8a = 14
    found, home = chances.strengths([(1, 2, 14, 1)])
    assert found == pytest.approx({1: 1.75, 2: -1.75}) and home == pytest.approx(2.3)


def test_most_of_last_season_counts_like_a_few_games():
    assert chances.strengths([], {1: 8, 2: -8})[0] == pytest.approx({1: 5.6, 2: -5.6})
    # 6a + (a - b) = 6 * 5.6 + 0 for a game that ended level, so 8a = 33.6
    assert chances.strengths([(1, 2, 0, 1)], {1: 8, 2: -8})[0] == pytest.approx({1: 4.2, 2: -4.2})


def test_opponents_count():
    # 1 and 3 won by as much, but 1 beat the team that beats everybody else
    games = [(1, 2, 5, 1), (3, 4, 5, 1), *[(2, t, 20, 1) for t in (5, 6, 7)], *[(t, 4, 20, 1) for t in (5, 6, 7)]]
    found, _ = chances.strengths(games)
    assert found[1] > found[3]


def test_playing_at_home_counts():
    found, home = chances.strengths([(1, 2, 2.3, 0)])
    assert found == pytest.approx({1: 0, 2: 0}) and home == pytest.approx(2.3)


@pytest.mark.parametrize("margin, expected", [(0, 0.5), (13, 0.8413), (-13, 0.1587), (90, 0.99), (-90, 0.01)])
def test_chance(margin, expected):
    assert chances.chance(margin) == pytest.approx(expected, abs=1e-4)


@pytest.fixture
def con(tmp_path):
    con = db.connect(tmp_path / "t.sqlite")
    names = ["GAME_ID", "GAME_TYPE", "GAME_DATE", "STATUS", "NEUTRAL", "HOME_TEAM_ID", "AWAY_TEAM_ID", "HOME_SCORE",
             "AWAY_SCORE"]
    db.save_slice(con, "schedule", names, [["a", "Regular Season", "2026-04-01", "final", 1, 1, 2, 114, 100],
                                           ["p", "Playoffs", "2026-05-01", "final", 1, 1, 2, 90, 150]],
                  "2025-26", "All", {})
    db.save_slice(con, "schedule", names, [
        ["b", "Regular Season", "2026-12-20", "final", 1, 1, 2, 100, 100],
        ["c", "Preseason", "2026-10-01", "final", 1, 1, 2, 100, 180],
        ["d", "Regular Season", "2026-12-27", "final", 1, 1, 2, 100, 170],  # on the day itself
        ["e", "Regular Season", "2026-12-28", "scheduled", 0, 1, 2, None, None]], S, "All", {})
    yield con
    con.close()


def test_only_earlier_games_that_count(con):
    # last season 1.75, of which 1.225 is left: 8a = 6 * 1.225
    assert chances.at(con, S, "2026-12-27")[0] == pytest.approx({1: 0.91875, 2: -0.91875})
    assert chances.at(con, S, "2026-10-20")[0] == pytest.approx({1: 1.225, 2: -1.225})
    assert chances.at(con, "2025-26", "2026-04-02")[0] == pytest.approx({1: 1.75, 2: -1.75})
    assert chances.at(con, "2025-26", "2025-10-20")[0] == {}


@pytest.mark.parametrize("changes, expected", [
    ({}, chances.chance(10 + 2)), ({"NEUTRAL": 1}, chances.chance(10)), ({"GAME_TYPE": "Playoffs"}, chances.chance(12)),
    ({"GAME_TYPE": "Preseason"}, None), ({"GAME_TYPE": "All-Star"}, None), ({"AWAY_TEAM_ID": None}, None),
    ({"HOME_TEAM_ID": 99}, None)])
def test_chance_of_the_home_team(changes, expected):
    game = {"GAME_TYPE": "Regular Season", "NEUTRAL": 0, "HOME_TEAM_ID": 1, "AWAY_TEAM_ID": 2, **changes}
    assert chances.of_home_team(game, ({1: 6, 2: -4}, 2, set())) == (expected and pytest.approx(expected))


@pytest.mark.parametrize("weary, margin", [({1}, 10), ({2}, 14), ({1, 2}, 12), ({3}, 12)])
def test_playing_the_day_before_costs_two_points(weary, margin):
    game = {"GAME_TYPE": "Regular Season", "NEUTRAL": 0, "HOME_TEAM_ID": 1, "AWAY_TEAM_ID": 2}
    assert chances.of_home_team(game, ({1: 6, 2: -4}, 2, weary)) == pytest.approx(chances.chance(margin))


def test_who_is_tired(con):
    names = ["GAME_ID", "GAME_TYPE", "GAME_DATE", "STATUS", "HOME_TEAM_ID", "AWAY_TEAM_ID"]
    db.save_slice(con, "schedule", names, [
        ["a", "Regular Season", "2026-12-31", "scheduled", 1, 2], ["b", "Regular Season", "2026-12-31", "final", 3, 4],
        ["c", "Regular Season", "2026-12-31", "postponed", 5, 6], ["d", "All-Star", "2026-12-31", "final", 7, 8],
        ["e", "Regular Season", "2026-12-30", "final", 9, 10]], S, "All", {})
    assert chances.tired(con, S, "2027-01-01") == {1, 2, 3, 4}
    assert chances.at(con, S, "2027-01-01")[2] == {1, 2, 3, 4}


def test_a_part_of_the_threes_is_taken_out(con):
    names = ["GAME_ID", "TEAM_ID", "FG3M", "FG3A"]
    # Team 1 made 15 of 25, 6 more than 36%, and team 2 made 7 of 25, 2 fewer: 24 points, of which a quarter is 6
    db.save_slice(con, "team_games", names, [["b", 1, 15, 25], ["b", 2, 7, 25]], S, "Regular Season", {})
    assert chances.played(con, S, "2026-12-27") == [(1, 2, pytest.approx(-6), 1)]
    assert chances.played(con, "2025-26", "2026-12-27") == [(1, 2, 14, 1)]  # no box scores are kept


@pytest.mark.parametrize("rows", [[["b", 1, 15, 25]], [["b", 1, 15, 25], ["b", 2, None, 25]]])
def test_the_score_is_used_when_threes_are_missing(con, rows):
    db.save_slice(con, "team_games", ["GAME_ID", "TEAM_ID", "FG3M", "FG3A"], rows, S, "Regular Season", {})
    assert chances.played(con, S, "2026-12-27") == [(1, 2, 0, 1)]
