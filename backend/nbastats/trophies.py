"""Download championships, MVPs and other honors of players:  python -m nbastats.trophies

NBA.com only has them one player at a time. Run it once for everyone in the league, and with --everyone also for those
who played in earlier seasons. It continues where it stopped. After that the update job asks for a few players every
day, those who were asked for the longest ago first, so that new trophies appear within about six weeks.
"""
import argparse
import sys
from datetime import UTC, datetime, timedelta

from . import career, db
from .datasets import WHOLE_SEASON
from .periods import has_table
from .source import NbaSource, SourceError

TABLE = "player_awards"
ASKED = "player_awards_asked"  # when, also for players without any
OLD = timedelta(days=30)
A_DAY = 40  # requests in one update
MAX_FAILURES = 3  # players in a row without an answer
KEPT = {"DESCRIPTION": "AWARD", "SEASON": "AWARD_SEASON", "ALL_NBA_TEAM_NUMBER": "TEAM_NUMBER"}

# What is shown, the most important first, by the name that NBA.com uses.
SHOWN = {
    "NBA Champion": "NBA champion", "NBA Most Valuable Player": "MVP",
    "NBA Finals Most Valuable Player": "Finals MVP", "NBA Defensive Player of the Year": "Defensive Player of the Year",
    "All-NBA": "All-NBA", "NBA All-Star": "All-Star", "All-Defensive Team": "All-Defensive",
    "NBA Rookie of the Year": "Rookie of the Year", "NBA Sixth Man of the Year": "Sixth Man of the Year",
    "NBA Most Improved Player": "Most Improved Player", "NBA Clutch Player of the Year": "Clutch Player of the Year",
    "NBA All-Star Most Valuable Player": "All-Star MVP", "All-Rookie Team": "All-Rookie",
}


def of_player(con, player: int) -> list[dict]:
    """The honors that are shown, with the seasons of each, the latest first."""
    if not has_table(con, TABLE):
        return []
    seasons = {}
    for r in con.execute(f"SELECT DISTINCT AWARD, AWARD_SEASON FROM {TABLE} WHERE PLAYER_ID = ? "
                         "ORDER BY AWARD_SEASON DESC", (player,)):
        seasons.setdefault(r["AWARD"], []).append(r["AWARD_SEASON"])
    return [{"name": name, "seasons": seasons[award]} for award, name in SHOWN.items() if award in seasons]


def wanted(con, season: str, now: datetime, everyone=False) -> list[int]:
    """Players in the league who were never asked for, then those from long ago, then the ones who have stopped."""
    asked = dict(con.execute(f"SELECT PLAYER_ID, ASKED_AT FROM {ASKED}").fetchall()) if has_table(con, ASKED) else {}
    players = [r[0] for r in con.execute(
        "SELECT DISTINCT PERSON_ID FROM players WHERE SEASON = ? ORDER BY PERSON_ID", (season,))]
    old = long_ago(now)

    def in_order(ids):
        return [p for p in ids if p not in asked] + sorted((p for p in ids if asked.get(p, "9") <= old), key=asked.get)
    if not everyone:
        return in_order(players)
    stopped = [r[0] for r in con.execute("SELECT DISTINCT PLAYER_ID FROM calc_player ORDER BY PLAYER_ID DESC")]
    return in_order(players) + in_order([p for p in stopped if p not in set(players)])


def long_ago(now: datetime) -> str:
    return (now - OLD).isoformat(timespec="seconds")


def store(con, player: int, table, now: datetime):
    """NBA.com has a few awards twice, and those are only kept once. It also has several ways to say "no team"."""
    award, season, team, person = (table.columns.index(c) for c in (*KEPT, "PERSON_ID"))
    if any(r[person] != player for r in table.rows):
        raise ValueError("these are the awards of someone else")
    rows = list(dict.fromkeys((r[award], r[season], r[team] if str(r[team]) in ("1", "2", "3") else None)
                              for r in table.rows if r[award] and r[season]))
    const = {"PLAYER_ID": player}
    db.save_slices(con, [(TABLE, list(KEPT.values()), rows, const),
                         (ASKED, ["ASKED_AT"], [[now.isoformat(timespec="seconds")]], const)],
                   WHOLE_SEASON, WHOLE_SEASON)


def fill(con, source, season: str, limit: int | None = A_DAY, everyone=False, now: datetime | None = None,
         log=print) -> int:
    """Returns the number of players that failed or were not tried. What was stored before stays."""
    if not has_table(con, "players"):
        return 0
    now = now or datetime.now(UTC)
    players = wanted(con, season, now, everyone)[:limit]
    failed = streak = 0
    for i, player in enumerate(players, 1):
        try:
            store(con, player, source.fetch("PlayerAwards", {"player_id": player}, season, career.SEASON_TYPE), now)
            streak = 0
        except Exception as e:  # one player must not stop the others
            failed += 1
            # Behind the others next time, so that a few players who always fail do not keep everyone else waiting.
            db.save_slice(con, ASKED, ["ASKED_AT"], [[long_ago(now)]], WHOLE_SEASON, WHOLE_SEASON,
                          {"PLAYER_ID": player})
            log(f"Trophies of player {player}: FAILED {str(e)[:200]}")
            streak = streak + 1 if isinstance(e, SourceError) else 0
            if streak >= MAX_FAILURES:
                log("Stopping: NBA.com is not responding. The next run continues from here.")
                return failed + len(players) - i
        if i % 100 == 0:
            log(f"Trophies: {i} of {len(players)} players")
    if players:
        log(f"Trophies: {len(players) - failed} players updated")
    return failed


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--everyone", action="store_true", help="also those who only played in earlier seasons")
    p.add_argument("--db")
    a = p.parse_args(argv)
    try:
        con = db.connect(a.db, create=False)
    except FileNotFoundError as e:
        print(f"ERROR: {e}")
        return 1
    if not has_table(con, "players"):
        print("No players in the database. Run nbastats.update first.")
        return 1
    season = con.execute("SELECT MAX(SEASON) FROM players").fetchone()[0]
    return 1 if fill(con, NbaSource(), season, None, a.everyone, log=lambda m: print(m, flush=True)) else 0


if __name__ == "__main__":
    sys.exit(main())
