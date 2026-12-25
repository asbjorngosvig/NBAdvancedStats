from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from calc_league import make_league, round_robin

from nbastats.calc import bpm
from nbastats.calc.team import calc_team


def test_published_example():
    # LeBron James 2017, worked out on basketball-reference.com/about/bpm2.html
    per100 = pd.DataFrame([dict(PTS=30.4, FG3M=2.2, AST=11.5, TOV=5.4, OREB=1.7, DREB=9.7, STL=1.6, BLK=0.8,
                                PF=2.4, FGA=24.0, FTA=9.5)])
    raw = bpm.raw_rating(per100, pd.Series([2.3]), pd.Series([1.0]),
                         bpm.BPM_BY_POSITION, bpm.BPM_BY_ROLE, bpm.BPM_CONSTANTS)
    # The page shows inputs with one decimal, so the total cannot match exactly.
    assert raw[0] == pytest.approx(15.6, abs=0.15)
    assert bpm.vorp(7.6, 0.70, 82) == pytest.approx(6.7, abs=0.05)
    team = pd.Series(dict(ADJ_NETRTG=3.0, PACE=96.2, ADJ_ORTG=114.8))
    total, offense = bpm.team_targets(team, 110.0)
    assert total == pytest.approx(3.24, abs=0.015) and offense == pytest.approx(4.8 + 0.126, abs=0.001)


def test_published_team(monkeypatch):
    """All 21 players of the 2017 Cavaliers, from the example spreadsheet linked on the same page."""
    players = pd.read_csv(Path(__file__).with_name("bpm_example.csv"), sep=";")
    expected = players[["POSITION", "ROLE", "BPM", "OBPM"]]
    players["FG3A"], players["POSITION"] = 0, players.LISTED
    monkeypatch.setattr(bpm, "LISTED_POSITIONS", dict(PG=1, SG=2, SF=3, PF=4, C=5))
    team = pd.Series(dict(PTS=9048, FGA=6963, FTA=1913, REB=3587, STL=539, PF=1486, AST=1858, BLK=327, MIN=19881,
                          GP=82, PACE=96.2, ADJ_NETRTG=2.95, ADJ_ORTG=4.8))  # offense relative to the league
    out = bpm.team_bpm(players, team, league_ortg=0)
    regulars = players.MIN >= 100
    for ours, theirs in (("BPM_POSITION", "POSITION"), ("BPM_ROLE", "ROLE"), ("BPM", "BPM"), ("OBPM", "OBPM")):
        off = (out[ours] - expected[theirs]).abs()
        assert off[regulars].max() < 0.1, ours
        assert off.max() < 0.15, ours  # single-minute players are extremely sensitive to rounding


def test_coefficients_between_positions():
    assert bpm.between((0.580, 1.034), 1) == 0.580
    assert bpm.between((0.580, 1.034), 3) == pytest.approx(0.807)
    assert bpm.between((0.580, 1.034), 5) == pytest.approx(1.034)


def test_constants_by_position_and_role():
    nothing = pd.DataFrame(0.0, index=range(4), columns=[*bpm.BPM_BY_POSITION, *bpm.BPM_BY_ROLE])
    raw = bpm.raw_rating(nothing, pd.Series([1.0, 2.0, 5.0, 3.0]), pd.Series([3.0, 3.0, 3.0, 1.0]),
                         bpm.BPM_BY_POSITION, bpm.BPM_BY_ROLE, bpm.BPM_CONSTANTS)
    assert list(raw) == pytest.approx([-0.818, -0.409, 0, -2.774])


def test_balance_limits_and_averages_three():
    minutes = pd.Series([30.0, 20.0, 10.0])
    out = bpm.balance(pd.Series([7.0, 2.0, 1.5]), minutes)
    assert out.between(1, 5).all() and np.average(out, weights=minutes) == pytest.approx(3)
    # The first stays at the limit and uses 150 of the 180 needed, so the others are cut to 1.
    assert list(out) == pytest.approx([5, 1, 1])


def test_few_minutes_lean_on_the_listed_position():
    assert bpm.with_prior(1.0, 50, 5.0) == 3.0
    assert bpm.with_prior(1.0, 0, 5.0) == 5.0
    assert list(bpm.listed_position(pd.Series(["G", "G-F", "F", "C-F", "C", None]))) == [1.5, 2.5, 3.5, 4.25, 5, 3]


def test_team_adds_up_to_its_adjusted_rating():
    games, players, positions = make_league(round_robin())
    team = calc_team(games)
    p = players[players.TEAM_ID == 1].groupby("PLAYER_ID")[["MIN", *bpm.BOX]].sum().reset_index()
    p["POSITION"] = p.PLAYER_ID.map(positions)
    league = 110.0
    out = bpm.team_bpm(p, team.loc[1], league)
    share = p.MIN / (team.MIN[1] / 5)
    total, offense = bpm.team_targets(team.loc[1], league)
    assert (out.BPM * share).sum() == pytest.approx(total)
    assert (out.OBPM * share).sum() == pytest.approx(offense)
    # With 5 full shares: VORP = (rating + 5 * 2) * games / 82
    assert out.VORP.sum() == pytest.approx((total + 10) * team.GP[1] / 82)
    for c in ("BPM_POSITION", "BPM_ROLE"):
        assert np.average(out[c], weights=p.MIN) == pytest.approx(3)
