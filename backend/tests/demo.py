"""Serves the API with a made-up league, for the browser tests:  python tests/demo.py [port]

Every group of stats has the columns of the real one, so all pages have something to show.
The names are invented, and some are long on purpose. Nothing is downloaded.
"""
import json
import os
import random
import sys
import tempfile
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "backend"), str(Path(__file__).parent)]

import pandas as pd  # noqa: E402
from calc_league import make_league, round_robin  # noqa: E402

from nbastats import api, calculate, career, db, history, live, starters  # noqa: E402
from nbastats.datasets import PLAY_TYPES  # noqa: E402
from nbastats.source import Table  # noqa: E402

SEASON, TYPE = "2026-27", "Regular Season"
RETIRED = 197  # played in the earliest season only, in the place of player 107
TEAMS = [("BOS", "Boston Celtics"), ("NYK", "New York Knicks"), ("MIN", "Minnesota Timberwolves"),
         ("POR", "Portland Trail Blazers"), ("OKC", "Oklahoma City Thunder"), ("GSW", "Golden State Warriors")]
FIRST = ["Bartholomew", "Al", "Jean-Christophe", "Žan", "Theo", "Maximiliano", "Kai", "Demetrius"]
LAST = ["Featherstonehaugh-Smith", "Bo", "Van der Westhuizen", "Čapek", "Okonkwo", "Berg Jr."]


def value(rng, stat: str) -> float:
    if stat.endswith("_FGA"):
        return round(rng.uniform(2, 9), 1)
    return round(rng.random(), 3) if "PCT" in stat or stat == "PIE" else round(rng.uniform(0, 30), 1)


def began(player: int) -> int:
    """The second player of every team is a rookie, and the eighth began before the seasons that are stored."""
    return {2: 2026, 8: 2020}.get(player % 100, 2023)


