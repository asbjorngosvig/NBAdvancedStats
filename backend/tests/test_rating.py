import math
import re
from pathlib import Path

import pytest

from nbastats import rating


def player(id_, **changes):
    return {"PLAYER_ID": id_, "GP": 20, "MIN": 300, "OBPM": 0.0, "DBPM": 0.0, "OWS": 0.5, "DWS": 0.5,
            "PTS": 100, "FGA": 80, "FTA": 0, "AST": 20, "TOV": 10, **changes}


def side(player_id, status, scores, allows=100, team=1, minutes=1000):
    return {"VS_PLAYER_ID": player_id, "TEAM_ID": team, "COURT_STATUS": status, "OFF_RATING": scores,
            "DEF_RATING": allows, "MIN": minutes}


def shots(player_id, difference, attempts=10.0, category="Overall"):
    return {"CLOSE_DEF_PERSON_ID": player_id, "DEFENSE_CATEGORY": category, "PCT_PLUSMINUS": difference,
            "D_FGA": attempts}


def test_weights_add_up_to_one():
    assert sum(rating.OFFENSE_WEIGHTS.values()) == pytest.approx(1)
    assert sum(rating.DEFENSE_WEIGHTS.values()) == pytest.approx(1)
    assert sum(rating.TEAM_WEIGHTS.values()) == pytest.approx(1)


def test_the_weights_shown_to_readers_are_the_real_ones():
    root = Path(__file__).parents[2]
    page = (root / "frontend/src/pages/RatingsPage.tsx").read_text(encoding="utf-8")
    real = [[round(100 * w) for w in weights.values()]
            for weights in (rating.OFFENSE_WEIGHTS, rating.DEFENSE_WEIGHTS, rating.TEAM_WEIGHTS)]
    shown = [[int(n) for n in re.findall(r'^ +\[(\d+), "', part, re.M)] for part in page.split('{ name: "')[1:4]]
    assert shown == real
    readme = (root / "README.md").read_text(encoding="utf-8").split("| Offense | Weight |")[1].split("\n\n")[0]
    table = [[int(n) for n in re.findall(r"\| (\d+)% (?=\|)", line)] for line in readme.splitlines()[2:]]
    assert [[row[i] for row in table if len(row) > i] for i in range(3)] == real


def test_creation_counts_twice_as_much_as_scoring():
    # Everything but these two parts is equal, and each is best in one: 0.30 against 0.15.
    parts = {name: [0, 0] for name in rating.OFFENSE_WEIGHTS} | {"creation": [2, 1], "scoring": [1, 2]}
    creator, scorer = rating.combine(parts, rating.OFFENSE_WEIGHTS, rating.PLAYER_SPREAD, 30)
    assert creator > 50 > scorer
    assert rating.OFFENSE_WEIGHTS["creation"] == pytest.approx(2 * rating.OFFENSE_WEIGHTS["scoring"])


def test_distances_from_the_average():
    assert rating.distances([1, 3]) == [-1, 1]
    assert rating.distances([1, None, 3]) == [-1, 0, 1]  # missing counts as average
    assert rating.distances([2, 2]) == [0, 0]
    assert rating.distances([None]) == [0]


def test_combined_rating_by_hand():
    # Both parts are one deviation below and above, so the total is too: 50 +- 50 tanh(1/2).
    result = rating.combine({"a": [1, 3], "b": [10, 30]}, {"a": 0.4, "b": 0.6}, 2, 30)
    assert result == pytest.approx([50 - 50 * math.tanh(0.5), 50 + 50 * math.tanh(0.5)])


def test_stretching_by_hand():
    # tanh(1.3 x atanh(0.6)) = tanh(0.9011) = 0.7169, and 0.7 becomes tanh(1.1275) = 0.8101.
    assert [rating.stretch(r) for r in (80, 85)] == pytest.approx([85.8, 90.5], abs=0.05)
    assert [rating.stretch(r) for r in (0, 28.2, 50, 100)] == [0, 28.2, 50, 100]


def test_stretching_keeps_the_order_and_lowers_nobody():
    before = [r / 10 for r in range(1001)]
    after = [rating.stretch(r) for r in before]
    assert after == sorted(after)
    assert all(new >= old for new, old in zip(after, before, strict=True))


