"""Ratings from 0 to 100, where 50 is average: one for each team, and for players offense, defense and both combined.

No single stat sees everything, so several are combined. Each is first turned into the distance
from the average, in standard deviations, so that they can be added. This is the project's own method:
the parts are well known, but the weights are a judgement. They are explained in README.md.
"""
import math
from collections import defaultdict
from statistics import fmean, pstdev

OFFENSE_WEIGHTS = {
    "creation": 0.30,       # how much of the offense a player carries
    "scoring": 0.15,        # points beyond what a poor shooter makes of the same shots. OBPM and OWS count it too
    "obpm": 0.20,           # points added while playing, estimated from the box score
    "ows": 0.15,            # wins added over the season, so also playing often
    "on_off": 0.20,         # how much more the team scores with the player, which also sees what no box score does
}
DEFENSE_WEIGHTS = {
    "dbpm": 0.35,           # points saved while playing, estimated from the box score
    "shots": 0.25,          # how much worse opponents shoot with this player closest
    "dws": 0.20,            # wins added over the season
    "on_off": 0.20,         # how much less the team allows with the player
}
# Offense can be measured better, and differs more between players.
OFFENSE_SHARE = 0.75
PLAYER_RATINGS = ("RATING", "OFFENSE_RATING", "DEFENSE_RATING")
TEAM_WEIGHTS = {
    "strength": 0.50,       # net rating adjusted for opponents: the best measure of how good a team is
    "record": 0.35,         # in the end, winning is what counts
    "form": 0.15,           # the last ten games
}
# With few minutes a number is mostly luck, so it is pulled towards average: halfway after this many minutes.
STEADY_BPM = 300
STEADY_ON_OFF = 1000
STEADY_SHOTS = 1000  # opponents missing open shots is luck too
POOR_SHOOTER = 0.06  # true shooting below average, 51.5% when the average is 57.5%
FORM_GAMES = 10
# After one game nobody is known to be great or poor. The ratings spread out as games are played, up to this many.
FULL_SPREAD_GAMES = 15
# How fast the rating approaches 0 and 100. Stars are further from the average player than the best
# teams are from the average team.
PLAYER_SPREAD, TEAM_SPREAD = 3, 2
# Finished ratings above average are moved closer to 100, so that the very best end up above 90.
STRETCH = 1.3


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
    return [50 + 50 * math.tanh(sure * d / spread) for d in distances(totals)]


def stretch(rating: float) -> float:
    """The last step. It keeps the order, and leaves 50 and below as they are.

    Ratings are never rounded here, only on the website: close ones could become equal.
    """
    if rating <= 50:
        return rating
    # The same as 50 + 50 * tanh(STRETCH * atanh(rating / 50 - 1)), but it can handle 100.
    up, down = (rating / 50) ** STRETCH, (2 - rating / 50) ** STRETCH
    return 50 + 50 * (up - down) / (up + down)


def on_off(rows: list[dict], stat: str) -> dict[int, float]:
    """The team's number with the player minus without, over all teams of the season, weighted by minutes."""
    sides = {(r["VS_PLAYER_ID"], r["TEAM_ID"], r["COURT_STATUS"]): r for r in rows}
    total, minutes = defaultdict(float), defaultdict(float)
    for (player, team, status), on in sides.items():
        off = sides.get((player, team, "Off"))
        if status != "On" or not off or None in (on["MIN"], on.get(stat), off.get(stat)):
            continue
        total[player] += on["MIN"] * (on[stat] - off[stat])
        minutes[player] += on["MIN"]
    return {p: total[p] / (minutes[p] + STEADY_ON_OFF) for p in total}


def most_games(rows: list[dict]) -> int:
    return max(r.get("GP") or 0 for r in rows)


def creation(player: dict) -> float:
    """An assist is worth about 2.3 points, and half of that is credited to the passer.

    Turnovers are left out: they mostly follow from having the ball, and OBPM and Win Shares already count them.
    """
    return (player["PTS"] + 1.15 * player["AST"]) / player["GP"]


def scoring(players: list[dict]) -> list[float | None]:
    """Points per game beyond what a poor shooter would make of the same shots and free throws."""
    tries = [2 * (p["FGA"] + 0.44 * p["FTA"]) for p in players]
    if not sum(tries):
        return [None] * len(players)
    poor = sum(p["PTS"] for p in players) / sum(tries) - POOR_SHOOTER
    return [(p["PTS"] - poor * t) / p["GP"] for p, t in zip(players, tries, strict=True)]


def points_saved(rows: list[dict]) -> dict[int, float]:
    """Points per game that opponents lose on shots with this player closest, compared to how they usually shoot."""
    return {r["CLOSE_DEF_PERSON_ID"]: -2 * r["PCT_PLUSMINUS"] * r["D_FGA"] for r in rows
            if r["DEFENSE_CATEGORY"] == "Overall" and None not in (r.get("PCT_PLUSMINUS"), r.get("D_FGA"))}


def steady(value: float | None, minutes: float, halfway: float) -> float | None:
    return None if value is None else value * minutes / (minutes + halfway)


def player_ratings(players: list[dict], on_off_rows: list[dict], shot_rows: list[dict]) -> dict[int, dict[str, float]]:
    """Offense, defense, and both combined, which is the overall rating.

    players: calc_player rows of those who play enough to be ranked, who are compared to each other.
    """
    if not players:
        return {}
    ids, games = [p["PLAYER_ID"] for p in players], most_games(players)
    scores, allows = on_off(on_off_rows, "OFF_RATING"), on_off(on_off_rows, "DEF_RATING")
    saved = points_saved(shot_rows)
    offense = combine({
        "scoring": scoring(players),
        "creation": [creation(p) for p in players],
        "obpm": [steady(p["OBPM"], p["MIN"], STEADY_BPM) for p in players],
        "ows": [p["OWS"] for p in players],
        "on_off": [scores.get(i, 0) for i in ids],
    }, OFFENSE_WEIGHTS, PLAYER_SPREAD, games)
    defense = combine({
        "dbpm": [steady(p["DBPM"], p["MIN"], STEADY_BPM) for p in players],
        "shots": [steady(saved.get(p["PLAYER_ID"]), p["MIN"], STEADY_SHOTS) for p in players],
        "dws": [p["DWS"] for p in players],
        "on_off": [-allows.get(i, 0) for i in ids],
    }, DEFENSE_WEIGHTS, PLAYER_SPREAD, games)
    # Combined before stretching, so that stretching never changes who is ahead.
    ratings = {i: (OFFENSE_SHARE * o + (1 - OFFENSE_SHARE) * d, o, d)
               for i, o, d in zip(ids, offense, defense, strict=True)}
    return {i: dict(zip(PLAYER_RATINGS, map(stretch, three), strict=True)) for i, three in ratings.items()}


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
    """Of an earlier season there are no games, but its teams have a FORM that was calculated from them."""
    if not teams:
        return {}
    recent = form(teams, games) if games else {t["TEAM_ID"]: t.get("FORM") for t in teams}
    ratings = combine({
        "strength": [t.get("ADJ_NETRTG") for t in teams],
        "record": [t.get("W_PCT") for t in teams],
        "form": [recent.get(t["TEAM_ID"]) for t in teams],
    }, TEAM_WEIGHTS, TEAM_SPREAD, most_games(teams))
    return {t["TEAM_ID"]: stretch(rating) for t, rating in zip(teams, ratings, strict=True)}
