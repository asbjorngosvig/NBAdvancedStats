"""Real 3P%: how good a three-point shooter somebody probably is.

A few hundred threes say little, because chance alone moves a percentage by several points. So the shots of earlier
seasons count too, half as much, and everyone is given 300 shots at the league average on top:

    (makes + earlier makes / 2 + 300 x league average) / (attempts + earlier attempts / 2 + 300)

The league average is that of this season and the one before together, so that it means something on the first day too.

This is our own method. It was checked on 3,539 pairs of seasons in a row from 2003-04 to 2025-26, where the player took
at least 100 threes in both, using only what was known after the first. This is how many percentage points each one
missed the next season's 3P% by, on average:

    3P% of the season         3.65
    the league average        3.29
    3P% of the whole career   3.11
    Real 3P%                  2.87

It was better than the first two in each of the 22 seasons. The 300 and the half were chosen on these same seasons,
which flatters it a little. But settings chosen on one half of the seasons were about as good on the other half. It is
still only a guess, and nothing can come close to 0, because the next season's 3P% is partly chance too.
"""
LEAGUE_SHOTS = 300  # how many shots at the league average everyone is given
EARLIER = 0.5  # how much a shot from an earlier season counts
MIN_SHOTS = 100  # with fewer than this the answer would be little more than the league average


def real_percentage(made: float, attempted: float, earlier_made: float, earlier_attempted: float,
                    league: float | None) -> float | None:
    """None without a three this season, and when too few shots count."""
    shots = attempted + EARLIER * earlier_attempted
    if not attempted or shots < MIN_SHOTS or league is None:
        return None
    return (made + EARLIER * earlier_made + LEAGUE_SHOTS * league) / (shots + LEAGUE_SHOTS)
