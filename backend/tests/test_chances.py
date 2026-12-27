import pytest

from nbastats import chances, db

S = "2026-27"


def test_strengths_by_hand():
    # Both start from 0 like 6 games, and home from 2.3 like 300. Team 1 won by 14 on neutral ground:
    # 6a + (a - b) = 14 and b = -a, so 8a = 14
    found, home = chances.strengths([(1, 2, 14, 1)])
    assert found == pytest.approx({1: 1.75, 2: -1.75}) and home == pytest.approx(2.3)


def test_last_season_counts_half_like_a_few_games():
    assert chances.strengths([], {1: 8, 2: -8})[0] == pytest.approx({1: 4, 2: -4})
    # 6a + (a - b) = 6 * 4 + 0 for a game that ended level, so 8a = 24
    assert chances.strengths([(1, 2, 0, 1)], {1: 8, 2: -8})[0] == pytest.approx({1: 3, 2: -3})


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
    # last season 1.75, half of it is 0.875: 8a = 6 * 0.875
    assert chances.at(con, S, "2026-12-27")[0] == pytest.approx({1: 0.65625, 2: -0.65625})
    assert chances.at(con, S, "2026-10-20")[0] == pytest.approx({1: 0.875, 2: -0.875})
    assert chances.at(con, "2025-26", "2026-04-02")[0] == pytest.approx({1: 1.75, 2: -1.75})
    assert chances.at(con, "2025-26", "2025-10-20")[0] == {}


@pytest.mark.parametrize("changes, expected", [
    ({}, chances.chance(10 + 2)), ({"NEUTRAL": 1}, chances.chance(10)), ({"GAME_TYPE": "Playoffs"}, chances.chance(12)),
    ({"GAME_TYPE": "Preseason"}, None), ({"GAME_TYPE": "All-Star"}, None), ({"AWAY_TEAM_ID": None}, None),
    ({"HOME_TEAM_ID": 99}, None)])
def test_chance_of_the_home_team(changes, expected):
    game = {"GAME_TYPE": "Regular Season", "NEUTRAL": 0, "HOME_TEAM_ID": 1, "AWAY_TEAM_ID": 2, **changes}
    assert chances.of_home_team(game, ({1: 6, 2: -4}, 2)) == (expected and pytest.approx(expected))
