"""Checks that the downloaded data is complete and consistent:  python -m nbastats.validate

Errors mean the data should not be published. Warnings are known kinds of
disagreement inside NBA.com's own data.
"""
import argparse
import sys
from contextlib import closing
from datetime import date

from . import calculate, career, db, injuries, periods, starters, trophies
from .datasets import SCHEDULE, WHOLE_SEASON, build_catalog
from .update import current_season

BOX_SCORE = ["FGM", "FGA", "FG3M", "FG3A", "FTM", "FTA", "OREB", "DREB", "REB", "AST", "STL", "BLK", "PF", "PTS"]


def validate(con, season: str, season_type: str) -> tuple[list[str], list[str]]:
    errors, warnings = [], []
    args = (season, season_type)
    scope = "SEASON = ? AND SEASON_TYPE = ?"
    tables = {r["name"] for r in con.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}

    def rows(sql):
        return con.execute(sql.replace("{scope}", scope), args * sql.count("{scope}")).fetchall()

    if not {"team_games", "player_games"} <= tables or not rows("SELECT 1 FROM team_games WHERE {scope} LIMIT 1"):
        return [f"no game logs for {season} {season_type}"], warnings

    # Completeness
    teams = [r["TEAM_ID"] for r in rows("SELECT DISTINCT TEAM_ID FROM team_games WHERE {scope}")]
    if season_type == "Regular Season" and len(teams) != 30:
        errors.append(f"{len(teams)} teams in the game log, expected 30")
    games = rows("SELECT COUNT(DISTINCT GAME_ID) n FROM team_games WHERE {scope} AND WL IS NOT NULL")[0]["n"]
    status = {r["dataset"]: r for r in con.execute(
        "SELECT * FROM dataset_status WHERE season = ? AND season_type = ?", args)}
    for d in build_catalog(teams):
        if d.season_types and season_type not in d.season_types:
            continue
        s = status.get(d.key)
        if s is None:
            errors.append(f"{d.key}: never downloaded")
        elif s["error"]:
            errors.append(f"{d.key}: {s['error']}")
        elif s["games"] != games:
            errors.append(f"{d.key}: out of date ({s['games']} of {games} games)")
        else:
            n = 0
            if d.table in tables:
                where = scope + "".join(f" AND {db.q(c)} = ?" for c in d.const)
                n = con.execute(f"SELECT COUNT(*) FROM {db.q(d.table)} WHERE {where}",
                                (*args, *d.const.values())).fetchone()[0]
            if n != s["row_count"]:
                errors.append(f"{d.key}: {n} rows, but {s['row_count']} were downloaded")
    if season_type == "Regular Season":
        for t in ("team_base", "team_advanced", "team_shot_zones", "team_hustle", "standings"):
            if t in tables:
                n = rows(f"SELECT COUNT(*) n FROM {t} WHERE {{scope}}")[0]["n"]
                if n != 30:
                    errors.append(f"{t}: {n} rows, expected 30")

    # Game logs
    for r in rows("""SELECT GAME_ID, COUNT(*) n, SUM(WL = 'W') w, SUM(PLUS_MINUS) pm FROM team_games
                     WHERE {scope} AND WL IS NOT NULL GROUP BY GAME_ID HAVING n != 2 OR w != 1 OR pm != 0"""):
        errors.append(f"game {r['GAME_ID']}: {r['n']} teams, {r['w']} winners, margins sum to {r['pm']}")
    for r in rows("""SELECT GAME_ID, PLAYER_ID, COUNT(*) n FROM player_games WHERE {scope}
                     GROUP BY GAME_ID, PLAYER_ID HAVING n > 1"""):
        errors.append(f"player {r['PLAYER_ID']} appears {r['n']} times in game {r['GAME_ID']}")
    for t in ("team_games", "player_games"):
        n = rows(f"""SELECT COUNT(*) n FROM {t} WHERE {{scope}} AND
                     (FGM > FGA OR FG3M > FG3A OR FTM > FTA OR FG3M > FGM OR PTS != 2 * FGM + FG3M + FTM)""")[0]["n"]
        if n:
            errors.append(f"{t}: {n} rows with impossible shooting numbers")
    n = rows("""SELECT COUNT(*) n FROM player_games WHERE {scope} AND GAME_ID NOT IN
                (SELECT GAME_ID FROM team_games WHERE {scope})""")[0]["n"]
    if n:
        errors.append(f"player_games: {n} rows for games that are not in team_games")
    team_sum = ", ".join(f"SUM({c}) {c}" for c in BOX_SCORE)
    for r in rows(f"""SELECT t.GAME_ID, t.TEAM_ID, {', '.join(f't.{c} - p.{c} {c}' for c in BOX_SCORE)}
            FROM (SELECT * FROM team_games WHERE {{scope}} AND WL IS NOT NULL) t
            LEFT JOIN (SELECT GAME_ID, TEAM_ID, {team_sum} FROM player_games WHERE {{scope}}
                       GROUP BY GAME_ID, TEAM_ID) p USING (GAME_ID, TEAM_ID)"""):
        off = [c for c in BOX_SCORE if r[c] != 0]  # NULL when the players are missing
        if off:
            errors.append(f"game {r['GAME_ID']} team {r['TEAM_ID']}: players do not add up to the team in {off}")

    # Schedule
    s = con.execute("SELECT * FROM dataset_status WHERE dataset = ? AND season = ? AND season_type = ?",
                    (SCHEDULE.key, season, WHOLE_SEASON)).fetchone()
    if s is None or s["error"] or SCHEDULE.table not in tables:
        errors.append(f"schedule: {s['error'] if s and s['error'] else 'never downloaded'}")
    else:
        for r in con.execute(f"""
                SELECT t.GAME_ID, t.TEAM_ID, s.STATUS, t.PTS,
                       CASE t.TEAM_ID WHEN s.HOME_TEAM_ID THEN s.HOME_SCORE
                                      WHEN s.AWAY_TEAM_ID THEN s.AWAY_SCORE END SCORE
                FROM (SELECT * FROM team_games WHERE {scope} AND WL IS NOT NULL) t
                LEFT JOIN (SELECT * FROM schedule WHERE SEASON = ?) s USING (GAME_ID)
                WHERE s.STATUS IS NOT 'final' OR SCORE IS NOT t.PTS""", (*args, season)):
            errors.append(f"schedule: game {r['GAME_ID']} team {r['TEAM_ID']} is {r['STATUS'] or 'missing'} with "
                          f"{r['SCORE']} points, {r['PTS']} in the game log")
        n = con.execute("SELECT COUNT(*) - COUNT(DISTINCT GAME_ID) FROM schedule WHERE SEASON = ?",
                        (season,)).fetchone()[0]
        if n:
            errors.append(f"schedule: {n} games are listed twice")
        if days := periods.missing(con, season):
            n = sum(map(len, days.values()))
            warnings.append(f"{periods.TABLE}: {n} finished games have no points per quarter that add up to the score")

        if days := starters.missing(con, season, given_up=True):
            warnings.append(f"{starters.TABLE}: {sum(map(len, days.values()))} finished games have no starters")
        # Not an error: the page of a team says when its list is from.
        r = con.execute("SELECT * FROM dataset_status WHERE dataset = ? AND season = ? AND season_type = ?",
                        (injuries.DATASET, season, WHOLE_SEASON)).fetchone()
        if r is None or r["error"]:
            warnings.append(f"injuries: {r['error'] if r else 'never downloaded'}")
        elif late := set(injuries.outdated(con, season, date.today())) & set(teams):  # not guests in preseason
            warnings.append(f"injuries: {len(late)} teams have played since their last injury report")

    # Against NBA.com's own season tables
    log = {r["TEAM_ID"]: r for r in rows("""SELECT TEAM_ID, TEAM_NAME, SUM(WL = 'W') W, SUM(WL = 'L') L, SUM(PTS) PTS
        FROM team_games WHERE {scope} AND WL IS NOT NULL GROUP BY TEAM_ID""")}
    s = status.get(calculate.STATUS)
    if s is None or not {"calc_team", "calc_player"} <= tables:
        errors.append("calculated stats: never calculated")
    elif s["error"]:
        errors.append(f"calculated stats: {s['error']}")
    else:
        if s["games"] != games:
            errors.append(f"calculated stats: out of date ({s['games']} of {games} games)")
        calc = {r["TEAM_ID"]: (r["W"], r["L"], r["PTS"]) for r in rows("SELECT * FROM calc_team WHERE {scope}")}
        for team in sorted(calc.keys() | log.keys()):
            g = log.get(team)
            if g is None or calc.get(team) != (g["W"], g["L"], g["PTS"]):
                errors.append(f"calc_team: team {team} does not match the game log")
        wrong = rows("""SELECT COUNT(*) n FROM
            (SELECT PLAYER_ID, COUNT(*) GP, SUM(PTS) PTS FROM player_games
             WHERE {scope} AND WL IS NOT NULL GROUP BY PLAYER_ID) g
            FULL JOIN (SELECT PLAYER_ID, GP, PTS FROM calc_player WHERE {scope}) c USING (PLAYER_ID)
            WHERE g.GP IS NOT c.GP OR g.PTS IS NOT c.PTS""")[0]["n"]
        if wrong:
            errors.append(f"calc_player: {wrong} players do not match the game log")
        # The last ten games, added up in another way than in calc/recent.py.
        for log_table, one in (("team_games", "TEAM_ID"), ("player_games", "PLAYER_ID")):
            table = calculate.LAST_10[f"calc_{one[:-3].lower()}"]
            if table not in tables:
                errors.append(f"{table}: never calculated")
                continue
            wrong = rows(f"""SELECT COUNT(*) n FROM
                (SELECT {one}, COUNT(*) GP, SUM(PTS) PTS FROM
                    (SELECT {one}, PTS, ROW_NUMBER() OVER (PARTITION BY {one} ORDER BY GAME_DATE DESC, GAME_ID DESC) n
                     FROM {log_table} WHERE {{scope}} AND WL IS NOT NULL) WHERE n <= 10 GROUP BY {one}) g
                FULL JOIN (SELECT {one}, GP, PTS FROM {table} WHERE {{scope}}) c USING ({one})
                WHERE g.GP IS NOT c.GP OR g.PTS IS NOT c.PTS""")[0]["n"]
            if wrong:
                errors.append(f"{table}: {wrong} rows do not match the last ten games in the game log")
    if "standings" in tables:
        for r in rows("SELECT * FROM standings WHERE {scope}"):
            g = log.get(r["TEAMID"])
            if g and (g["W"], g["L"]) != (r["WINS"], r["LOSSES"]):
                errors.append(f"{g['TEAM_NAME']}: {g['W']}-{g['L']} in the game log, "
                              f"{r['WINS']}-{r['LOSSES']} in the standings")
    if "team_base_totals" in tables:
        for r in rows("SELECT * FROM team_base_totals WHERE {scope}"):
            g = log.get(r["TEAM_ID"])
            if g and g["PTS"] != r["PTS"]:
                warnings.append(f"{g['TEAM_NAME']}: {g['PTS']} points in the game log, "
                                f"{r['PTS']} in NBA.com's season totals")
    return errors, warnings


