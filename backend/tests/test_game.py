import pytest

from nbastats import game

NOTHING = dict.fromkeys(game.BOX, 0)


def box(**stats):
    return {**NOTHING, **stats}


# 40 of 90 shots with 10 threes and 20 of 25 free throws are 110 points.
OWN = box(MIN=240, PTS=110, FGM=40, FGA=90, FG3M=10, FG3A=30, FTM=20, FTA=25, OREB=10, DREB=30, REB=40, AST=25, STL=8,
          BLK=4, TOV=14, PF=20)
OTHER = box(MIN=240, PTS=100, FGM=38, FGA=80, FG3M=9, FG3A=27, FTM=15, FTA=20, OREB=5, DREB=35, REB=40, AST=20,
            STL=6, BLK=3, TOV=16, PF=22)


def test_team_stats():
    t = game.team_stats(OWN, OTHER)
    # own: 90 + 0.4*25 - 1.07*(10/45)*50 + 14 = 102.1111, other: 80 + 0.4*20 - 1.07*(5/35)*42 + 16 = 97.58
    assert t["POSS"] == pytest.approx(99.84556, abs=1e-4)
    assert (t["ORTG"], t["DRTG"]) == (pytest.approx(110.1702, abs=1e-3), pytest.approx(100.1547, abs=1e-3))
    assert t["NETRTG"] == pytest.approx(10.0155, abs=1e-3) and t["PACE"] == pytest.approx(99.84556, abs=1e-4)
    assert t["FG_PCT"] == pytest.approx(40 / 90) and t["EFG_PCT"] == pytest.approx(0.5)
    assert t["TS_PCT"] == pytest.approx(110 / 202) and t["TOV_PCT"] == pytest.approx(1400 / 115)
    assert t["OREB_PCT"] == pytest.approx(1000 / 45) and t["DREB_PCT"] == pytest.approx(3000 / 35)
    assert t["FTM_RATE"] == pytest.approx(20 / 90) and t["STOCKS"] == 12


def test_pace_counts_overtime():
    longer = game.team_stats({**OWN, "MIN": 265}, OTHER)
    assert longer["PACE"] == pytest.approx(48 * 99.84556 / 53, abs=1e-3)


def test_player_stats():
    # 10 + 0.44*5 + 2 = 14.2 plays in half of the game, and the team had 90 + 11 + 14 = 115.
    p = game.player_stats(box(MIN=24, PLUS_MINUS=-3, PTS=14, FGM=5, FGA=10, FTM=4, FTA=5, TOV=2, STL=1, BLK=2), OWN)
    assert p["USG_PCT"] == pytest.approx(100 * 14.2 / 57.5)
    assert (p["MIN"], p["PLUS_MINUS"], p["STOCKS"], p["FG3_PCT"]) == (24, -3, 3, None)
    assert p["TS_PCT"] == pytest.approx(14 / 24.4)


def test_usage_is_never_more_than_everything():
    assert game.player_stats(box(MIN=1, PLUS_MINUS=0, FGA=4), OWN)["USG_PCT"] == 100  # 4 plays, the team had 2.4 in a minute


def test_nobody_gets_a_number_that_does_not_exist():
    p = game.player_stats(box(MIN=0, PLUS_MINUS=0), OWN)
    assert [p[c] for c in ("USG_PCT", "FG_PCT", "TS_PCT", "EFG_PCT")] == [None] * 4
    empty = game.team_stats(box(MIN=0), box(MIN=0))
    assert [empty[c] for c in ("ORTG", "NETRTG", "TOV_PCT", "OREB_PCT")] == [None] * 4 and not empty["PACE"]
