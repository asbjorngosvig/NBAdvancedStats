import numpy as np
import pandas as pd

# Box score columns that are added up from game logs.
BOX = ["PTS", "FGM", "FGA", "FG3M", "FG3A", "FTM", "FTA", "OREB", "DREB", "REB",
       "AST", "STL", "BLK", "TOV", "PF"]


def ratio(a, b):
    """a / b, missing when b is not positive. No stat here has a meaningful negative denominator."""
    if np.isscalar(b):
        return a / b if b > 0 else a * np.nan
    return a / b.where(b > 0)


def shot_attempts(box, prefix=""):
    """True shooting attempts. https://www.basketball-reference.com/about/glossary.html"""
    return box[prefix + "FGA"] + 0.44 * box[prefix + "FTA"]


def shooting(box, prefix="") -> dict:
    """Shooting percentages and rates, as fractions."""
    fga, fg3a, fta = (box[prefix + c] for c in ("FGA", "FG3A", "FTA"))
    return {
        prefix + "FG_PCT": ratio(box[prefix + "FGM"], fga),
        prefix + "FG3_PCT": ratio(box[prefix + "FG3M"], fg3a),
        prefix + "FT_PCT": ratio(box[prefix + "FTM"], fta),
        prefix + "EFG_PCT": ratio(box[prefix + "FGM"] + 0.5 * box[prefix + "FG3M"], fga),
        prefix + "TS_PCT": ratio(box[prefix + "PTS"], 2 * shot_attempts(box, prefix)),
        prefix + "FG3A_RATE": ratio(fg3a, fga),
        prefix + "FTA_RATE": ratio(fta, fga),
    }


def add_columns(frame: pd.DataFrame, columns: dict) -> pd.DataFrame:
    return pd.concat([frame, pd.DataFrame(columns, index=frame.index)], axis=1)