def validate_careers(con, season: str) -> tuple[list[str], list[str]]:
    """The earlier seasons that careers are added up from, see history.py."""
    errors, warnings = [], []
    missing = career.missing_seasons(con, season)
    if missing is None:
        return errors, ["careers: the list of players does not say when they began"]
    if missing:
        warnings.append(f"careers: {len(missing)} earlier seasons are missing ({missing[0]} to {missing[-1]}), "
                        "run nbastats.history")
    if not career.stored_seasons(con):
        return errors, warnings
    for r in con.execute(f"""
            SELECT s.season, s.row_count expected, s.error, COUNT(h.PLAYER_ID) n, COUNT(DISTINCT h.PLAYER_ID) players,
                   SUM(h.BPM * h.POSS) / SUM(h.POSS) bpm,
                   SUM(FGM > FGA OR FG3M > FG3A OR FTM > FTA OR FG3M > FGM OR PTS != 2 * FGM + FG3M + FTM
                       OR GP < 1 OR GP > 90 OR MIN > 60 * GP) wrong
            FROM dataset_status s LEFT JOIN {career.HISTORY} h ON h.SEASON = s.season AND h.SEASON_TYPE = s.season_type
            WHERE s.dataset = ? AND s.season < ? GROUP BY s.season""", (career.HISTORY, season)):
        name = f"careers: {r['season']}"
        if r["error"]:
            errors.append(f"{name}: {r['error']}")
        if r["n"] != (r["expected"] or 0):
            errors.append(f"{name}: {r['n']} players, but {r['expected']} were stored")
        if r["n"] != r["players"]:
            errors.append(f"{name}: some players are listed twice")
        if r["wrong"]:
            errors.append(f"{name}: {r['wrong']} players with impossible numbers")
        if abs(r["bpm"] or 0) > 0.1:  # 0 is average by definition
            errors.append(f"{name}: BPM is {r['bpm']:.2f} on average, expected 0")
    if missing:
        return errors, warnings
    began = {r[0]: int(r[1]) for r in con.execute(
        "SELECT PERSON_ID, FROM_YEAR FROM players WHERE SEASON = ? AND FROM_YEAR > 0", (season,))}
    unknown = 0
    for p in con.execute("SELECT * FROM calc_player WHERE SEASON = ? AND SEASON_TYPE = ?",
                         (season, career.SEASON_TYPE)).fetchall():
        whole = career.of_player(con, season, p["PLAYER_ID"], dict(p))
        if not whole or any(whole["stats"][c] < p[c] for c in ("GP", "PTS")):
            errors.append(f"careers: player {p['PLAYER_ID']} has less than this season")
        elif whole["seasons"] == 1 and began.get(p["PLAYER_ID"], int(season[:4])) < int(season[:4]):
            unknown += 1
    if unknown:
        warnings.append(f"careers: {unknown} players have no earlier games, but NBA.com says that they began earlier")
    return errors, warnings


