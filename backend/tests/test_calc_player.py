import numpy as np
import pandas as pd
import pytest

from nbastats.calc.common import BOX
from nbastats.calc.per import adjusted_per_minutes
from nbastats.calc.player import calc_player, calc_stints
from nbastats.calc.team import calc_team
from nbastats.calc.win_shares import (defensive_rating, defensive_win_shares, offensive_win_shares,
                                      points_per_win, points_produced, scoring_possessions)

from calc_league import make_league, round_robin


def frame(**values):
    return pd.DataFrame([{**{c: 0 for c in [*BOX, *("OPP_" + c for c in BOX)]}, **values}]).astype(float)


def solve(traded=False, change=None, pairs=None):
    games, players, positions = make_league(pairs or round_robin(), traded=traded)
    if change:
        change(players)
    team = calc_team(games)
    return team, players, calc_player(players, team, positions), positions


def test_per_by_hand():
    league = pd.Series(dict(PTS=100, FGM=40, FGA=90, FTM=20, FTA=25, OREB=10, DREB=30, REB=40, AST=20,
                            TOV=10, PF=20, PACE=100), dtype=float)
    p = frame(MIN=30, FGM=10, FGA=20, FG3M=2, FTM=4, FTA=5, OREB=1, DREB=4, AST=6, STL=2, BLK=1, TOV=3, PF=2)
    # VOP = 100/101, DRB% = 0.75, factor = 2/3 - 0.0625, assisted share 0.5:
    # 2 + 4 + 16.9792 + 3.6667 - 2.9703 - 7.4257 - 0.3747 + 0.9901 + 0.7426 + 1.9802 + 0.7426 - 0.9109
    # = 19.4197, times 100/80 for pace
    result = adjusted_per_minutes(p, frame(AST=20, FGM=40).assign(PACE=80.0), league)
    assert result[0] == pytest.approx(24.2746, abs=1e-3)


TEAM = dict(MIN=240, FGM=40, FGA=80, PTS=80, TOV=20, OPP_DREB=40)


@pytest.mark.parametrize("team, player, produced, possessions", [
    # 10 baskets, 10 misses that nobody rebounds, 5 turnovers.
    ({}, {}, 20, 25),
    # qAST = 1.14 * 16/40 = 0.456, so own baskets count for 0.886; the assists are worth 1 possession.
    ({"AST": 20}, {"AST": 4}, 19.72, 24.86),
    # ORB% 0.25, play% 0.4, rebound weight 2/3: 0.8 possessions for the rebounds, 1/15 off the rest.
    ({"OREB": 10, "OPP_DREB": 30}, {"OREB": 3}, 20.266667, 22.458333),
])
def test_points_produced_by_hand(team, player, produced, possessions):
    result = points_produced(frame(MIN=48, FGM=10, FGA=20, PTS=20, TOV=5, **player), frame(**{**TEAM, **team}))
    assert [x[0] for x in result] == pytest.approx([produced, possessions])


def test_scoring_possessions_with_free_throws():
    # Half made: 75% of two-shot trips score, and 20 attempts are 8 trips.
    assert scoring_possessions(frame(FGM=40, FTM=10, FTA=20))[0] == pytest.approx(46)


def test_defensive_rating_by_hand():
    team = dict(MIN=240, DREB=40, OPP_FGA=80, OPP_FGM=40, OPP_PTS=80, OPP_TOV=20, POSS=100, DRTG=80)
    # 60 team stops, 12 of them in 48 minutes: 60% of 20 possessions, the same as the team.
    assert defensive_rating(frame(MIN=48), frame(**team))[0] == pytest.approx(80)
    # 5 steals: 5 + 55/5 = 16 stops, 80%, 40 points per 100. 80 + 0.2 * (40 - 80) = 72.
    assert defensive_rating(frame(MIN=48, STL=5), frame(**team, STL=5))[0] == pytest.approx(72)


def test_win_shares_published_example():
    # LeBron James 2008-09, worked out on basketball-reference.com/about/ws.html
    per_win = points_per_win(100.0, 88.7, 91.7)
    assert per_win == pytest.approx(30.95, abs=0.01)
    assert offensive_win_shares(2345.9, 1928.1, 1.083, per_win) == pytest.approx(13.73, abs=0.02)
    assert defensive_win_shares(3054, 19780, 7341, 99.1, 1.083, per_win) == pytest.approx(6.54, abs=0.02)