def test_close_ratings_never_become_equal():
    """Rounded to one decimal, 84.6 and 84.7 both become 90.2."""
    close = [84.6, 84.7, 97.1, 97.11]
    assert len({rating.stretch(r) for r in close}) == 4
    players = [player(1), player(2, PTS=600), player(3, PTS=600.01)]
    ratings = rating.player_ratings(players, [], [])
    assert ratings[2]["RATING"] < ratings[3]["RATING"]


def test_the_overall_rating_is_combined_before_stretching():
    # Player 2 is far ahead on offense, player 3 on defense.
    players = [player(1), player(2, OBPM=5.0, OWS=2.0, PTS=200), player(3, DBPM=5.0, DWS=2.0), player(4)]
    stretched = rating.player_ratings(players, [], [])[2]
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(rating, "stretch", lambda r: r)
        plain = rating.player_ratings(players, [], [])[2]
    assert stretched == {name: rating.stretch(value) for name, value in plain.items()}
    halves = 0.75 * stretched["OFFENSE_RATING"] + 0.25 * stretched["DEFENSE_RATING"]
    assert stretched["RATING"] != pytest.approx(halves, abs=0.1)


def test_ratings_spread_out_during_the_first_games():
    def best(games):
        return rating.combine({"a": [1, 3]}, {"a": 1}, 1, games)[1]
    assert best(3) == pytest.approx(50 + 50 * math.tanh(3 / 15))
    assert best(15) == best(60) == pytest.approx(50 + 50 * math.tanh(1))


def test_creation_by_hand():
    # 25 points and 10 assists per game: 25 + 11.5. Turnovers do not matter.
    assert rating.creation({"PTS": 500, "AST": 200, "TOV": 80, "GP": 20}) == pytest.approx(36.5)


def test_scoring_by_hand():
    # Together 100 points on 50 attempts, 50 + 0.44 * 0: true shooting 100%. A poor shooter makes 94%, 1.88 per attempt.
    players = [player(1, PTS=60, FGA=20, GP=10), player(2, PTS=40, FGA=30, GP=10)]
    assert rating.scoring(players) == pytest.approx([(60 - 37.6) / 10, (40 - 56.4) / 10])
    # A free throw is 0.44 attempts: 88 points on 44 attempts is 100% again.
    assert rating.scoring([player(1, PTS=88, FGA=0, FTA=100, GP=1)]) == pytest.approx([88 * 0.06])
    assert rating.scoring([player(1, PTS=0, FGA=0)]) == [None]


def test_more_shots_count_only_for_those_who_make_them():
    good, poor = 1.3, 0.9  # points per attempt
    players = [player(1, FGA=100, PTS=100 * good), player(2, FGA=300, PTS=300 * good),
               player(3, FGA=100, PTS=100 * poor), player(4, FGA=300, PTS=300 * poor)]
    few_good, many_good, few_poor, many_poor = rating.scoring(players)
    assert many_good > few_good > few_poor > many_poor


def test_points_saved_by_hand():
    # Opponents make 5 points of percentage less than usual on 12 shots per game: 2 x 0.05 x 12.
    rows = [shots(1, -0.05, 12), shots(1, -0.5, 9, "3 Pointers"), shots(2, 0.1), shots(3, None), shots(4, 0.1, None)]
    assert rating.points_saved(rows) == {1: pytest.approx(1.2), 2: pytest.approx(-2)}


def test_final_numbers_by_hand():
    def about(numbers):
        return pytest.approx(numbers, abs=0.051)

    # With only two, better at everything, each is one deviation from the average: tanh(1/3) = 0.3215.
    # Those above average are stretched afterwards: 66.1 becomes 70.4, 62.1 becomes 65.5 and 54.0 becomes 55.2.
    # The first rating is 0.75 x 33.9 + 0.25 x 50.
    offense = {"OBPM": 5.0, "OWS": 2.0, "PTS": 600}
    low, high = 33.9, 70.4
    result = rating.player_ratings([player(1), player(2, **offense)], [side(2, "On", 110), side(2, "Off", 100)], [])
    assert result == {1: about({"RATING": 37.9, "OFFENSE_RATING": low, "DEFENSE_RATING": 50}),
                      2: about({"RATING": 65.5, "OFFENSE_RATING": high, "DEFENSE_RATING": 50})}
    result = rating.player_ratings([player(1), player(2, DBPM=5.0, DWS=2.0)],
                                   [side(2, "On", 100, 95), side(2, "Off", 100, 105)], [shots(1, 0.1), shots(2, -0.1)])
    assert result[2] == about({"RATING": 55.2, "OFFENSE_RATING": 50, "DEFENSE_RATING": high})  # 0.75 x 50 + 0.25 x 66.1
    # tanh(1/2) = 0.4621.
    teams = [team(1, -5, 0.3), team(2, 5, 0.7)]
    assert rating.team_ratings(teams, game(1, 2, 110, 1, 100)) == about({1: 26.9, 2: 78.6})  # 73.1 stretched


