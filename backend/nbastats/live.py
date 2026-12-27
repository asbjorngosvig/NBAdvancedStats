"""The scores of games being played. They are not in the database, but asked for when a visitor needs them.

NBA.com makes a new version of its scoreboard about every ten minutes, so every score comes with its time.
"""
import sqlite3
import threading
import time
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta

from . import periods
from .datasets import SCHEDULE
from .source import NbaSource, SourceError

LONGEST = timedelta(hours=16)  # by then the results are in the database
WAIT = 60  # seconds between two requests, however many visitors there are
LONGEST_WAIT = 15 * 60  # after several failures


def started(con: sqlite3.Connection, now: datetime) -> dict[str, str]:
    """The American day of the games that should be going on, by game. The database has no result for them yet."""
    if not periods.has_table(con, SCHEDULE.table):
        return {}
    first, last = (t.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ") for t in (now - LONGEST, now))
    return {r["GAME_ID"]: r["GAME_DATE"] for r in con.execute(
        f"""SELECT GAME_ID, GAME_DATE FROM {SCHEDULE.table}
            WHERE STATUS IN ('scheduled', 'live') AND START_UTC BETWEEN ? AND ?""", (first, last))}


@dataclass
class Day:
    ask_at: float = 0.0
    failures: int = 0
    games: dict[str, dict] = field(default_factory=dict)


class Scores:
    def __init__(self, source=None, clock=time.monotonic):
        # A visitor is waiting, so there is only one short try.
        self.source, self.clock = source or NbaSource(delay=0, timeout=8, attempts=1), clock
        self.lock, self.days = threading.Lock(), {}

    def games(self, wanted: dict[str, str]) -> list[dict]:
        """What is known about the games in started(). Those without a score are left out."""
        for day in sorted(set(wanted.values())):
            self._refresh(day, [g for g, d in wanted.items() if d == day])
        known = [self.days[day].games.get(g) for g, day in wanted.items() if day in self.days]
        return [g for g in known if g and g["STATUS"] != "scheduled"]

    def _due(self, day: str, wanted: list[str]) -> bool:
        known = self.days.get(day)
        if not known:
            return True
        over = all(known.games.get(g, {}).get("STATUS") == "final" for g in wanted)
        return not over and self.clock() >= known.ask_at

    def _refresh(self, day: str, wanted: list[str]):
        """One visitor asks, and the others get what is known until then."""
        if not self._due(day, wanted) or not self.lock.acquire(blocking=False):
            return
        try:
            if not self._due(day, wanted):
                return
            for old in [d for d in self.days if date.fromisoformat(d) < date.fromisoformat(day) - timedelta(days=2)]:
                del self.days[old]
            known = self.days.get(day) or Day()
            try:
                table = self.source.scoreboard(date.fromisoformat(day))
                games = {g["GAME_ID"]: g for g in (dict(zip(table.columns, r, strict=True)) for r in table.rows)}
                newer = {i: g for i, g in games.items()
                         if i not in known.games or g["UPDATED_AT"] >= known.games[i]["UPDATED_AT"]}
                self.days[day] = Day(self.clock() + WAIT, 0, known.games | newer)
            except SourceError as error:
                print(f"Scores of {day}: {error}", flush=True)
                wait = min(WAIT * 2 ** known.failures, LONGEST_WAIT)
                self.days[day] = Day(self.clock() + wait, min(known.failures + 1, 10), known.games)
        finally:
            self.lock.release()
