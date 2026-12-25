"""Player Efficiency Rating. https://www.basketball-reference.com/about/per.html"""
from .common import ratio


def adjusted_per_minutes(p, t, league):
    """Pace adjusted PER times minutes, before it is scaled to a league average of 15.

    p: player box scores, t: their teams' totals (same index), league: sums over all teams.
    """
    ast_share = ratio(t.AST, t.FGM)
    factor = 2 / 3 - (0.5 * ratio(league.AST, league.FGM)) / (2 * ratio(league.FGM, league.FTM))
    vop = ratio(league.PTS, league.FGA - league.OREB + league.TOV + 0.44 * league.FTA)
    dreb = ratio(league.DREB, league.REB)
    total = (
        p.FG3M + 2 / 3 * p.AST + (2 - factor * ast_share) * p.FGM
        + p.FTM * 0.5 * (1 + (1 - ast_share) + 2 / 3 * ast_share)
        - vop * p.TOV
        - vop * dreb * (p.FGA - p.FGM)
        - vop * 0.44 * (0.44 + 0.56 * dreb) * (p.FTA - p.FTM)
        + vop * (1 - dreb) * p.DREB + vop * dreb * p.OREB
        + vop * p.STL + vop * dreb * p.BLK
        - p.PF * (ratio(league.FTM, league.PF) - 0.44 * ratio(league.FTA, league.PF) * vop))
    return total * ratio(league.PACE, t.PACE)