def validate_earlier(con, season: str) -> tuple[list[str], list[str]]:
    """The stats of earlier seasons, which are kept without their game logs."""
    errors, warnings, args = [], [], (career.SEASON_TYPE,)
    stored = {r["season"]: r["games"] for r in con.execute(
        "SELECT season, games FROM dataset_status WHERE dataset = ? AND season_type = ? AND season < ? AND games > 0",
        (calculate.STATUS, career.SEASON_TYPE, season))}
    if without := sorted(career.stored_seasons(con) - {season} - stored.keys()):
        warnings.append(f"earlier seasons: {len(without)} have no stats ({without[0]} to {without[-1]}), "
                        "run nbastats.history")
    if not stored:
        return errors, warnings
    teams = {r["SEASON"]: r for r in con.execute("""
        SELECT SEASON, COUNT(*) n, COUNT(DISTINCT TEAM_ID) teams, SUM(GP) gp, SUM(W) w, SUM(PTS) - SUM(OPP_PTS) points,
               SUM(FORM IS NULL) no_form FROM calc_team WHERE SEASON_TYPE = ? GROUP BY SEASON""", args)}
    # Careers have the same numbers, from the same download.
    players = {r["SEASON"]: r["n"] for r in con.execute(f"""
        SELECT SEASON, SUM(c.GP IS NOT h.GP OR c.PTS IS NOT h.PTS OR c.FG3M IS NOT h.FG3M
                           OR c.FG3A IS NOT h.FG3A) n
        FROM (SELECT * FROM calc_player WHERE SEASON_TYPE = ?) c
        FULL JOIN (SELECT * FROM {career.HISTORY} WHERE SEASON_TYPE = ?) h USING (SEASON, PLAYER_ID)
        GROUP BY SEASON""", args * 2)}
    for name, games in sorted(stored.items()):
        t = teams.get(name)
        if not t or (t["gp"], t["w"], t["points"]) != (2 * games, games, 0) or t["n"] != t["teams"]:
            errors.append(f"calc_team: {name} does not add up to {games} games")
        elif t["no_form"]:
            errors.append(f"calc_team: {name} has {t['no_form']} teams without form")
        if players.get(name) != 0:
            errors.append(f"calc_player: {name} has {players.get(name) or 'no'} players who do not match the careers")
    unknown = con.execute(f"""SELECT COUNT(DISTINCT PLAYER_ID) FROM calc_player WHERE SEASON < ? AND PLAYER_ID NOT IN
                              (SELECT PERSON_ID FROM {career.ALL_PLAYERS})""", (season,)).fetchone()[0]
    if unknown:
        warnings.append(f"{career.ALL_PLAYERS}: {unknown} players of earlier seasons are missing")
    return errors, warnings


