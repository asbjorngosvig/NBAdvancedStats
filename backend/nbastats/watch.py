"""How worth watching a game is expected to be, from 0 to 100.

Three things count: how strong the two teams are, how even the game is, and the stars who can play. The score is the
part of all possible games between two teams this season that would be worse, on the same day and with today's
injuries left out. So half of all games are below 50, and 90 is a game that you do not get every day.
"""
from bisect import bisect_left, bisect_right
from collections import defaultdict

from . import chances

DAYS = 7  # after today. Later, the injuries say little
WEIGHTS = {"strength": 0.4, "even": 0.3, "stars": 0.3}
STAR, BEST = 70, 3  # a star is rated above this, and the best three of each team count


def stars(ratings: dict[int, list[tuple[int, float]]], out: set[int] = frozenset()) -> dict[int, float]:
    """The points above the limit of each team's best players. `ratings` are player and rating by team."""
    return {team: sum(sorted((max(0, rating - STAR) for player, rating in players if player not in out),
                             reverse=True)[:BEST]) for team, players in ratings.items()}


def parts(host: int, guest: int, strength: dict[int, float], shining: dict[int, float], chance: float) -> dict:
    return {"strength": strength[host] + strength[guest], "even": 1 - abs(2 * chance - 1),
            "stars": shining.get(host, 0) + shining.get(guest, 0)}


def better_than(value: float, others: list[float]) -> float:
    """The part of the others that are lower, from 0 to 1. Equal ones count half. `others` are sorted."""
    return (bisect_left(others, value) + bisect_right(others, value)) / 2 / len(others)


def usual(strength: dict[int, float], home: float, shining: dict[int, float]) -> dict[str, list[float]]:
    """The three parts of every possible game and their totals, each sorted."""
    found = defaultdict(list)
    for host in strength:
        for guest in strength:
            if host != guest:
                even = chances.chance(strength[host] - strength[guest] + home)
                for name, value in parts(host, guest, strength, shining, even).items():
                    found[name].append(value)
    games = [dict(zip(found, values, strict=True)) for values in zip(*found.values(), strict=True)]
    others = {name: sorted(values) for name, values in found.items()}
    return {**others, "total": sorted(total(g, others) for g in games)}


def total(game: dict, others: dict[str, list[float]]) -> float:
    return sum(weight * better_than(game[name], others[name]) for name, weight in WEIGHTS.items())


def score(game: dict, others: dict[str, list[float]]) -> dict[str, int]:
    """The score and its three parts, each from 0 to 100. `game` is from parts(), and `others` from usual()."""
    return {"score": round(100 * better_than(total(game, others), others["total"])),
            **{name: round(100 * better_than(game[name], others[name])) for name in WEIGHTS}}
