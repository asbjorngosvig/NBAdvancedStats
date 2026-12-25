"""A small made-up league with consistent player and team box scores, shared by the calc tests."""
import random

import pandas as pd

from nbastats.calc.common import BOX

POSITIONS = ["G", "G", "G-F", "F", "F", "F-C", "C", "C"]
MINUTES = [38, 30, 34, 32, 36, 26, 24, 20]  # 240


def player_line(rng, minutes, big):
    scale = minutes / 36
    fga = round(rng.randint(8, 18) * scale)
    fg3a = 0 if big else round(fga * rng.uniform(0.2, 0.6))
    fg3m = sum(rng.random() < 0.36 for _ in range(fg3a))
    fgm = fg3m + sum(rng.random() < 0.54 for _ in range(fga - fg3a))
    fta = rng.randint(0, 6)
    ftm = sum(rng.random() < 0.78 for _ in range(fta))
    oreb, dreb = rng.randint(0, 4 if big else 1), rng.randint(1, 9 if big else 4)
    return dict(zip(BOX, [2 * fgm + fg3m + ftm, fgm, fga, fg3m, fg3a, ftm, fta, oreb, dreb, oreb + dreb,
                          rng.randint(0, 3 if big else 8), rng.randint(0, 2), rng.randint(0, 3 if big else 1),
                          rng.randint(0, 4), rng.randint(0, 5)], strict=True))


def make_league(pairs, seed=1, traded=False):
    """Returns (team games, player games, positions). Players of team 1 are 101, 102 and so on.

    traded: player 101 moves to team 2 halfway, in exchange for player 201.
    """
    rng, team_rows, player_rows = random.Random(seed), [], []
    for number, sides in enumerate(pairs):
        ids = {"GAME_ID": f"g{number:03}", "GAME_DATE": f"2026-11-{number % 28 + 1:02}"}
        totals = {}
        for team in sides:
            lines = []
            for i, minutes in enumerate(MINUTES):
                player = team * 100 + i + 1
                if traded and number >= len(pairs) / 2:
                    player = {101: 201, 201: 101}.get(player, player)
                lines.append({**ids, "PLAYER_ID": player, "PLAYER_NAME": f"P{player}", "TEAM_ID": team,
                              "TEAM_ABBREVIATION": f"T{team}", "MIN": minutes,
                              **player_line(rng, minutes, big=i >= 5)})
            totals[team] = lines
        while (points := [sum(x["PTS"] for x in totals[t]) for t in sides])[0] == points[1]:
            totals[sides[0]][0]["PTS"] += 1  # no ties
            totals[sides[0]][0]["FTM"] += 1
            totals[sides[0]][0]["FTA"] += 1
        for team, own, other in zip(sides, points, points[::-1], strict=True):
            wl = "W" if own > other else "L"
            player_rows += [{**x, "WL": wl} for x in totals[team]]
            team_rows.append({**ids, "TEAM_ID": team, "TEAM_ABBREVIATION": f"T{team}", "TEAM_NAME": f"Team {team}",
                              "WL": wl, "MIN": 240, **{c: sum(x[c] for x in totals[team]) for c in BOX}})
    positions = pd.Series({t * 100 + i + 1: p for t in {t for s in pairs for t in s}
                           for i, p in enumerate(POSITIONS)})
    return pd.DataFrame(team_rows), pd.DataFrame(player_rows), positions


def round_robin(teams=4, rounds=5):
    return [(a, b) for _ in range(rounds) for a in range(1, teams + 1) for b in range(a + 1, teams + 1)]
