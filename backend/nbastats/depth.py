"""The depth chart of a team: the players at each position, the starter first.

There is no free official one, so the positions come from who was on the court together. In every lineup the five
players get one position each, by their size and by who has the ball. The minutes at each position are added up,
together with the positions of the official starting lineups, so a player can have more than one.
"""
from collections import defaultdict
from itertools import permutations

GAMES = 10
LISTED = {"G": 1.6, "G-F": 2.4, "F-G": 2.8, "F": 3.4, "F-C": 4.1, "C-F": 4.7, "C": 5}  # 1 is a point guard, 5 a center
BALL = 35  # how much the ball counts for a point guard. Found by comparing with where about 100 known players play
USUAL_BALL = 0.1  # part of the time on the court that a player has the ball, if we do not know it
START = 25  # an official start counts as this many minutes at the position
GUESS = 30  # so do the size and the ball alone, for those who have hardly played
REGULAR = 15  # minutes more that another player needs to go before a regular starter
FITS = 10  # and before one who plays the position all the time, if the other never does
STARTS_AT = 0.15  # part of the time at a position that is enough to start there without being worth less
SHARE = 0.3  # part of the time that a player must be at a position to be listed there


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


def minutes_at(lineups: list[tuple[list[int], float]], starts: dict[tuple, int], fits: dict[int, list[float]]) -> dict:
    """The minutes of each player at the five positions. `lineups` are five players and their minutes together, and
    `starts` the position from 1 to 5 by game and player."""
    at = defaultdict(lambda: [0.0] * 5)
    for five, minutes in lineups:
        if len(set(five)) == 5:
            for n, p in enumerate(line_up(five, fits)):
                at[p][n] += minutes
    for (_, p), position in starts.items():
        at[p][position - 1] += START
    for p, fit in fits.items():
        at[p][fit.index(min(fit))] += GUESS
    return at


def roles(games: list[dict], starts: dict[tuple, int], at: dict[int, list[float]]) -> list[dict]:
    """What everyone does: minutes, starts and the share of the time at each position, most minutes first.
    `games` are the rows of the game log for this team, the latest first. Everyone counts by their own last games, so
    that somebody who is injured keeps their place."""
    own: dict[int, list[dict]] = {}
    for g in games:
        if len(recent := own.setdefault(g["PLAYER_ID"], [])) < GAMES:
            recent.append(g)
    listed, found = {game for game, _ in starts}, []
    for player, recent in own.items():
        places = at.get(player) or [0, 0, 1, 0, 0]
        found.append({"id": player, "games": len(recent),
                      "starts": sum((g["GAME_ID"], player) in starts for g in recent),
                      "known": sum(g["GAME_ID"] in listed for g in recent),  # games whose starters we have
                      "minutes": sum(g["MIN"] or 0 for g in recent) / len(recent),
                      "shares": [m / sum(places) for m in places]})
    return sorted(found, key=lambda p: (-p["minutes"], p["id"]))


def starting_five(players: list[dict]) -> list[dict | None]:
    """The player who starts at each position. Those who start at least half of their games go first, then those with
    the most minutes, but only at positions where they really play. So a team that has lost its center gets another
    center, and not a guard."""
    best: dict[int, tuple[float, tuple]] = {0: (0, (None,) * 5)}  # by the positions that are taken
    for p in players:
        regular = p["starts"] and 2 * p["starts"] >= p["known"]
        worth = p["minutes"] + (REGULAR if regular else 0)
        for taken, (score, five) in list(best.items()):
            for n in range(5):
                with_p = taken | 1 << n
                fits = worth * min(1, p["shares"][n] / STARTS_AT) + FITS * p["shares"][n]
                if taken != with_p and score + fits > best.get(with_p, (-1,))[0]:
                    best[with_p] = score + fits, (*five[:n], p, *five[n + 1:])
    return list(best.get(31, (0, (None,) * 5))[1])


def chart(players: list[dict]) -> list[list[dict]]:
    """Five lists, from point guard to center: the starter, and then all who play there at times, those who play there
    the most first."""
    places = []
    for n, first in enumerate(starting_five(players)):
        others = [p for p in players if p is not first
                  and (p["shares"][n] >= SHARE or p["shares"][n] == max(p["shares"]))]
        places.append([first] * (first is not None)
                      + sorted(others, key=lambda p: (-p["minutes"] * p["shares"][n], -p["shares"][n])))
    return places
