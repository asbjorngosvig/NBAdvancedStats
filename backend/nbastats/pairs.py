"""The pairs of Pick a player: two players who are hard to choose between.

Everyone gets the same pairs in the same order. So the first ones collect answers quickly, and a visitor really sees
what others chose. A new list begins every second Monday. It is not saved, because it follows from the date and the
stats. New data only moves the pairs whose players changed.
"""
import hashlib
import math
from collections import Counter
from datetime import UTC, date, datetime
from itertools import combinations

STATS = ("PTS_PG", "REB_PG", "AST_PG", "TS_PCT", "STOCKS_PG", "BPM")  # what the visitor sees of both
RATING = "RATING"
MINUTES = 24  # per game, for a regular
CLOSEST, FURTHEST = 2, 6  # points of rating between the two. Less makes no real difference, and more is too easy.
MOST = 200  # pairs in a list, far more than anyone plays in two weeks
DAYS = 14
MONDAY = date(2026, 1, 5)


def period(now: datetime | None = None) -> int:
    """The number of the list. A new one begins every second Monday, at midnight UTC."""
    return ((now or datetime.now(UTC)).astimezone(UTC).date() - MONDAY).days // DAYS


def regulars(players: list[dict]) -> list[dict]:
    return [p for p in players if all(p.get(c) is not None for c in (*STATS, RATING, "MIN_PG"))
            and p["MIN_PG"] >= MINUTES]


def close(a: dict, b: dict) -> bool:
    """A similar rating, and nobody is ahead in everything."""
    def ahead(x, y):
        return all(x[c] >= y[c] for c in STATS)
    return CLOSEST <= abs(a[RATING] - b[RATING]) <= FURTHEST and not ahead(a, b) and not ahead(b, a)


def same_kind(a: dict, b: dict) -> bool:
    """The first position is the main one: a G-F is mostly a guard."""
    return bool(a.get("POSITION") and b.get("POSITION")) and a["POSITION"][0] == b["POSITION"][0]


def choose(players: list[dict], number: int) -> list[tuple[int, int]]:
    """List `number`, as ids with the smaller one first. Pairs with the same kind of position come before others."""
    found = [(a, b) for a, b in combinations(sorted(regulars(players), key=lambda p: p["PLAYER_ID"]), 2) if close(a, b)]
    pairs_of = Counter(p["PLAYER_ID"] for pair in found for p in pair)

    def order(pair):
        # Drawn by lot, always with the same result. The weight makes a pair as likely as if a player was drawn first
        # and then one of that player's pairs. Otherwise the best, who have few like them, would hardly come.
        ids = [p["PLAYER_ID"] for p in pair]
        lot = int.from_bytes(hashlib.sha256(f"{number}:{ids[0]}-{ids[1]}".encode()).digest()[:6]) + 1
        return not same_kind(*pair), -math.log(lot / 2**48) / sum(1 / pairs_of[i] for i in ids), ids
    return [(a["PLAYER_ID"], b["PLAYER_ID"]) for a, b in sorted(found, key=order)[:MOST]]
