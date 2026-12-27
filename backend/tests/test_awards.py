import pytest

from nbastats import awards


@pytest.mark.parametrize(("minutes", "count"), [
    ([20, 35, 48], 3), ([19, 15], 2), ([19, 18, 17, 20], 3), ([14, 0, None], 0), ([], 0)])
def test_games_that_count(minutes, count):
    assert awards.games_that_count(minutes) == count


@pytest.mark.parametrize(("count", "team_games", "result"), [
    (65, 82, True), (64, 82, False),
    (24, 30, True), (23, 30, False),  # 24 / 30 x 82 = 65.6 and 23 / 30 x 82 = 62.9
    (32, 30, True),  # traded from a team that had played more
    (0, 1, False), (0, 0, True)])  # before the first game everybody can
def test_on_pace(count, team_games, result):
    assert awards.on_pace(count, team_games) is result


def test_nobody_on_pace_is_out_of_reach():
    for team_games in range(83):
        for count in range(team_games + 1):
            if awards.on_pace(count, team_games):
                assert count + 82 - team_games >= 65


def test_eligible_after_a_trade_and_during_a_game():
    def played(player, minutes, times, result="W"):
        return [{"PLAYER_ID": player, "MIN": minutes, "WL": result}] * times
    games = [*played(1, 30, 24), *played(2, 30, 23), *played(2, 30, 1, None), *played(3, 30, 12), *played(3, 25, 12),
             *played(4, 19, 30)]
    players = [{"PLAYER_ID": i, "TEAM_ID": 1} for i in (1, 2, 3, 4, 5)]
    assert awards.eligible(games, players, {1: 30}) == {1, 3}
