import math

import pytest

from nbastats import rating


def player(id_, **changes):
    return {"PLAYER_ID": id_, "GP": 20, "MIN": 300, "BPM": 0.0, "VORP": 0.5, "WS": 1.0, "PER": 15.0,
            "PTS": 100, "AST": 20, "TOV": 10, **changes}


def side(player_id, status, net, team=1, minutes=1000):
    return {"VS_PLAYER_ID": player_id, "TEAM_ID": team, "COURT_STATUS": status, "NET_RATING": net, "MIN": minutes}


def test_weights_add_up_to_one():
    assert sum(rating.PLAYER_WEIGHTS.values()) == pytest.approx(1)
    assert sum(rating.TEAM_WEIGHTS.values()) == pytest.approx(1)


def test_distances_from_the_average():
    assert rating.distances([1, 3]) == [-1, 1]
    assert rating.distances([1, None, 3]) == [-1, 0, 1]  # missing counts as average
    assert rating.distances([2, 2]) == [0, 0]
    assert rating.distances([None]) == [0]


def test_combined_rating_by_hand():
    # Both parts are one deviation below and above, so the total is too: 50 +- 50 tanh(1/2).
    result = rating.combine({"a": [1, 3], "b": [10, 30]}, {"a": 0.4, "b": 0.6}, 2, 30)
    assert result == [round(50 - 50 * math.tanh(0.5), 1), round(50 + 50 * math.tanh(0.5), 1)]


def test_ratings_spread_out_during_the_first_games():
    def best(games):
        return rating.combine({"a": [1, 3]}, {"a": 1}, 1, games)[1]
    assert best(3) == round(50 + 50 * math.tanh(3 / 15), 1)
    assert best(15) == best(60) == round(50 + 50 * math.tanh(1), 1)


def test_creation_by_hand():
    # 25 points, 10 assists and 4 turnovers per game: 25 + 11.5 - 4.
    assert rating.creation({"PTS": 500, "AST": 200, "TOV": 80, "GP": 20}) == pytest.approx(32.5)


def test_final_numbers_by_hand():
    # With only two, better in everything, each is one deviation from the average.
    better = {"BPM": 5.0, "VORP": 2.0, "WS": 3.0, "PER": 25.0, "PTS": 600}
    on_off = [side(2, "On", 8), side(2, "Off", 2)]
    assert rating.player_ratings([player(1), player(2, **better)], on_off) == {1: 33.9, 2: 66.1}  # tanh(1/3) = 0.3215
    teams = [team(1, -5, 0.3), team(2, 5, 0.7)]
    assert rating.team_ratings(teams, game(1, 2, 110, 1, 100)) == {1: 20.9, 2: 79.1}  # tanh(1/1.5) = 0.5828


@pytest.mark.parametrize("better", [{"BPM": 5.0}, {"VORP": 2.0}, {"WS": 3.0}, {"PER": 25.0}, {"PTS": 200},
                                    {"AST": 80}, {"TOV": 1}])
def test_every_part_counts_for_players(better):
    result = rating.player_ratings([player(1), player(2, **better)], [])
    assert result[2] > 50 > result[1]


def test_equal_players_are_average():
    assert rating.player_ratings([player(1), player(2)], []) == {1: 50, 2: 50}
    assert rating.player_ratings([], []) == {}


def test_a_high_bpm_counts_less_with_few_minutes():
    # 6 x 300/600 = 3 is less than 5 x 1200/1500 = 4.
    result = rating.player_ratings([player(1, BPM=6.0), player(2, BPM=5.0, MIN=1200)], [])
    assert result[2] > result[1]


def test_on_off_by_hand():
    rows = [side(1, "On", 8), side(1, "Off", 2), side(1, "On", 0, team=2, minutes=500), side(1, "Off", 3, team=2),
            side(2, "On", 5), side(3, "On", None), side(3, "Off", 1), side(4, "Off", 1)]
    # (1000 x 6 - 500 x 3) / (1500 + 1000). The others lack one side.
    assert rating.on_off(rows) == {1: pytest.approx(1.8)}
    result = rating.player_ratings([player(1), player(2)], rows)
    assert result[1] > 50 > result[2]


def team(id_, net, wins, srs=0.0):
    return {"TEAM_ID": id_, "GP": 30, "ADJ_NETRTG": net, "W_PCT": wins, "SRS": srs}


def game(number, a, points_a, b, points_b, status=("W", "L")):
    return [{"GAME_ID": f"{number:03}", "GAME_DATE": f"2026-11-{number:02}", "TEAM_ID": t, "PTS": p, "WL": w}
            for t, p, w in ((a, points_a, status[0]), (b, points_b, status[1]))]


def test_form_is_the_last_ten_games_adjusted_for_opponents():
    teams = [team(1, 0, 0.5, srs=4.0), team(2, 0, 0.5, srs=-2.0)]
    games = game(1, 1, 150, 2, 100)  # too long ago to count
    for number in range(2, 12):
        games = game(number, 1, 105, 2, 100) + games  # given in the wrong order
    games += game(12, 1, None, 2, None, (None, None)) + game(13, 1, 99, 2, 90)[:1]  # not finished, half a game
    assert rating.form(teams, games) == {1: 5 - 2, 2: -5 + 4}


def test_teams_are_rated_on_strength_record_and_form():
    # Nearly the same strength, but the first wins more.
    result = rating.team_ratings([team(1, 8.6, 0.81), team(2, 9.0, 0.70), team(3, -5, 0.2)], [])
    assert result[1] > result[2] > 50 > result[3]
    even = [team(1, 0, 0.5), team(2, 0, 0.5)]
    result = rating.team_ratings(even, game(1, 1, 110, 2, 100))
    assert result[1] > 50 > result[2]
    assert rating.team_ratings([], []) == {}
