"""The scores of games being played. They are not in the database, but asked for when a visitor needs them.

NBA.com makes a new version of its scoreboard about every ten minutes, so every score comes with its time.
"""
import math
import sqlite3
import threading
import time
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


class Scores:
    def __init__(self, source=None, clock=time.monotonic):
        # A visitor is waiting, so there is only one short try.
        self.source, self.clock = source or NbaSource(delay=0, timeout=8, attempts=1), clock
        self.lock, self.ask_at, self.failures = threading.Lock(), -math.inf, 0
        self.asked: dict[str, float] = {}  # when each day was asked for
        self.known: dict[str, dict[str, dict]] = {}  # day -> game -> score

    def games(self, wanted: dict[str, str]) -> list[dict]:
        """What is known about the games in started(). Those without a score are left out."""
        self._refresh(wanted)
        known = [self.known.get(day, {}).get(g) for g, day in wanted.items()]
        return [g for g in known if g and g["STATUS"] != "scheduled"]

    def _due(self, wanted: dict[str, str]) -> str | None:
        """The day to ask for now. When games of two days are on, they take turns."""
        if self.clock() < self.ask_at:
            return None
        days = {day for g, day in wanted.items() if self.known.get(day, {}).get(g, {}).get("STATUS") != "final"}
        return min(days, key=lambda day: (self.asked.get(day, -math.inf), day), default=None)

    def _refresh(self, wanted: dict[str, str]):
        """One visitor asks, and the others get what is known until then."""
        if not self._due(wanted) or not self.lock.acquire(blocking=False):
            return
        try:
            day = self._due(wanted)
            if not day:
                return
            before = self.known.get(day, {})
            try:
                table = self.source.scoreboard(date.fromisoformat(day))
                games = {g["GAME_ID"]: g for g in (dict(zip(table.columns, r, strict=True)) for r in table.rows)}
                newer = {i: g for i, g in games.items()
                         if i not in before or g["UPDATED_AT"] >= before[i]["UPDATED_AT"]}
                recent = {d: known for d, known in self.known.items() if d in wanted.values()}
                self.known, self.failures = recent | {day: before | newer}, 0
                wait = WAIT
            except SourceError as error:
                print(f"Scores of {day}: {error}", flush=True)
                wait = min(WAIT * 2 ** self.failures, LONGEST_WAIT)
                self.failures = min(self.failures + 1, 10)
            self.asked = {d: at for d, at in self.asked.items() if d in wanted.values()} | {day: self.clock()}
            self.ask_at = self.clock() + wait
        finally:
            self.lock.release()