def test_box_score_rates():
    team, games, p, _ = solve()
    row, own, t = p.loc[101], games[games.PLAYER_ID == 101], team.loc[1]
    minutes, share = own.MIN.sum(), own.MIN.sum() / (t.MIN / 5)
    assert row.GP == len(own) == 15 and row.MIN == minutes == 15 * 38
    assert row.PTS_PG == pytest.approx(own.PTS.sum() / 15)
    assert row.PTS_PER36 == pytest.approx(own.PTS.sum() / minutes * 36)
    assert row.PTS_PER100 == pytest.approx(own.PTS.sum() / (minutes * t.PACE / 48) * 100)
    assert row.EFG_PCT == pytest.approx((own.FGM.sum() + 0.5 * own.FG3M.sum()) / own.FGA.sum())
    assert row.TS_PCT == pytest.approx(own.PTS.sum() / 2 / (own.FGA.sum() + 0.44 * own.FTA.sum()))
    plays = own.FGA.sum() + 0.44 * own.FTA.sum() + own.TOV.sum()
    assert row.USG_PCT == pytest.approx(100 * plays / share / (t.FGA + 0.44 * t.FTA + t.TOV))
    assert row.TOV_PCT == pytest.approx(100 * own.TOV.sum() / plays)
    assert row.AST_PCT == pytest.approx(100 * own.AST.sum() / (share * t.FGM - own.FGM.sum()))
    assert row.OREB_PCT == pytest.approx(100 * own.OREB.sum() / share / (t.OREB + t.OPP_DREB))
    assert row.DREB_PCT == pytest.approx(100 * own.DREB.sum() / share / (t.DREB + t.OPP_OREB))
    assert row.REB_PCT == pytest.approx(100 * own.REB.sum() / share / (t.REB + t.OPP_REB))
    assert row.STL_PCT == pytest.approx(100 * own.STL.sum() / share / t.POSS)
    assert row.BLK_PCT == pytest.approx(100 * own.BLK.sum() / share / (t.OPP_FGA - t.OPP_FG3A))


@pytest.mark.parametrize("traded", [False, True])
def test_league_invariants(traded):
    team, _, p, _ = solve(traded)
    assert np.average(p.PER, weights=p.MIN) == pytest.approx(15)
    # A team's players use all of its plays: usage averages 20% by minutes.
    assert np.average(p.USG_PCT, weights=p.MIN) == pytest.approx(20, abs=0.1)
    # Win Shares are built to add up to about the number of wins.
    assert p.WS.sum() == pytest.approx(team.W.sum(), rel=0.1)
    assert list(p.WS) == pytest.approx(list(p.OWS + p.DWS))
    assert list(p.BPM) == pytest.approx(list(p.OBPM + p.DBPM))
    assert p.drop(columns="FG3_PCT").notna().all().all()  # the big men take no threes


def test_traded_player_is_one_row_with_both_teams():
    team, games, p, positions = solve(traded=True)
    s = calc_stints(games, team, positions)
    s, row = s[s.PLAYER_ID == 101].set_index("TEAM_ID"), p.loc[101]
    assert len(p) == 32 and list(s.index) == [1, 2]
    assert (row.TEAMS, row.TEAM_COUNT, row.TEAM_ID, row.TEAM_ABBREVIATION) == ("T1, T2", 2, 2, "T2")
    assert row.GP == (games.PLAYER_ID == 101).sum() and row.PTS == s.PTS.sum()
    assert row.WS == pytest.approx((s.OWS + s.DWS).sum())
    assert row.VORP == pytest.approx(s.VORP.sum())
    assert row.BPM == pytest.approx(np.average(s.BPM, weights=s.POSS))
    assert row.POSS == pytest.approx(sum(s.MIN[t] * team.PACE[t] / 48 for t in (1, 2)))
    teams = team.loc[s.index]
    available = (s.MIN / (teams.MIN / 5) * (teams.FGA + 0.44 * teams.FTA + teams.TOV)).sum()
    plays = s.FGA.sum() + 0.44 * s.FTA.sum() + s.TOV.sum()
    assert row.USG_PCT == pytest.approx(100 * plays / available)


def test_zero_minutes_and_zero_attempts_are_missing_not_infinite():
    def change(players):
        players.loc[players.PLAYER_ID == 108, ["MIN", *BOX]] = 0
        players.loc[players.PLAYER_ID == 107, BOX] = 0
        # 208 gets a stint of one game without minutes for team 1.
        first = players.index[(players.PLAYER_ID == 108)][0]
        players.loc[first, "PLAYER_ID"] = 208
    _, _, p, _ = solve(change=change)
    nobody, passive = p.loc[108], p.loc[107]
    assert nobody.GP == 14 and nobody.MIN == 0 and nobody.PTS_PG == 0
    assert nobody[["PTS_PER36", "PTS_PER100", "FG_PCT", "USG_PCT", "PER", "OWS", "WS", "WS_PER48",
                   "BPM", "VORP"]].isna().all()
    assert passive[["FG_PCT", "FG3_PCT", "FT_PCT", "TS_PCT", "TOV_PCT"]].isna().all()
    assert passive.USG_PCT == 0 and passive[["PER", "WS", "BPM", "VORP"]].notna().all()
    assert p.loc[208, ["PER", "WS", "BPM", "VORP"]].notna().all() and p.loc[208, "TEAM_COUNT"] == 2
    assert not np.isinf(p.select_dtypes("number").astype(float)).any().any()


def test_single_game_and_unknown_position():
    games, players, _ = make_league([(1, 2)])
    p = calc_player(players, calc_team(games), pd.Series(dtype=object))
    assert p[["PER", "WS", "BPM", "VORP"]].notna().all().all() and p.POSITION.isna().all()