@pytest.mark.parametrize("better", [{"OBPM": 5.0}, {"OWS": 2.0}, {"PTS": 200}, {"AST": 80}, {"FGA": 60}])
def test_every_part_counts_for_offense_and_leaves_defense_alone(better):
    result = rating.player_ratings([player(1), player(2, **better)], [], [])
    assert result[2]["OFFENSE_RATING"] > 50 > result[1]["OFFENSE_RATING"]
    assert result[2]["RATING"] > 50 > result[1]["RATING"]
    assert result[1]["DEFENSE_RATING"] == result[2]["DEFENSE_RATING"] == 50


@pytest.mark.parametrize(("better", "seen"), [({"DBPM": 5.0}, []), ({"DWS": 2.0}, []), ({}, [shots(2, -0.05)])])
def test_every_part_counts_for_defense_and_leaves_offense_alone(better, seen):
    result = rating.player_ratings([player(1), player(2, **better)], [], [shots(1, 0.0), *seen])
    assert result[2]["DEFENSE_RATING"] > 50 > result[1]["DEFENSE_RATING"]
    assert result[2]["RATING"] > 50 > result[1]["RATING"]
    assert result[1]["OFFENSE_RATING"] == result[2]["OFFENSE_RATING"] == 50


def test_on_off_counts_for_the_right_half():
    scores_more = [side(2, "On", 110, 100), side(2, "Off", 100, 100)]
    allows_less = [side(2, "On", 100, 95), side(2, "Off", 100, 105)]
    for rows, better, same in ((scores_more, "OFFENSE_RATING", "DEFENSE_RATING"),
                               (allows_less, "DEFENSE_RATING", "OFFENSE_RATING")):
        result = rating.player_ratings([player(1), player(2)], rows, [])
        assert result[2][better] > 50 > result[1][better]
        assert result[1][same] == result[2][same] == 50


def test_equal_players_are_average():
    average = dict.fromkeys(rating.PLAYER_RATINGS, 50)
    assert rating.player_ratings([player(1), player(2)], [], []) == {1: average, 2: average}
    assert rating.player_ratings([], [], []) == {}


@pytest.mark.parametrize(("stat", "part"), [("OBPM", "OFFENSE_RATING"), ("DBPM", "DEFENSE_RATING")])
def test_a_high_bpm_counts_less_with_few_minutes(stat, part):
    # 6 x 300/600 = 3 is less than 5 x 1200/1500 = 4.
    result = rating.player_ratings([player(1, **{stat: 6.0}), player(2, **{stat: 5.0}, MIN=1200)], [], [])
    assert result[2][part] > result[1][part]


def test_defended_shots_count_less_with_few_minutes():
    # 3 x 250/1250 = 0.6 is less than 2 x 1000/2000 = 1.
    result = rating.player_ratings([player(1, MIN=250), player(2, MIN=1000)], [], [shots(1, -0.15), shots(2, -0.1)])
    assert result[2]["DEFENSE_RATING"] > result[1]["DEFENSE_RATING"]


def test_on_off_by_hand():
    rows = [side(1, "On", 108), side(1, "Off", 102), side(1, "On", 100, team=2, minutes=500),
            side(1, "Off", 103, team=2), side(2, "On", 105), side(3, "On", None), side(3, "Off", 101),
            side(4, "Off", 101)]
    # (1000 x 6 - 500 x 3) / (1500 + 1000). The others lack one side.
    assert rating.on_off(rows, "OFF_RATING") == {1: pytest.approx(1.8)}
    assert rating.on_off([side(1, "On", 0, 96), side(1, "Off", 0, 106)], "DEF_RATING") == {1: pytest.approx(-5)}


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
