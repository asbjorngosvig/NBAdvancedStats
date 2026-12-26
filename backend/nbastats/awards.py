"""The NBA's 65-game rule: who can still be MVP, or make the All-NBA team, at the end of the season.

A game counts with at least 20 minutes, and two games with 15 to 20 minutes count as well. The game log has
whole minutes. The exception for injuries that end a season after 62 games is left out, because the data does
not tell when that happens.
"""
from collections import defaultdict

GAMES_NEEDED = 65
SEASON_GAMES = 82
FULL_GAME, SHORT_GAME = 20, 15
SHORT_GAMES_ALLOWED = 2


def games_that_count(minutes: list[int | None]) -> int:
    played = [m or 0 for m in minutes]
    short = sum(SHORT_GAME <= m < FULL_GAME for m in played)
    return sum(m >= FULL_GAME for m in played) + min(short, SHORT_GAMES_ALLOWED)


def on_pace(count: int, team_games: int) -> bool:
    """Whether a player who goes on like this gets there. Those who can't get there anymore never are."""
    return count * SEASON_GAMES >= GAMES_NEEDED * team_games


def eligible(player_games: list[dict], players: list[dict], team_games: dict[int, int]) -> set[int]:
    """players: calc_player rows. After a trade, games for every team count, compared to the games of the new team."""
    minutes = defaultdict(list)
    for g in player_games:
        if g["WL"]:  # finished
            minutes[g["PLAYER_ID"]].append(g["MIN"])
    return {p["PLAYER_ID"] for p in players
            if on_pace(games_that_count(minutes[p["PLAYER_ID"]]), team_games.get(p["TEAM_ID"], 0))}
