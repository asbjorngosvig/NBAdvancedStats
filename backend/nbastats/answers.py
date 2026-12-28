"""How many visitors picked each player in Pick a player.

Only totals are saved, in a small file of their own: the database with the stats is replaced when new data comes.
Nothing about who answered is ever written to disk.
"""
import ipaddress
import os
import sqlite3
import threading
from collections import Counter
from contextlib import closing
from pathlib import Path

from . import db


def path() -> Path:
    """`ANSWERS_DB`, or beside the database with the stats."""
    return Path(os.environ.get("ANSWERS_DB") or
                Path(os.environ.get("NBA_DB", db.DEFAULT_PATH)).resolve().with_name("answers.sqlite"))


def connect() -> sqlite3.Connection:
    con = sqlite3.connect(path(), timeout=0.5)
    con.execute("""CREATE TABLE IF NOT EXISTS answers (
        season TEXT NOT NULL, first INTEGER NOT NULL, second INTEGER NOT NULL,
        picked_first INTEGER NOT NULL DEFAULT 0 CHECK (picked_first >= 0),
        picked_second INTEGER NOT NULL DEFAULT 0 CHECK (picked_second >= 0),
        PRIMARY KEY (season, first, second), CHECK (first < second)) WITHOUT ROWID""")
    return con


def totals(season: str, pair: tuple[int, int]) -> dict[int, int]:
    with closing(connect()) as con:
        found = con.execute("SELECT picked_first, picked_second FROM answers WHERE (season, first, second) = (?, ?, ?)",
                            (season, *pair)).fetchone()
    return dict(zip(pair, found or (0, 0), strict=True))


def add(season: str, pair: tuple[int, int], choice: int):
    """In one statement, so that simultaneous answers all count."""
    first = int(choice == pair[0])
    with closing(connect()) as con, con:
        con.execute("""INSERT INTO answers VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET
                       picked_first = picked_first + excluded.picked_first,
                       picked_second = picked_second + excluded.picked_second""", (season, *pair, first, 1 - first))


def visitor(address: str | None) -> str | None:
    """Who an address belongs to. A home has a whole range of IPv6 addresses. An address from within the server or this
    computer can be anyone's, so it is nobody's."""
    try:
        found = ipaddress.ip_address(address or "")
    except ValueError:
        return None
    if isinstance(found, ipaddress.IPv6Address):
        found = found.ipv4_mapped or ipaddress.ip_network((found, 64), strict=False).network_address
    return str(found) if found.is_global else None


class Limit:
    """Against stuffing the ballot. Only in memory, and forgotten after an hour at the latest.

    An address counts once for each pair, and not for endlessly many. Those behind the same address share this, so one
    of them may not count, but everyone sees the totals."""
    SECONDS = 3600
    WAIT = 1  # for the answers before it. Without an end, a file that is stuck would keep the whole API waiting
    EACH, UNKNOWN, ALL = 150, 600, 5000

    def __init__(self):
        self.lock = threading.Lock()
        self.forget()

    def forget(self):
        self.pairs, self.count, self.timer = set(), Counter(), None

    def expire(self):
        with self.lock:
            self.forget()

    def take(self, who: str | None, pair: tuple, save) -> bool:
        """Saves if there is room. An answer that could not be saved uses nothing."""
        if not self.lock.acquire(timeout=self.WAIT):
            raise sqlite3.OperationalError("too many answers are waiting")
        try:
            if (who and (who, pair) in self.pairs) or self.count.total() >= self.ALL \
                    or self.count[who] >= (self.EACH if who else self.UNKNOWN):
                return False
            save()
            self.count[who] += 1
            if who:
                self.pairs.add((who, pair))
            if not self.timer:
                self.timer = threading.Timer(self.SECONDS, self.expire)
                self.timer.daemon = True
                self.timer.start()
            return True
        finally:
            self.lock.release()
