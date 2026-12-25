"""Win Shares, https://www.basketball-reference.com/about/ws.html, built on Dean Oliver's
points produced and defensive rating, https://www.basketball-reference.com/about/ratings.html
"""
from .common import ratio


def share(a, b):
    """a / b for parts that are multiplied by something that is 0 whenever b is.

    The assist part of the published formula can have a negative b after a few minutes of play.
    """
    return (a / b.where(b != 0)).fillna(0)


def scoring_possessions(t, prefix=""):
    ftm, fta = t[prefix + "FTM"], t[prefix + "FTA"]
    return t[prefix + "FGM"] + (1 - (1 - share(ftm, fta)) ** 2) * fta * 0.4


def points_produced(p, t):
    """Returns (points produced, individual possessions)."""
    minutes = p.MIN / (t.MIN / 5)
    q_ast = (minutes * 1.14 * share(t.AST - p.AST, t.FGM)
             + share(t.AST / t.MIN * p.MIN * 5 - p.AST, t.FGM / t.MIN * p.MIN * 5 - p.FGM) * (1 - minutes))
    team_scoring = scoring_possessions(t)
    team_play = ratio(team_scoring, t.FGA + 0.4 * t.FTA + t.TOV)
    team_oreb = share(t.OREB, t.OREB + t.OPP_DREB)
    oreb_weight = share((1 - team_oreb) * team_play,
                        (1 - team_oreb) * team_play + team_oreb * (1 - team_play))

    own_fg = 1 - 0.5 * share(p.PTS - p.FTM, 2 * p.FGA) * q_ast
    ast_part = 0.5 * share((t.PTS - t.FTM) - (p.PTS - p.FTM), 2 * (t.FGA - p.FGA)) * p.AST
    miss_both = (1 - share(p.FTM, p.FTA)) ** 2 * 0.4 * p.FTA
    ft_part = 0.4 * p.FTA - miss_both
    oreb_part = p.OREB * oreb_weight * team_play
    not_oreb = 1 - share(t.OREB, team_scoring) * oreb_weight * team_play

    scoring = (p.FGM * own_fg + ast_part + ft_part) * not_oreb + oreb_part
    poss = scoring + (p.FGA - p.FGM) * (1 - 1.07 * team_oreb) + miss_both + p.TOV

    mates_fgm = t.FGM - p.FGM
    from_fg = 2 * (p.FGM + 0.5 * p.FG3M) * own_fg
    from_ast = 2 * share(mates_fgm + 0.5 * (t.FG3M - p.FG3M), mates_fgm) * ast_part
    from_oreb = oreb_part * share(t.PTS, team_scoring)
    return (from_fg + from_ast + p.FTM) * not_oreb + from_oreb, poss


def defensive_rating(p, t):
    """Points allowed per 100 possessions."""
    dor = share(t.OPP_OREB, t.OPP_OREB + t.DREB)
    dfg = share(t.OPP_FGM, t.OPP_FGA)
    fm_weight = share(dfg * (1 - dor), dfg * (1 - dor) + (1 - dfg) * dor)
    miss_value = fm_weight * (1 - 1.07 * dor)
    own_stops = p.STL + p.BLK * miss_value + p.DREB * (1 - fm_weight)
    team_stops = (((t.OPP_FGA - t.OPP_FGM - t.BLK) * miss_value + t.OPP_TOV - t.STL) / t.MIN * p.MIN
                  + share(p.PF, t.PF) * 0.4 * t.OPP_FTA * (1 - share(t.OPP_FTM, t.OPP_FTA)) ** 2)
    stop_pct = ratio((own_stops + team_stops) * t.MIN, t.POSS * p.MIN)
    points_per_score = ratio(t.OPP_PTS, scoring_possessions(t, "OPP_"))
    return t.DRTG + 0.2 * (100 * points_per_score * (1 - stop_pct) - t.DRTG)


def points_per_win(league_ppg, team_pace, league_pace):
    return 0.32 * league_ppg * team_pace / league_pace


def offensive_win_shares(produced, poss, league_ppp, per_win):
    return ratio(produced - 0.92 * league_ppp * poss, per_win)


def defensive_win_shares(minutes, team_minutes, team_poss, drtg, league_ppp, per_win):
    return ratio(minutes / team_minutes * team_poss * (1.08 * league_ppp - drtg / 100), per_win)


def win_shares(p, t, league):
    """Returns (offensive, defensive) Win Shares. Missing for players without minutes."""
    per_win = points_per_win(league.PTS / league.GP, t.PACE, league.PACE)
    league_ppp = league.PTS / league.POSS
    produced, poss = points_produced(p, t)
    ows = offensive_win_shares(produced, poss, league_ppp, per_win).where(p.MIN > 0)
    return ows, defensive_win_shares(p.MIN, t.MIN, t.POSS, defensive_rating(p, t), league_ppp, per_win)
