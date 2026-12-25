import numpy as np
import pandas as pd
import pytest
from calc_league import make_league, round_robin

from nbastats.calc.common import BOX
from nbastats.calc.team import adjust_for_schedule, adjusted_ratings, calc_team, pythagorean_wins


def game(team, wl, game_id="g1", **box):
    return {"GAME_ID": game_id, "GAME_DATE": "2026-11-01", "TEAM_ID": team, "TEAM_ABBREVIATION": f"T{team}",
            "TEAM_NAME": f"Team {team}", "WL": wl, "MIN": 240, **{c: 0 for c in BOX}, **box}


def test_one_game_by_hand():
    t = calc_team(pd.DataFrame([
        game(1, "W", PTS=110, FGM=40, FGA=80, FG3M=10, FG3A=30, FTM=20, FTA=25, OREB=10, DREB=30, REB=40, TOV=10),
        game(2, "L", PTS=100, FGM=40, FGA=90, FG3M=10, FG3A=25, FTM=10, FTA=20, OREB=15, DREB=30, REB=45, TOV=12),
    ])).loc[1]
    # own: 80 + 0.4*25 - 1.07*(10/40)*40 + 10 = 89.3; opponent: 90 + 0.4*20 - 1.07*(15/45)*50 + 12 = 92.1667
    assert pytest.approx(90.7333, abs=1e-4) == t.POSS
    assert pytest.approx(90.7333, abs=1e-4) == t.PACE
    assert pytest.approx(121.234, abs=1e-3) == t.ORTG
    assert pytest.approx(110.213, abs=1e-3) == t.DRTG
    assert pytest.approx(t.ORTG - t.DRTG) == t.NETRTG
    assert pytest.approx(45 / 80) == t.EFG_PCT and pytest.approx(0.5) == t.OPP_EFG_PCT
    assert pytest.approx(110 / (2 * 91)) == t.TS_PCT
    assert pytest.approx(100 * 10 / 101) == t.TOV_PCT and pytest.approx(100 * 12 / 110.8) == t.OPP_TOV_PCT
    assert pytest.approx(25) == t.OREB_PCT and pytest.approx(100 / 3) == t.OPP_OREB_PCT
    assert pytest.approx(100 * 2 / 3) == t.DREB_PCT
    assert t.FTM_RATE == 0.25 and pytest.approx(1 / 9) == t.OPP_FTM_RATE
    assert t.FG3A_RATE == 0.375 and pytest.approx(25 / 80) == t.FTA_RATE
    assert (t.GP, t.W, t.L, t.MOV, t.PTS_PG, t.OPP_PTS_PG) == (1, 1, 0, 10, 110, 100)


def test_pythagorean_wins():
    assert pythagorean_wins(82, 100.0, 100.0) == 41
    # 1 / (1 + (100/110)^14) = 1 / (1 + 0.263331)
    assert pythagorean_wins(82, 110.0, 100.0) == pytest.approx(82 * 0.79156, abs=0.01)


def srs(games):
    return calc_team(pd.DataFrame(games)).SRS


def test_srs_by_hand():
    # 1 beats 2 by 10, 2 beats 3 by 4. a = 10 + b, c = -4 + b and a + b + c = 0.
    t = calc_team(pd.DataFrame([game(1, "W", "g1", PTS=100), game(2, "L", "g1", PTS=90),
                                game(2, "W", "g2", PTS=94), game(3, "L", "g2", PTS=90)]))
    assert list(t.SRS) == pytest.approx([8, -2, -6])
    assert list(t.SOS) == pytest.approx([-2, 1, -2])
    assert list(t.MOV) == [10, -3, -4]


def test_srs_works_for_a_bracket():
    # Two series that are not connected: each pair averages 0.
    r = srs([game(1, "W", "g1", PTS=100), game(2, "L", "g1", PTS=90),
             game(3, "W", "g2", PTS=94), game(4, "L", "g2", PTS=90)])
    assert list(r) == pytest.approx([5, -5, 2, -2])


def test_adjusted_ratings_by_hand():
    # Same chain as above, in points per 100 possessions and with equal offense and defense effects.
    sched = np.array([[0, 1, 0], [.5, 0, .5], [0, 1, 0]])
    ortg, drtg = np.array([110., 103, 100]), np.array([100., 105, 106])
    off, defense = adjusted_ratings(ortg, drtg, sched, 104)
    assert off - defense == pytest.approx(adjust_for_schedule(ortg - drtg, sched))
    # Offense above average = ORTG above average minus the opponents' defense above average.
    assert off - 104 == pytest.approx(ortg - 104 - sched @ (defense - 104))


def test_league_invariants():
    games, _, _ = make_league(round_robin())
    t = calc_team(games)
    for c in ("SRS", "ADJ_NETRTG", "MOV"):
        assert t[c].mean() == pytest.approx(0, abs=1e-9)
    assert (t.W.sum(), t.L.sum()) == (30, 30)
    assert list(t.EXPECTED_W + t.EXPECTED_L) == pytest.approx(list(t.GP))
    assert t.POSS.sum() == pytest.approx((t.PACE * t.MIN / 240).sum())
    assert list(100 - t.OREB_PCT) == pytest.approx(
        list(100 * t.OPP_DREB / (t.OREB + t.OPP_DREB)))


def test_team_without_attempts_has_missing_percentages():
    t = calc_team(pd.DataFrame([game(1, "W", PTS=1), game(2, "L")]))
    assert t[["FG_PCT", "FG3_PCT", "TS_PCT", "TOV_PCT", "ORTG"]].isna().all().all()
    assert not np.isinf(t.select_dtypes("number")).any().any()
