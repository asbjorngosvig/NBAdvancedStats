"""Download job. Run after games:  python -m nbastats.update

Compares the number of finished games with what each dataset was last built
from, and refreshes only what is out of date. The schedule is refreshed every time. Use --force for the morning run,
which picks up stat corrections and late tracking data. An answer with far fewer rows than before is not
saved. If the smaller number is right, use --allow-fewer, best together with --only.
"""
import argparse
import sys
import time
from datetime import date

from . import calculate, db, history, injuries, periods, starters, trophies
from .datasets import SCHEDULE, WHOLE_SEASON, build_catalog
from .source import NbaSource, SourceError

MAX_CONSECUTIVE_FAILURES = 3


class BadData(Exception):
    """NBA.com answered, but the answer should not replace what we have."""


def check_rows(dataset, rows, previous, allow_fewer=False):
    if not rows and (previous or not dataset.allow_empty) and not (allow_fewer and dataset.allow_empty):
        raise BadData("empty response, kept the previous data")
    # Within a season tables only grow, so a sudden drop means a partial response.
    if rows and not allow_fewer and previous and previous >= 10 and len(rows) < previous / 2:
        raise BadData(f"only {len(rows)} rows, had {previous}, kept the previous data")


def current_season(today: date | None = None) -> str:
    today = today or date.today()
    start = today.year if today.month >= 10 else today.year - 1
    return f"{start}-{(start + 1) % 100:02d}"


def default_season_types(today: date | None = None) -> list[str]:
    today = today or date.today()
    return ["Regular Season", "PlayIn", "Playoffs"] if 4 <= today.month <= 6 else ["Regular Season"]


def update(con, source, season, season_type, force=False, only=None, log=print, allow_fewer=False) -> int:
    """Returns the number of datasets that failed."""
    if force:  # remembered even if NBA.com does not answer now, so that the next run does it
        db.mark_stale(con, [r["dataset"] for r in con.execute(
            "SELECT dataset FROM dataset_status WHERE season=? AND season_type=?", (season, season_type))
            if r["dataset"] != calculate.STATUS and (not only or only in r["dataset"])], season, season_type)
    games = source.fetch("LeagueGameLog", {"player_or_team_abbreviation": "T"}, season, season_type)
    col = {c: i for i, c in enumerate(games.columns)}
    finals = {r[col["GAME_ID"]] for r in games.rows if r[col["WL"]]}
    teams = sorted({r[col["TEAM_ID"]] for r in games.rows})
    if not finals:
        log(f"{season} {season_type}: no finished games")
        return 0
    status = {r["dataset"]: r for r in con.execute(
        "SELECT * FROM dataset_status WHERE season=? AND season_type=?", (season, season_type))}

    def fresh(key):
        s = status.get(key)
        return s and not s["error"] and s["games"] == len(finals)

    todo = [d for d in build_catalog(teams)
            if (force or not fresh(d.key)) and (not only or only in d.key)
            and (not d.season_types or season_type in d.season_types)]
    db.mark_stale(con, [d.key for d in todo], season, season_type)
    log(f"{season} {season_type}: {len(finals)} finished games, {len(todo)} datasets to refresh")
    failed = streak = 0
    for i, d in enumerate(todo, 1):
        started = time.time()
        try:
            t = source.fetch(d.endpoint, d.params, season, season_type, d.result_set)
            check_rows(d, t.rows, status[d.key]["row_count"] if d.key in status else None, allow_fewer)
            n = db.save_slice(con, d.table, t.columns, t.rows, season, season_type, d.const)
            db.set_status(con, d.key, season, season_type, len(finals), n)
            streak = 0
            log(f"[{i}/{len(todo)}] {d.key}: {n} rows ({time.time() - started:.1f}s)")
        except Exception as e:  # one bad dataset must not stop the others
            failed += 1
            db.set_status(con, d.key, season, season_type, error=f"{type(e).__name__}: {e}"[:500])
            log(f"[{i}/{len(todo)}] {d.key}: FAILED {str(e)[:200]}")
            # Only failed requests mean we should back off; odd data is a problem of its own.
            streak = streak + 1 if isinstance(e, SourceError) else 0
            if streak >= MAX_CONSECUTIVE_FAILURES:
                log("Stopping: NBA.com is not responding. The next run continues from here.")
                return failed + len(todo) - i
    return failed


