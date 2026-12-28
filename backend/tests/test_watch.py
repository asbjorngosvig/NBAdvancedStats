import pytest

from nbastats import chances, watch


def test_only_the_best_three_who_can_play_are_stars():
    ratings = {1: [(11, 95), (12, 80), (13, 75), (14, 72), (15, 40)], 2: [(21, 69)], 3: []}
    assert watch.stars(ratings) == {1: 25 + 10 + 5, 2: 0, 3: 0}
    assert watch.stars(ratings, out={11}) == {1: 10 + 5 + 2, 2: 0, 3: 0}


def test_the_parts_of_a_game():
    game = watch.parts(1, 2, {1: 5, 2: -2}, {1: 30}, 0.75)
    assert game == {"strength": 3, "even": 0.5, "stars": 30}
    assert watch.parts(2, 1, {1: 5, 2: -2}, {1: 30}, 0.25)["even"] == 0.5  # no matter who is the favorite


def test_better_than():
    assert [watch.better_than(v, [1, 2, 2, 4]) for v in (0, 1, 2, 3, 9)] == [0, 0.125, 0.5, 0.75, 1]


def test_every_possible_game_is_compared():
    others = watch.usual({1: 4, 2: 0, 3: -4}, 0, {1: 30})
    assert {name: len(values) for name, values in others.items()} == dict.fromkeys(
        ("strength", "even", "stars", "total"), 6)
    assert others["strength"] == [-4, -4, 0, 0, 4, 4] and others["stars"] == [0, 0, 30, 30, 30, 30]
    close, far = (1 - abs(2 * chances.chance(m) - 1) for m in (4, 8))
    assert others["even"] == pytest.approx([far, far, close, close, close, close])
    # The two best teams: strength 5 of 6, even 4 of 6 (four are equal), stars 4 of 6. 1 and 2 meet twice, equally good.
    game = watch.parts(1, 2, {1: 4, 2: 0, 3: -4}, {1: 30}, chances.chance(4))
    assert watch.total(game, others) == pytest.approx(0.4 * 5 / 6 + 0.3 * 4 / 6 + 0.3 * 4 / 6)
    assert watch.score(game, others) == {"score": 83, "strength": 83, "even": 67, "stars": 67}
    alone = watch.parts(1, 2, {1: 4, 2: 0, 3: -4}, {}, chances.chance(4))  # the star is hurt
    assert watch.score(alone, others)["stars"] == 17 and watch.score(alone, others)["score"] < 83
