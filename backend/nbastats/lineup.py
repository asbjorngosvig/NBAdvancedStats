"""The order of the five players in a lineup, from guard to center, by their size and by who has the ball."""
from itertools import permutations

LISTED = {"G": 1.6, "G-F": 2.4, "F-G": 2.8, "F": 3.4, "F-C": 4.1, "C-F": 4.7, "C": 5}  # 1 is a point guard, 5 a center
BALL = 35  # how much the ball counts for a point guard. Found by comparing with where about 100 known players play
USUAL_BALL = 0.1  # part of the time on the court that a player has the ball, if we do not know it


def number(text) -> float | None:
    try:
        return float(text)
    except (TypeError, ValueError):
        return None


def size(player: dict, guess: float | None) -> float:
    """From 1, a small guard, to 5, a big center. `guess` is the position that the box score looks like."""
    listed = LISTED.get(player.get("POSITION"), guess or 3)
    feet, _, inches = (player.get("HEIGHT") or "").partition("-")
    feet, inches, weight = number(feet), number(inches), number(player.get("WEIGHT"))
    height = listed if feet is None or inches is None else 1 + (12 * feet + inches - 73) / 3  # 6-1 is 1, and 7-1 is 5
    weight = height if weight is None else 1 + (weight - 180) / 17
    return 0.45 * listed + 0.25 * height + 0.1 * weight + 0.2 * (guess or listed)


def ball(track: dict | None) -> float:
    """The part of the time on the court that a player has the ball."""
    if not track or not track["MIN"] or track["TIME_OF_POSS"] is None or track["MIN"] * track["GP"] < 50:
        return USUAL_BALL
    return min(0.25, track["TIME_OF_POSS"] / track["MIN"])


def misfits(size: float, ball: float) -> list[float]:
    """How badly each of the five positions fits. The lowest is the best."""
    return [(size - n) ** 2 - (BALL * (ball - USUAL_BALL) if n == 1 else 0) for n in range(1, 6)]


NOBODY = misfits(3, USUAL_BALL)


def line_up(players: list, fits: dict[int, list[float]]) -> list:
    """Five players from point guard to center, so that all of them together fit best."""
    costs = {p: fits.get(p, NOBODY) for p in players}
    return list(min(permutations(players), key=lambda line: sum(costs[p][n] for n, p in enumerate(line))))
