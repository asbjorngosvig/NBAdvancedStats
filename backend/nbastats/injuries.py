"""Who is injured, from the injury report that the NBA publishes every 15 minutes.

Part of the update job. A report only has the teams that play today or tomorrow, and a team is missing until it has
sent in its list. So every team keeps its last list until there is a newer one, and the last report of each of the
days since the job last ran is read too. A team
where nobody is injured is not in the report, except in the name of its game.
"""
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from . import db
from .datasets import SCHEDULE, WHOLE_SEASON
from .periods import has_table
from .source import SourceError, Table

DATASET = "injuries"  # also the name of the table with the players
REPORTS = "injury_reports"  # one row per team, also for those without any injured players
NEW_YORK = ZoneInfo("America/New_York")
STEP = timedelta(minutes=15)
TRIES = 8  # the newest report can be late
DAYS_BACK = 7  # nearly always enough for every team to have played


def utc(moment: datetime) -> str:
    return moment.astimezone(UTC).isoformat(timespec="seconds")


def wanted(con, season: str, now: datetime) -> tuple[list[datetime], bool]:
    """The last reports of the days with games since the previous run, and whether there should be one right now."""
    if not has_table(con, SCHEDULE.table):
        return [], False
    games = {r[0] for r in con.execute(f"SELECT DISTINCT GAME_DATE FROM {SCHEDULE.table} WHERE SEASON = ?", (season,))}
    today = now.astimezone(NEW_YORK).date()
    status = con.execute("SELECT updated_at FROM dataset_status WHERE dataset = ? AND season = ? AND season_type = ?",
                         (DATASET, season, WHOLE_SEASON)).fetchone()
    checked = (status and status["updated_at"]) or ""
    days = [today - timedelta(days=n) for n in range(DAYS_BACK, 0, -1)]
    late = [datetime.combine(d, time(23, 45), NEW_YORK) for d in days if d.isoformat() in games]
    return ([t for t in late if utc(t) > checked],
            bool({today.isoformat(), (today + timedelta(days=1)).isoformat()} & games))


def newest(source, now: datetime) -> tuple[datetime, Table]:
    local = now.astimezone(NEW_YORK)
    at = local.replace(minute=local.minute // 15 * 15, second=0, microsecond=0)
    for _ in range(TRIES):
        if table := source.injury_report(at):
            return at, table
        at -= STEP
    raise SourceError("found no injury report from the last two hours")


def store(con, season: str, at: datetime, table: Table) -> int:
    """Replace the lists of the teams in a report, unless they are from a newer one. Returns the number of teams."""
    ids = {name: r["ID"] for r in con.execute(f"""
        SELECT HOME_TEAM_NAME NAME, HOME_TEAM_ABBREVIATION SHORT, HOME_TEAM_ID ID FROM {SCHEDULE.table} WHERE SEASON = ?
        UNION SELECT AWAY_TEAM_NAME, AWAY_TEAM_ABBREVIATION, AWAY_TEAM_ID FROM {SCHEDULE.table} WHERE SEASON = ?""",
        (season, season)) for name in (r["NAME"], r["SHORT"])}

    def number(name):
        if name not in ids:
            raise SourceError(f"the injury report has an unknown team: {name}")
        return ids[name]

    known = {r["TEAM_ID"]: r["REPORTED_AT"] for r in con.execute(
        f"SELECT TEAM_ID, REPORTED_AT FROM {REPORTS} WHERE SEASON = ?", (season,))} if has_table(con, REPORTS) else {}
    teams: dict[int, dict[str, list]] = {}
    games: dict[tuple, set] = {}
    for day, matchup, name, *player in table.rows:
        mentioned = games.setdefault((day, matchup), set())
        if name:
            mentioned.add(number(name))
        if name and player[0]:
            teams.setdefault(number(name), {}).setdefault(day, []).append(player)
        # And without a player the team has not sent in its list.
    for (day, matchup), mentioned in games.items():
        for team in {number(short) for short in matchup.split("@")} - mentioned:
            teams.setdefault(team, {})[day] = []  # nobody is injured, and then the report leaves the team out
    slices = []
    for team, days in teams.items():
        if known.get(team, "") >= utc(at):
            continue
        day = max(days)  # a team that plays today and tomorrow can have a list for both
        const = {"TEAM_ID": team}
        slices += [(DATASET, table.columns[3:], days[day], const),
                   (REPORTS, ["GAME_DATE", "REPORTED_AT"], [[day, utc(at)]], const)]
    if slices:
        db.save_slices(con, slices, season, WHOLE_SEASON)
    return len(slices) // 2


def update(con, source, season: str, now: datetime | None = None, log=print) -> int:
    """Returns 1 if it failed. What we had stays then, and the next run asks for the same days again."""
    now = now or datetime.now(UTC)
    try:
        late, today = wanted(con, season, now)
        if not late and not today:
            return 0
        if today:  # first, so that it does not depend on the old ones
            at, table = newest(source, now)
            log(f"injuries at {at:%Y-%m-%d %H:%M} in New York: {store(con, season, at, table)} teams")
        for at in reversed(late):
            if table := source.injury_report(at):
                log(f"injuries on {at:%Y-%m-%d}: {store(con, season, at, table)} teams")
            else:
                log(f"injuries on {at:%Y-%m-%d}: no report")
        n = con.execute(f"SELECT COUNT(*) FROM {DATASET} WHERE SEASON = ?",
                        (season,)).fetchone()[0] if has_table(con, DATASET) else 0
        db.set_status(con, DATASET, season, WHOLE_SEASON, row_count=n)
        return 0
    except Exception as e:  # the stats do not depend on this
        db.set_status(con, DATASET, season, WHOLE_SEASON, error=f"{type(e).__name__}: {e}"[:500])
        log(f"injuries: FAILED {str(e)[:200]}")
        return 1


def of_team(con, season: str, team: int) -> tuple[str | None, list]:
    """When the team's list is from, and everyone on it."""
    if not has_table(con, REPORTS):
        return None, []
    report = con.execute(f"SELECT REPORTED_AT FROM {REPORTS} WHERE SEASON = ? AND TEAM_ID = ?",
                         (season, team)).fetchone()
    return report and report[0], con.execute(
        f"SELECT * FROM {DATASET} WHERE SEASON = ? AND TEAM_ID = ? ORDER BY rowid", (season, team)).fetchall()


def outdated(con, season: str, today: date) -> list[int]:
    """Teams that have played since their last list. Yesterday's games may not have been downloaded yet."""
    reported = {r["TEAM_ID"]: r["GAME_DATE"] for r in con.execute(
        f"SELECT TEAM_ID, GAME_DATE FROM {REPORTS} WHERE SEASON = ?", (season,))} if has_table(con, REPORTS) else {}
    games = con.execute(f"""
        SELECT TEAM_ID, MAX(GAME_DATE) DAY FROM
            (SELECT HOME_TEAM_ID TEAM_ID, GAME_DATE, STATUS, SEASON FROM {SCHEDULE.table}
             UNION ALL SELECT AWAY_TEAM_ID, GAME_DATE, STATUS, SEASON FROM {SCHEDULE.table})
        WHERE SEASON = ? AND STATUS = 'final' AND GAME_DATE < ? AND TEAM_ID IS NOT NULL GROUP BY TEAM_ID""",
        (season, (today - timedelta(days=1)).isoformat()))
    return [r["TEAM_ID"] for r in games if reported.get(r["TEAM_ID"], "") < r["DAY"]]
