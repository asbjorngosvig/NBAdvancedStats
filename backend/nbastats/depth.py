"""The depth chart of a team: the players at each position, the starter first.

There is no free official one, so it is made from what the players have done. Everyone counts by their own last games
for the team, so that somebody who is injured keeps their place.
"""
from itertools import permutations

GAMES = 10
GUESS = 2  # the position guessed from the box score counts as this many starts
CROWDED = 0.3  # how much worse a position gets for each player who is already there


def roles(games: list[dict], starts: dict[tuple, int], guesses: dict[int, float]) -> list[dict]:
    """What everyone does: minutes, starts and position from 1 (point guard) to 5 (center), most minutes first.
    `games` are the rows of the game log for this team, the latest first."""
    own: dict[int, list[dict]] = {}
    for g in games:
        if len(recent := own.setdefault(g["PLAYER_ID"], [])) < GAMES:
            recent.append(g)
    found = []
    for player, recent in own.items():
        at = [starts[g["GAME_ID"], player] for g in recent if (g["GAME_ID"], player) in starts]
        found.append({"id": player, "games": len(recent), "starts": len(at),
                      "minutes": sum(g["MIN"] or 0 for g in recent) / len(recent),
                      "place": (sum(at) + GUESS * (guesses.get(player) or 3)) / (len(at) + GUESS)})
    return sorted(found, key=lambda p: (-p["minutes"], p["id"]))


def chart(players: list[dict]) -> list[list[dict]]:
    """Five lists, from point guard to center. The starters are those with the most minutes among the players who start
    at least half of their games, filled up with the others."""
    order = sorted(players, key=lambda p: 2 * p["starts"] < p["games"])  # keeps the order by minutes
    five, bench = order[:5], sorted(order[5:], key=lambda p: -p["minutes"])
    if len(five) < 5:
        return [[p for p in five if min(5, max(1, round(p["place"]))) == n] for n in range(1, 6)]
    best = min(permutations(five), key=lambda line: sum((p["place"] - n) ** 2 for n, p in enumerate(line, 1)))
    places = [[p] for p in best]
    for p in bench:
        at = min(range(5), key=lambda i: (p["place"] - i - 1) ** 2 + CROWDED * len(places[i]))
        places[at].append(p)
    return places