def validate_threes(con, season: str) -> tuple[list[str], list[str]]:
    """What Real 3P% is made of, see calc/threes.py."""
    errors = []
    # In no season since 2003-04 was the league below 34% or above 37%.
    for r in con.execute("""SELECT SEASON, SUM(FG3M) made, SUM(FG3A) attempted FROM calc_player
                            WHERE SEASON_TYPE = ? AND SEASON <= ? GROUP BY SEASON""", (career.SEASON_TYPE, season)):
        # The first days of a season can be anything.
        if (r["attempted"] or 0) >= 5000 and not 0.32 < r["made"] / r["attempted"] < 0.39:
            errors.append(f"threes: {r['SEASON']} has a league average of {r['made'] / r['attempted']:.1%}")
    players = [dict(r) for r in con.execute("SELECT * FROM calc_player WHERE SEASON = ? AND SEASON_TYPE = ?",
                                            (season, career.SEASON_TYPE))]
    if wrong := [p for p, real in career.real_threes(con, season, players).items() if real is not None
                   and not 0.2 < real < 0.5]:
        errors.append(f"threes: {len(wrong)} players have an impossible Real 3P%, such as player {wrong[0]}")
    return errors, []


def validate_trophies(con, season: str) -> tuple[list[str], list[str]]:
    """Championships, MVPs and other honors, see trophies.py. Only warnings, because the
    mistakes would be NBA.com's, and they must not keep new games from the site."""
    if not periods.has_table(con, trophies.ASKED):
        return [], ["trophies: none, run nbastats.trophies"]
    warnings = []
    # An honor that a player can only get once a season, so a second one is a mistake.
    twice = con.execute(f"""SELECT COUNT(*) FROM (SELECT 1 FROM {trophies.TABLE} WHERE AWARD IN
                            ({', '.join('?' * len(trophies.SHOWN))})
                            GROUP BY PLAYER_ID, AWARD, AWARD_SEASON HAVING COUNT(*) > 1)""",
                        list(trophies.SHOWN)).fetchone()[0]
    if twice:
        warnings.append(f"trophies: {twice} are there twice for the same season")
    for award in ("NBA Most Valuable Player", "NBA Finals Most Valuable Player"):
        for r in con.execute(f"""SELECT AWARD_SEASON, COUNT(DISTINCT PLAYER_ID) n FROM {trophies.TABLE} WHERE AWARD = ?
                                 GROUP BY AWARD_SEASON HAVING n > 1""", (award,)):
            warnings.append(f"trophies: {r['n']} players have {award} in {r['AWARD_SEASON']}")
    missing = con.execute(f"""SELECT COUNT(DISTINCT PERSON_ID) FROM players WHERE SEASON = ? AND PERSON_ID NOT IN
                              (SELECT PLAYER_ID FROM {trophies.ASKED})""", (season,)).fetchone()[0]
    if missing:
        warnings.append(f"trophies: {missing} players were not asked for yet")
    return [], warnings


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--season", default=current_season())
    p.add_argument("--season-type", default="Regular Season")
    p.add_argument("--db")
    a = p.parse_args(argv)
    try:
        con = db.connect(a.db, create=False)
    except FileNotFoundError as e:
        print(f"ERROR: {e}")
        return 1
    with closing(con):
        errors, warnings = validate(con, a.season, a.season_type)
        if a.season_type == career.SEASON_TYPE and not (errors and errors[0].startswith("no game logs")):
            for check in (validate_careers, validate_earlier, validate_threes, validate_trophies):
                more = check(con, a.season)
                errors, warnings = errors + more[0], warnings + more[1]
    for w in warnings:
        print(f"warning: {w}")
    for e in errors:
        print(f"ERROR: {e}")
    print(f"{a.season} {a.season_type}: {len(errors)} errors, {len(warnings)} warnings")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
