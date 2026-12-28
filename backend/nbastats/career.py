"""A player's career in the regular season, added up over the seasons.

Earlier seasons come from player_history, one row per player and season, filled by history.py.
The season that is shown comes from calc_player, so that a career is always as recent as the season.
"""
from .calc.threes import real_percentage

HISTORY = "player_history"  # the table, and the row in dataset_status
ALL_PLAYERS = "all_players"  # everyone who ever played, also from history.py
SEASON_TYPE = "Regular Season"
BOX = ["PTS", "FGM", "FGA", "FG3M", "FG3A", "FTM", "FTA", "OREB", "DREB", "REB", "AST", "STL", "BLK", "TOV", "PF"]


def season_name(start: int) -> str:
    return f"{start}-{(start + 1) % 100:02d}"


def seasons_between(first: int, season: str) -> list[str]:
    """The seasons from the one starting in the year `first` until the one before `season`."""
    return [season_name(y) for y in range(first, int(season[:4]))]


def stored_seasons(con) -> set[str]:
    """The seasons that player_history has. A failed attempt to replace one leaves the old rows, so it still counts."""
    return {r["season"] for r in con.execute(
        "SELECT season FROM dataset_status WHERE dataset = ? AND season_type = ? AND row_count > 0",
        (HISTORY, SEASON_TYPE))}


def first_year(con, season: str, player: int | None = None) -> int | None:
    """The year the player's first season started, or without a player the earliest of all in this season."""
    only, args = (" AND PERSON_ID = ?", (player,)) if player else ("", ())
    if "FROM_YEAR" not in {r["name"] for r in con.execute("PRAGMA table_info(players)")}:
        return None
    found = con.execute(f"SELECT MIN(CAST(FROM_YEAR AS INTEGER)) FROM players WHERE SEASON = ? AND FROM_YEAR > 0{only}",
                        (season, *args)).fetchone()[0]
    if not found and player:  # not in the league in this season
        found = (known_player(con, player) or {}).get("FROM_YEAR")
    return int(found) if found else None


def known_player(con, player: int) -> dict | None:
    if not con.execute("SELECT 1 FROM sqlite_master WHERE name = ?", (ALL_PLAYERS,)).fetchone():
        return None
    found = con.execute(f"SELECT * FROM {ALL_PLAYERS} WHERE PERSON_ID = ?", (player,)).fetchone()
    return found and dict(found)


def missing_seasons(con, season: str, player: int | None = None) -> list[str] | None:
    """The seasons before `season` that a player's career, or everyone's, needs and that are not stored.
    None if it is not known when careers began. For a player where that is unknown, all seasons are needed."""
    first = first_year(con, season, player) or first_year(con, season)
    return sorted(set(seasons_between(first, season)) - stored_seasons(con)) if first else None


def total(rows: list[dict]) -> dict | None:
    """Totals, averages per game, percentages and BPM over all rows. BPM is weighted by possessions,
    like it is for the teams of a traded player."""
    rows = [r for r in rows if r["GP"]]
    if not rows:
        return None

    def share(a, b):
        return a / b if b > 0 else None

    t = {c: sum(r[c] for r in rows) for c in ("GP", "MIN", *BOX)}
    t["STOCKS"] = t["STL"] + t["BLK"]
    rated = [r for r in rows if r["BPM"] is not None and r["POSS"]]  # not for someone without a full minute
    return t | {f"{c}_PG": t[c] / t["GP"] for c in ("MIN", *BOX, "STOCKS")} | {
        "FG_PCT": share(t["FGM"], t["FGA"]), "FG3_PCT": share(t["FG3M"], t["FG3A"]),
        "FT_PCT": share(t["FTM"], t["FTA"]), "TS_PCT": share(t["PTS"], 2 * (t["FGA"] + 0.44 * t["FTA"])),
        "BPM": share(sum(r["BPM"] * r["POSS"] for r in rated), sum(r["POSS"] for r in rated))}


def of_player(con, season: str, player: int, this_season: dict | None) -> dict | None:
    """The career until and including `season`, where this_season is the player's row in calc_player.

    None when there are no games, or when a season is missing: half a career would look like a whole one.
    """
    if missing_seasons(con, season, player) != []:
        return None
    earlier = [dict(r) for r in con.execute(
        f"SELECT * FROM {HISTORY} WHERE SEASON < ? AND SEASON_TYPE = ? AND PLAYER_ID = ?",
        (season, SEASON_TYPE, player))] if stored_seasons(con) else []
    rows = earlier + ([this_season] if this_season else [])
    stats = total(rows)
    return stats and {"seasons": sum(bool(r["GP"]) for r in rows), "games": stats["GP"], "stats": stats}


def league_threes(con, season: str, players: list[dict]) -> float | None:
    """The league's 3P% in this season, with these players, and the season before it, if that is stored."""
    before = con.execute(f"SELECT SUM(FG3M), SUM(FG3A) FROM {HISTORY} WHERE SEASON = ? AND SEASON_TYPE = ?",
                         (season_name(int(season[:4]) - 1), SEASON_TYPE)).fetchone() if stored_seasons(con) else (0, 0)
    made, attempted = (sum(p[c] for p in players) + (b or 0) for c, b in zip(("FG3M", "FG3A"), before, strict=True))
    return made / attempted if attempted else None


def real_threes(con, season: str, players: list[dict]) -> dict[int, float | None]:
    """Real 3P% of everyone in calc_player for a regular season, from what was known then. See calc/threes.py.

    Earlier seasons that are not stored are left out. history.py starts with the longest career of today, in 2003-04, so
    the shots that others took before that are missing, and they lean more on the league average.
    """
    earlier = {r["PLAYER_ID"]: (r["made"], r["attempted"]) for r in con.execute(
        f"""SELECT PLAYER_ID, SUM(FG3M) made, SUM(FG3A) attempted FROM {HISTORY}
            WHERE SEASON < ? AND SEASON_TYPE = ? GROUP BY PLAYER_ID""",
        (season, SEASON_TYPE))} if stored_seasons(con) else {}
    league = league_threes(con, season, players)
    return {p["PLAYER_ID"]: real_percentage(p["FG3M"], p["FG3A"], *earlier.get(p["PLAYER_ID"], (0, 0)), league)
            for p in players}