def fill(con):
    rng = random.Random(7)
    team_games, player_games, positions = make_league(round_robin(len(TEAMS), 2))
    abbreviation = {i: t[0] for i, t in enumerate(TEAMS, 1)}
    player_name = {p: (FIRST[p % 100 - 1], LAST[p // 100 - 1]) for p in positions.index}
    for frame in (team_games, player_games):
        frame["TEAM_ABBREVIATION"] = frame.TEAM_ID.map(abbreviation)
        frame["MATCHUP"], frame["PLUS_MINUS"] = "BOS vs. NYK", 5
    team_games["TEAM_NAME"] = team_games.TEAM_ID.map(lambda t: TEAMS[t - 1][1])
    player_games["PLAYER_NAME"] = player_games.PLAYER_ID.map(lambda p: " ".join(player_name[p]))

    def save(table, rows, season_type=TYPE, **const):
        db.save_slice(con, table, list(rows[0]), [list(r.values()) for r in rows], SEASON, season_type, const)

    save("team_games", team_games.to_dict("records"))
    save("player_games", player_games.to_dict("records"))
    save("players", [{
        "PERSON_ID": p, "PLAYER_FIRST_NAME": first, "PLAYER_LAST_NAME": last, "TEAM_ID": p // 100,
        "TEAM_ABBREVIATION": abbreviation[p // 100], "POSITION": positions[p], "JERSEY_NUMBER": str(p % 60),
        "HEIGHT": "6-8", "WEIGHT": "230", "COLLEGE": None, "COUNTRY": "Denmark", "DRAFT_YEAR": 2020, "DRAFT_ROUND": 1,
        "DRAFT_NUMBER": 3, "FROM_YEAR": str(began(p))} for p, (first, last) in player_name.items()])
    wins = team_games[team_games.WL == "W"].groupby("TEAM_ID").size()
    save("standings", [{
        "TEAMID": t, "CONFERENCE": "East" if t % 2 else "West", "DIVISION": "D", "PLAYOFFRANK": (t + 1) // 2,
        "WINS": int(wins.get(t, 0)), "LOSSES": 10 - int(wins.get(t, 0)),
        "RECORD": f"{wins.get(t, 0)}-{10 - wins.get(t, 0)}", "HOME": "3-2", "ROAD": "2-3", "L10": "5-5",
        "STRCURRENTSTREAK": "W 2", "CONFERENCEGAMESBACK": 1.5 * (t // 2)}
        for t in abbreviation])

    groups = json.loads((ROOT / "frontend/src/test/groups.json").read_text(encoding="utf-8"))
    for kind, ids in (("teams", list(abbreviation)), ("players", list(player_name))):
        k = api.KINDS[kind]
        for group, table in k.groups.items():
            if group != "calculated" and group in groups[kind]:
                save(table, [{k.id: i, k.name: "x", **{s: value(rng, s) for s in groups[kind][group]}, "GP": 10,
                              **({"AGE": 20.0 + i * 7 % 19} if table == "player_base" else {})}
                             for i in ids])
        for play in PLAY_TYPES:
            save(f"{kind[:-1]}_play_types", [
                {k.id: i, "TEAM_ID": i if kind == "teams" else i // 100, "TEAM_ABBREVIATION": "BOS",
                 "PERCENTILE": rng.random(), "POSS": value(rng, "POSS"), "POSS_PCT": 0.1, "PPP": 1.05, "EFG_PCT": 0.5}
                for i in ids], PLAY_TYPE=play, TYPE_GROUPING="offensive")
    for t in abbreviation:
        squad = [p for p in player_name if p // 100 == t]
        for status in ("On", "Off"):
            save("player_on_off", [
                {"VS_PLAYER_ID": p, "VS_PLAYER_NAME": ", ".join(player_name[p][::-1]),
                 "TEAM_ABBREVIATION": abbreviation[t], "GP": 10, "MIN": 300.0,
                 "OFF_RATING": 110.0, "DEF_RATING": 108.0, "NET_RATING": rng.uniform(-15, 15)}
                for p in squad], TEAM_ID=t, COURT_STATUS=status)
        five = {"GROUP_ID": "-" + "-".join(map(str, squad[:5])) + "-", "MIN": 88.0,
                "GROUP_NAME": " - ".join(f"{f[0]}. {last}" for f, last in (player_name[p] for p in squad[:5]))}
        save("lineups_base", [five], TEAM_ID=t)
        save("lineups_advanced", [{**five, "OFF_RATING": 115.0, "DEF_RATING": 104.0, "NET_RATING": 11.0}], TEAM_ID=t)

    today, rows = api.game_day(), []

    def scheduled(number, day, start, status, home, away):
        rows.append({
            "GAME_ID": number, "GAME_TYPE": TYPE, "GAME_DATE": day, "START_UTC": start, "STATUS": status,
            "STATUS_TEXT": "Final", "WEEK": 1, "LABEL": None, "SUB_LABEL": None, "SERIES_TEXT": None,
            "IF_NECESSARY": 0, "ARENA": "Arena", "ARENA_CITY": "City", "NEUTRAL": 0, "NATIONAL_TV": "ABC, ESPN",
            **{f"{side}_{c}": v for side, t in (("HOME", home), ("AWAY", away)) for c, v in {
                "TEAM_ID": t, "TEAM_ABBREVIATION": abbreviation[t], "TEAM_NAME": TEAMS[t - 1][1],
                "WINS": 5, "LOSSES": 5, "SCORE": 100 + t if status == "final" else None}.items()}})

    # The games of the game logs, in the evening in New York, which is the next day in UTC.
    for (number, day), sides in team_games.groupby(["GAME_ID", "GAME_DATE"]).TEAM_ID:
        scheduled(number, day, f"{date.fromisoformat(day) + timedelta(days=1)}T01:30:00Z", "final", *map(int, sides))
    for offset in range(-20, 40):
        if offset == 1:
            continue  # a day without games
        for number in range(3):
            home, away = rng.sample(list(abbreviation), 2)
            day = today + timedelta(days=offset)
            status = "final" if offset < 0 else "postponed" if offset == 2 and not number else "scheduled"
            scheduled(f"{offset + 20:03}{number}", day.isoformat(), f"{day + timedelta(days=1)}T0{number}:30:00Z",
                      status, home, away)
    # The scores of the game logs, with quarters that add up to them. Every third game has two overtimes.
    points = {(r.GAME_ID, r.TEAM_ID): int(r.PTS) for r in team_games.itertuples()}
    for i, g in enumerate(rows):
        for side in ("HOME", "AWAY"):
            key = g["GAME_ID"], g[f"{side}_TEAM_ID"]
            if key in points:
                g[f"{side}_SCORE"] = points[key]
                parts = 6 if i % 3 == 0 else 4
                save("game_periods", [{"PERIOD": p + 1, "PTS": points[key] // parts + (p < points[key] % parts)}
                                      for p in range(parts)], season_type="All", GAME_ID=key[0], TEAM_ID=key[1])
    save("schedule", rows, season_type="All")
    for number, sides in team_games.groupby("GAME_ID").TEAM_ID:
        save("starters", [{"TEAM_ID": int(t), "PLAYER_ID": int(100 * t + i), "POSITION": p}
                          for t in sides for i, p in enumerate(starters.POSITIONS, 1)],
             season_type="All", GAME_ID=number)
    listed = [("Out", "Left Knee Surgery"), ("Questionable", "Right Ankle Sprain/Bone Bruise"), ("Probable", "Illness")]
    for t in list(abbreviation)[:-1]:  # and the last team has no report
        save("injury_reports", [{"GAME_DATE": today.isoformat(), "REPORTED_AT": f"{today}T17:30:00+00:00"}],
             season_type="All", TEAM_ID=t)
        save("injuries", [{"PLAYER_NAME": " ".join(player_name[100 * t + i]), "STATUS": status,
                           "KIND": "Injury/Illness", "REASON": reason}
                          for i, (status, reason) in enumerate(listed, 1)], season_type="All", TEAM_ID=t)
    assert calculate.run(con, SEASON, TYPE)
    for season in career.seasons_between(2023, SEASON):
        *logs, _ = make_league(round_robin(len(TEAMS), 2), seed=int(season[:4]))
        for frame in logs:
            frame["TEAM_ABBREVIATION"] = frame.TEAM_ID.map(abbreviation)
        logs[0]["TEAM_NAME"] = logs[0].TEAM_ID.map(lambda t: TEAMS[t - 1][1])
        logs[1]["PLAYER_NAME"] = logs[1].PLAYER_ID.map(lambda p: " ".join(player_name[p]))
        # Somebody who left the league after the first of these seasons.
        logs[1].loc[logs[1].PLAYER_ID == RETIRED - 90, ["PLAYER_ID", "PLAYER_NAME"]] = [RETIRED, "Olaf Retiredsen"]
        team, player = history.season_stats(season, *logs, positions, allow_fewer=True)
        history.store(con, season, team, player[[p == RETIRED or began(p) <= int(season[:4]) for p in player.index]])
    history.store_index(con, pd.DataFrame([{
        "PERSON_ID": p, "PLAYER_FIRST_NAME": first, "PLAYER_LAST_NAME": last, "POSITION": "F", "HEIGHT": "6-9",
        "COUNTRY": "Denmark", "FROM_YEAR": str(2023 if p == RETIRED else began(p))}
        for p, (first, last) in {**player_name, RETIRED: ("Olaf", "Retiredsen")}.items()]))
    db.set_status(con, "team_games", SEASON, TYPE, len(team_games) // 2, len(team_games))
    db.set_status(con, "schedule", SEASON, "All", row_count=len(rows))


class NoScores:
    """The scoreboard of the made-up league, which must never be NBA.com's. The tests have their own scores."""
    def scoreboard(self, day):
        return Table([], [])


def main():
    import uvicorn
    api.scores = live.Scores(NoScores())
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        os.environ["NBA_DB"] = str(Path(folder) / "demo.sqlite")
        con = db.connect()
        fill(con)
        con.close()
        print(f"Made-up league ready at {datetime.now(UTC):%H:%M:%S}", flush=True)
        uvicorn.run(api.app, port=int(sys.argv[1]) if len(sys.argv) > 1 else 8099, log_level="warning")


if __name__ == "__main__":
    main()
