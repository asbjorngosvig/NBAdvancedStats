"""The last games of every team, and of every player: the ones they played themselves, also for an earlier team.

The formulas are those of the season. What a few games cannot tell comes from the whole season: how good the
opponents are, and what is average in the league, so that a PER of 15 and a BPM of 0 mean the same as there.
"""
import pandas as pd

from .player import add_up, average_per, calc_stints, league_totals
from .team import known_strength, pair_games, team_stats

GAMES = 10


def last_games(games: pd.DataFrame, key: str) -> pd.DataFrame:
    return games.sort_values(["GAME_DATE", "GAME_ID"]).groupby(key).tail(GAMES)


def recent_teams(team_games: pd.DataFrame, season: pd.DataFrame) -> pd.DataFrame:
    """Like calc_team(). season: calc_team() for all these games."""
    league = league_totals(season)
    return team_stats(last_games(pair_games(team_games), "TEAM_ID"),
                      known_strength(season, 100 * league.PTS / league.POSS))


def recent_players(player_games: pd.DataFrame, team_games: pd.DataFrame, season: pd.DataFrame,
                   positions: pd.Series) -> pd.DataFrame:
    """Like calc_player(). Both logs must have the same games, and season is calc_team() for them.

    A player's numbers are compared to those of the team in exactly the same games. So every set of games that somebody
    needs is treated as a team of its own, with all who played in them. Regulars mostly share the same set.
    """
    league = league_totals(season)
    own = last_games(player_games, "PLAYER_ID")
    sets = own.sort_values("GAME_ID").groupby(["PLAYER_ID", "TEAM_ID"]).GAME_ID.agg(tuple).reset_index(name="GAMES")
    sets["SET"] = sets.groupby(["TEAM_ID", "GAMES"]).ngroup()
    members = sets.drop_duplicates("SET").explode("GAMES").rename(columns={"GAMES": "GAME_ID"})[
        ["SET", "TEAM_ID", "GAME_ID"]]

    def of_sets(rows):
        return rows.merge(members, on=["TEAM_ID", "GAME_ID"]).drop(columns="TEAM_ID").rename(columns={"SET": "TEAM_ID"})

    teams = team_stats(of_sets(pair_games(team_games)), known_strength(season, 100 * league.PTS / league.POSS))
    stints = calc_stints(of_sets(player_games), teams, positions, league)
    stints = stints.merge(sets[["PLAYER_ID", "SET"]], left_on=["PLAYER_ID", "TEAM_ID"], right_on=["PLAYER_ID", "SET"])

    return add_up(own, stints, positions, average_per(calc_stints(player_games, season, positions, league)))