def update_schedule(con, source, season, log=print, allow_fewer=False) -> int:
    """Refreshed on every run, because games are moved without any being finished. Returns 1 if it failed."""
    try:
        t = source.fetch(SCHEDULE.endpoint, SCHEDULE.params, season, WHOLE_SEASON)
        previous = con.execute("SELECT row_count FROM dataset_status WHERE dataset=? AND season=? AND season_type=?",
                               (SCHEDULE.key, season, WHOLE_SEASON)).fetchone()
        check_rows(SCHEDULE, t.rows, previous and previous["row_count"], allow_fewer)
        n = db.save_slice(con, SCHEDULE.table, t.columns, t.rows, season, WHOLE_SEASON, {})
        db.set_status(con, SCHEDULE.key, season, WHOLE_SEASON, row_count=n)
        log(f"{season} schedule: {n} games")
        return 0
    except Exception as e:  # the previous schedule and all stats stay
        db.set_status(con, SCHEDULE.key, season, WHOLE_SEASON, error=f"{type(e).__name__}: {e}"[:500])
        log(f"{season} schedule: FAILED {str(e)[:200]}")
        return 1


def season_before(season: str) -> str:
    year = int(season[:4])
    return f"{year - 1}-{year % 100:02d}"


def update_previous_schedule(con, source, season, log=print) -> int:
    """Last season's games, for the recent games between two teams. They never change, so once is enough."""
    previous = season_before(season)
    if con.execute("""SELECT 1 FROM dataset_status WHERE dataset = ? AND season = ? AND season_type = ?
                      AND updated_at IS NOT NULL""", (SCHEDULE.key, previous, WHOLE_SEASON)).fetchone():
        return 0
    return update_schedule(con, source, previous, log)


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--season", default=current_season())
    p.add_argument("--season-type", action="append", help="default: chosen from the date")
    p.add_argument("--force", action="store_true", help="refresh everything")
    p.add_argument("--only", help="only datasets whose key contains this text")
    p.add_argument("--allow-fewer", action="store_true", help="save answers with far fewer rows than before")
    p.add_argument("--db")
    a = p.parse_args(argv)
    con, source, failed = db.connect(a.db), NbaSource(), 0
    for st in a.season_type or default_season_types():
        try:
            failed += update(con, source, a.season, st, a.force, a.only, lambda m: print(m, flush=True), a.allow_fewer)
        except SourceError as e:
            print(f"{a.season} {st}: could not read the game list: {e}", flush=True)
            failed += 1
        # Also after a failed download: whatever did arrive is saved and can be used.
        if calculate.outdated(con, a.season, st) and not calculate.run(
                con, a.season, st, lambda m: print(m, flush=True)):
            failed += 1
    # Last, so that every game in the game logs is also final in the schedule.
    if not a.only or a.only in SCHEDULE.key:
        failed += update_schedule(con, source, a.season, lambda m: print(m, flush=True), a.allow_fewer)
        failed += update_previous_schedule(con, source, a.season, lambda m: print(m, flush=True))
    if a.season == current_season() and (not a.only or a.only in injuries.DATASET):
        failed += injuries.update(con, source, a.season, log=lambda m: print(m, flush=True))
    if not a.only or a.only in periods.TABLE:
        failed += periods.fill(con, source, a.season, lambda m: print(m, flush=True))
    if not a.only or a.only in starters.TABLE:
        failed += starters.fill(con, source, a.season, log=lambda m: print(m, flush=True), force=a.force)
        # For the positions of players who have not started much yet. It is complete after the first time.
        failed += starters.fill(con, source, season_before(a.season), log=lambda m: print(m, flush=True))
    if a.season == current_season() and (not a.only or a.only in trophies.TABLE):
        failed += trophies.fill(con, source, a.season, log=lambda m: print(m, flush=True))
    if not a.only:
        failed += history.keep_complete(con, source, lambda m: print(m, flush=True))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
