"""One overall rating from 0 to 100 for each player and team, where 50 is average.

No single stat sees everything, so several are combined. Each is first turned into the distance
from the average, in standard deviations, so that they can be added. This is the project's own method:
the parts are well known, but the weights are a judgement. They are explained in README.md.
"""
import math
from collections import defaultdict
from statistics import fmean, pstdev

PLAYER_WEIGHTS = {
    "impact": 0.25,         # BPM: how good a player is while playing
    "vorp": 0.125,          # VORP and WS: how much that was worth over the season, so also playing often
    "win_shares": 0.125,
    "box_score": 0.15,      # PER
    "creation": 0.25,       # how much of the offense a player carries
    "on_off": 0.10,         # how much better the team is with the player, which also sees what no box score does
}
TEAM_WEIGHTS = {
    "strength": 0.50,       # net rating adjusted for opponents: the best measure of how good a team is
    "record": 0.35,         # in the end, winning is what counts
    "form": 0.15,           # the last ten games
}
# With few minutes a number is mostly luck, so it is pulled towards average: halfway after this many minutes.
STEADY_BPM = 300
STEADY_ON_OFF = 1000
FORM_GAMES = 10
# After one game nobody is known to be great or poor. The ratings spread out as games are played, up to this many.
FULL_SPREAD_GAMES = 15
# How fast the rating approaches 0 and 100. Stars are much further from the average player than the best
# teams are from the average team.
PLAYER_SPREAD, TEAM_SPREAD = 3, 1.5


def distances(values: list) -> list[float]:
    """Standard deviations from the average. Missing values count as average."""
    known = [v for v in values if v is not None]
    spread = pstdev(known) if known else 0
    if not spread:
        return [0.0] * len(values)
    average = fmean(known)
    return [0.0 if v is None else (v - average) / spread for v in values]


def combine(parts: dict[str, list], weights: dict[str, float], spread: float, games: float) -> list[float]:
    """`games` is how many games those compared have played."""
    sure = min(games / FULL_SPREAD_GAMES, 1)
    columns = [(weights[name], distances(values)) for name, values in parts.items()]
    totals = [sum(weight * column[i] for weight, column in columns) for i in range(len(columns[0][1]))]
    return [round(50 + 50 * math.tanh(sure * d / spread), 1) for d in distances(totals)]


def on_off(rows: list[dict]) -> dict[int, float]:
    """Net rating with the player minus without, over all teams of the season, weighted by minutes."""
    sides = {(r["VS_PLAYER_ID"], r["TEAM_ID"], r["COURT_STATUS"]): r for r in rows}
    total, minutes = defaultdict(float), defaultdict(float)
    for (player, team, status), on in sides.items():
        off = sides.get((player, team, "Off"))
        if status != "On" or not off or None in (on["MIN"], on["NET_RATING"], off["NET_RATING"]):
            continue
        total[player] += on["MIN"] * (on["NET_RATING"] - off["NET_RATING"])
        minutes[player] += on["MIN"]
    return {p: total[p] / (minutes[p] + STEADY_ON_OFF) for p in total}


def most_games(rows: list[dict]) -> int:
    return max(r.get("GP") or 0 for r in rows)


def creation(player: dict) -> float:
    """An assist is worth about 2.3 points, and half of that is credited to the passer."""
    return (player["PTS"] + 1.15 * player["AST"] - player["TOV"]) / player["GP"]


def player_ratings(players: list[dict], on_off_rows: list[dict]) -> dict[int, float]:
    """players: calc_player rows of those who play enough to be ranked, who are compared to each other."""
    if not players:
        return {}
    difference = on_off(on_off_rows)
    ratings = combine({
        "impact": [p["BPM"] and p["BPM"] * p["MIN"] / (p["MIN"] + STEADY_BPM) for p in players],
        "vorp": [p["VORP"] for p in players],
        "win_shares": [p["WS"] for p in players],
        "box_score": [p["PER"] for p in players],
        "creation": [creation(p) for p in players],
        "on_off": [difference.get(p["PLAYER_ID"], 0) for p in players],
    }, PLAYER_WEIGHTS, PLAYER_SPREAD, most_games(players))
    return {p["PLAYER_ID"]: rating for p, rating in zip(players, ratings, strict=True)}


def form(teams: list[dict], games: list[dict]) -> dict[int, float]:
    """Average margin of the last games, adjusted for the strength of those opponents."""
    strength = {t["TEAM_ID"]: t.get("SRS") or 0 for t in teams}
    sides = defaultdict(list)
    for g in games:
        if g["WL"] in ("W", "L") and g["PTS"] is not None:
            sides[g["GAME_ID"]].append(g)
    margins = defaultdict(list)
    for _, pair in sorted(sides.items(), key=lambda s: (s[1][0]["GAME_DATE"], s[0])):
        if len(pair) == 2:
            for us, them in (pair, pair[::-1]):
                margins[us["TEAM_ID"]].append(us["PTS"] - them["PTS"] + strength.get(them["TEAM_ID"], 0))
    return {team: fmean(m[-FORM_GAMES:]) for team, m in margins.items()}


def team_ratings(teams: list[dict], games: list[dict]) -> dict[int, float]:
    if not teams:
        return {}
    recent = form(teams, games)
    ratings = combine({
        "strength": [t.get("ADJ_NETRTG") for t in teams],
        "record": [t.get("W_PCT") for t in teams],
        "form": [recent.get(t["TEAM_ID"]) for t in teams],
    }, TEAM_WEIGHTS, TEAM_SPREAD, most_games(teams))
    return {t["TEAM_ID"]: rating for t, rating in zip(teams, ratings, strict=True)}
