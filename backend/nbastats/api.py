"""Web API on top of the database:  python -m uvicorn nbastats.api:app

It only reads the stats. The one thing it saves is how many picked each player, see answers.py.

Interactive documentation is at /api/docs, but not online. Stats keep their database column names.
"""
import os
import re
import sqlite3
import threading
import unicodedata
from bisect import bisect_left, bisect_right
from collections import OrderedDict, defaultdict
from contextlib import closing
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from difflib import SequenceMatcher
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import Depends, FastAPI, HTTPException, Path, Query, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from . import (
    answers,
    awards,
    calculate,
    career,
    chances,
    db,
    game,
    injuries,
    leaderboards,
    lineup,
    live,
    nicknames,
    pairs,
    periods,
    profile_html,
    rating,
    starters,
    trophies,
    watch,
)
from .calc import recent
from .calc.common import BOX
from .datasets import SCHEDULE, WHOLE_SEASON, build_catalog

SeasonType = Literal["Regular Season", "PlayIn", "Playoffs"]
KindName = Literal["teams", "players"]
MAX_ID = 2**53

# Not stats: identity, or text that describes the row.
NOT_STATS = {"SEASON", "SEASON_TYPE", "GROUP_SET", "NICKNAME", "TEAM_COUNT", "FORM"}
# A smaller number is better. Everything else ranks from high to low.
LOWER_IS_BETTER = {
    "L", "TOV", "PF", "BLKA", "DRTG", "ADJ_DRTG", "DEF_RATING", "E_DEF_RATING", "EXPECTED_L", "TOV_PCT",
    "TM_TOV_PCT", "E_TOV_PCT", "E_TM_TOV_PCT", "DEF_RIM_FG_PCT", "DEF_RIM_FGM", "SP_WORK_DEF_RATING",
    "PCT_TOV", "PCT_PF", "PCT_BLKA",
    *(f"{play}_{stat}"
      for play in ("DRIVE", "ELBOW_TOUCH", "POST_TOUCH", "PAINT_TOUCH") for stat in ("TOV", "TOV_PCT"))}
BETTER_FOR_US = {"OPP_TOV", "OPP_PF", "OPP_TOV_PCT", "OPP_BLKA"}
PER = re.compile(r"_(PG|PER36|PER100)$")

REAL_THREES = "REAL_3P_PCT"  # see calc/threes.py
# Players need this many minutes per team game to be ranked, and for shooting percentages also the
# NBA's minimum number of made shots, which is defined for 82 games.
QUALIFYING_MINUTES = 10
QUALIFYING_MADE = {"FG_PCT": ("FGM", 300), "EFG_PCT": ("FGM", 300), "TS_PCT": ("FGM", 300),
                   "FG3_PCT": ("FG3M", 82), "FT_PCT": ("FTM", 125),
                   # Attempts, so that nobody drops out by missing: 82 threes at the league average take about 230.
                   REAL_THREES: ("FG3A", 230)}
# The NBA has no minimum for shots of one kind, such as DRIVE_FG_PCT. Here it is one attempt per team game.
SHOTS_OF_A_KIND = re.compile(r"(.+_)E?(FG|FG3|FT)_PCT")


@dataclass(frozen=True)
class Kind:
    id: str
    name: str
    groups: dict[str, str]  # group -> table with one row per team or player


def _kind(prefix: str) -> Kind:
    """The groups follow from the download catalog, so new datasets appear by themselves."""
    tables = [d.table for d in build_catalog([]) if not d.const and d.table.startswith(prefix + "_")]
    groups = {t.removeprefix(prefix + "_"): t for t in tables if not t.endswith("_games")}
    return Kind(f"{prefix.upper()}_ID", f"{prefix.upper()}_NAME", {"calculated": f"calc_{prefix}", **groups})


KINDS = {"teams": _kind("team"), "players": _kind("player")}

# The documentation gets files from other sites, so it is turned off online: the privacy page says there are none.
DOCS = None if os.environ.get("API_DOCS") == "off" else "/api/docs"
app = FastAPI(title="TheStatsMerchant", docs_url=DOCS, redoc_url=None, openapi_url="/api/openapi.json")
app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=5)


@app.middleware("http")
async def cache_header(request: Request, call_next):
    response = await call_next(request)
    if response.status_code == 200:
        response.headers.setdefault("Cache-Control", "public, max-age=300")
    return response


@app.exception_handler(sqlite3.DatabaseError)
def database_unavailable(request: Request, error: Exception):
    print(f"{request.url.path}: {error}", flush=True)
    return JSONResponse({"detail": "The database is not available right now"}, 503)


# --- Reading ---

class Cache:
    """Keeps recently used tables in memory until anything is saved in the database."""
    SIZE = 200
    SEASONS = 5  # a season takes about 6 MB, and the server is small

    def __init__(self):
        self.lock, self.entries = threading.RLock(), OrderedDict()
        self.version = None

    def get(self, version: tuple | None, key: tuple, load):
        """The lock is held while loading, so simultaneous requests do the work only once."""
        if version is None:
            return load()
        with self.lock:
            if version != self.version:
                self.entries.clear()
                self.version = version
            if key not in self.entries:
                self.entries[key] = load()
                if len(self.entries) > self.SIZE:
                    self.entries.popitem(last=False)
                self.forget_seasons(key)
            self.entries.move_to_end(key)
            return self.entries[key]

    def forget_seasons(self, newest: tuple):
        """Keeps only the seasons that were used last. The season is the third part of a key, if it has one."""
        used = dict.fromkeys(k[2] for k in [newest, *reversed(self.entries)] if len(k) > 2)
        for season in list(used)[self.SEASONS:]:
            for key in [k for k in self.entries if len(k) > 2 and k[2] == season]:
                del self.entries[key]


cache = Cache()


class Database:
    """One request's view of the database. Everything it reads is from the same version."""

    def __init__(self):
        self.con = db.connect_readonly()
        try:
            self.con.execute("BEGIN")  # from the first read on, later saves are not visible
            version = db.data_version(self.con)
        except BaseException:
            self.con.close()
            raise
        self.version = version and (os.environ.get("NBA_DB"), version)

    def close(self):
        self.con.close()


class Season:
    """One part of one season, the scope of nearly every request.

    With last_10 it has the calculated stats of the last ten games. Everything else only exists for whole seasons, so
    then those tables are empty, except the list of players. `whole` is the season itself.
    """

    def __init__(self, database: Database, season: str, season_type: str, last_10: bool = False):
        self.database, self.con = database, database.con
        self.season, self.season_type, self.last_10 = season, season_type, last_10

    @property
    def whole(self) -> Season:
        return Season(self.database, self.season, self.season_type) if self.last_10 else self

    @property
    def has_games(self) -> bool:
        """Whether NBA.com's own stats were downloaded, and not only what the calculated stats needed."""
        return has_rows(self.con, "team_games", self.season, self.season_type)

    def cached(self, name: str, table: str, load):
        return cache.get(self.database.version, (name, table, self.season, self.season_type, self.last_10), load)

    def table(self, table: str) -> list[dict]:
        """A whole table. Shared between requests, so never change it."""
        load = {"calc_player": self.players_with_more, "calc_team": self.rated_teams}.get(table)
        return self.cached("rows", table, load or (lambda: self.rows(table)))

    def rated_teams(self) -> list[dict]:
        teams, games = self.rows("calc_team"), self.rows("team_games")
        if self.last_10 or not (games or any(t.get("FORM") is not None for t in teams)):
            return teams  # the ratings are about whole seasons, and need the last games
        ratings = rating.team_ratings(teams, games)
        return [{**t, "RATING": ratings[t["TEAM_ID"]]} for t in teams]

    def players_with_more(self) -> list[dict]:
        """The calculated stats of players, with what depends on more than the season: ratings and Real 3P%."""
        players = self.rated_players()
        if self.last_10 or self.season_type != career.SEASON_TYPE:
            return players  # Real 3P% is about the player, and not about a few games
        real = career.real_threes(self.con, self.season, players)
        return [{**p, REAL_THREES: real[p["PLAYER_ID"]]} for p in players]

    def rated_players(self) -> list[dict]:
        """Only those who play enough to be ranked get a rating, and only where on/off and defended shots exist."""
        players = self.rows("calc_player")
        if self.last_10 or not self.has_games:
            return players
        games = {t["TEAM_ID"]: t["GP"] for t in self.table("calc_team")}
        regulars = [p for p in players if plays_enough(p, games.get(p["TEAM_ID"], 0))]
        ratings = rating.player_ratings(
            regulars, self.rows("player_on_off"), self.rows("player_shot_defense"))
        nothing = dict.fromkeys(rating.PLAYER_RATINGS)
        return [{**p, **ratings.get(p["PLAYER_ID"], nothing)} for p in players]

    def columns(self, table: str) -> list[str]:
        return self.cached("columns", table, lambda: stat_columns(self.table(table)))

    def rows(self, table: str, where: str = "", args: tuple = ()) -> list[dict]:
        """Rows of this part of the season. `table` and `where` never contain user input."""
        if self.last_10 and table != "players":
            if table not in calculate.LAST_10:
                return []
            table = calculate.LAST_10[table]
        if not self.con.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", (table,)).fetchone():
            return []
        found = self.con.execute(f"SELECT * FROM {db.q(table)} WHERE SEASON = ? AND SEASON_TYPE = ? {where}",
                                 (self.season, self.season_type, *args))
        # dict(sqlite3.Row) searches by name for every column. Read wide rows in order instead.
        keys = [column[0] for column in found.description]
        rows = [{k: v for k, v in zip(keys, r, strict=True) if k not in ("SEASON", "SEASON_TYPE", "SEASON_ID")}
                for r in found]
        # NBA.com says 0% when no shot was taken. There is no percentage then. Averages are rounded, so
        # another percentage beside 0.0 attempts means that there were a few.
        for column in rows[0] if rows else ():
            if (kind := SHOTS_OF_A_KIND.fullmatch(column)) and (attempts := f"{kind[1]}{kind[2]}A") in rows[0]:
                for r in rows:
                    if r[attempts] == 0 and r[column] == 0:
                        r[column] = None
        return rows

    def answer(self, **content) -> JSONResponse:
        # Building the response here skips FastAPI's conversion, which is slow for big tables.
        return JSONResponse({"season": self.season, "season_type": self.season_type, "last_10": self.last_10,
                             **content})


def has_rows(con, table: str, season: str, season_type: str) -> bool:
    return bool(periods.has_table(con, table) and con.execute(
        f"SELECT 1 FROM {table} WHERE SEASON = ? AND SEASON_TYPE = ? LIMIT 1", (season, season_type)).fetchone())


def database():
    with closing(Database()) as opened:
        yield opened


OpenDatabase = Annotated[Database, Depends(database)]


def seasons(con) -> list[sqlite3.Row]:
    """The seasons with stats, also while all of them are being refreshed and `games` is unknown.
    Seasons that are only known as a part of careers do not count: those were stored before their stats were."""
    return con.execute("""SELECT season, season_type, MAX(games) games, MAX(updated_at) updated_at,
                                 SUM(error IS NOT NULL) failed FROM dataset_status
                          WHERE season_type != ? AND dataset != ? GROUP BY season, season_type
                          HAVING MAX(games) > 0 OR MAX(row_count) > 0
                          ORDER BY season DESC, season_type DESC""", (WHOLE_SEASON, career.HISTORY)).fetchall()


def current(database: OpenDatabase,
            season: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}$", description="Default: the latest")] = None,
            season_type: SeasonType = "Regular Season",
            last_10: Annotated[bool, Query(
                description="Only the last ten games of every team, and the last ten that every player played. "
                            "Only calculated stats")] = False) -> Season:
    known = [r["season"] for r in seasons(database.con) if r["season_type"] == season_type]
    if not known or (season and season not in known):
        raise HTTPException(404, f"No data for {season or 'any season'} {season_type}")
    season = season or known[0]
    if last_10 and not calculate.has_last_10(database.con, season, season_type):
        raise HTTPException(404, f"No stats for the last 10 games of {season} {season_type}")
    return Season(database, season, season_type, last_10)


CurrentSeason = Annotated[Season, Depends(current)]
Id = Annotated[int, Path(ge=1, le=MAX_ID)]


def award_eligible(season: Season) -> set[int]:
    season = season.whole
    if not season.has_games:
        raise HTTPException(422, f"award_eligible_only needs game logs, and there are none for {season.season}")

    def load():
        games = {t["TEAM_ID"]: t["GP"] for t in season.table("calc_team")}
        return awards.eligible(season.rows("player_games"), season.table("calc_player"), games)
    return season.cached("awards", "calc_player", load)


def group_table(kind: Kind, group: str) -> str:
    if group not in kind.groups:
        raise HTTPException(404, f"Unknown group. Choose from: {', '.join(kind.groups)}")
    return kind.groups[group]


def stat_columns(rows: list[dict]) -> list[str]:
    """The columns with numbers, leaving out identifiers. Early in a season nobody may have a Real 3P% yet."""
    if not rows:
        return []
    return [c for c in rows[0] if c not in NOT_STATS and not c.endswith("_ID")
            and (c == REAL_THREES or any(r[c] is not None for r in rows))
            and all(isinstance(r[c], int | float | None) for r in rows)]


# --- Ranking ---

def lower_is_better(column: str) -> bool:
    column = PER.sub("", column)
    if column.startswith("OPP_"):
        return column not in BETTER_FOR_US
    return column in LOWER_IS_BETTER


def plays_enough(player: dict, team_games: int) -> bool:
    return bool(player["MIN"]) and player["MIN"] >= QUALIFYING_MINUTES * team_games


def enough_shots(player, column, games):
    made, minimum = QUALIFYING_MADE.get(column, (None, 0))
    return not made or (player.get(made) or 0) * 82 >= minimum * games


class Qualified:
    """Who counts in rankings. All teams do; players need enough minutes and shots."""

    def __init__(self, season: Season, kind: Kind):
        self.everyone = kind is KINDS["teams"]
        if self.everyone:
            return
        games = {t["TEAM_ID"]: t["GP"] for t in season.table("calc_team")}
        self.players = {p["PLAYER_ID"]: (p, games.get(p["TEAM_ID"], 0)) for p in season.table("calc_player")}

    def __call__(self, id_: int, column: str | None = None, row: dict | None = None) -> bool:
        """`row` holds the column, for percentages that need a number of attempts from the same table."""
        if self.everyone:
            return True
        if id_ not in self.players:
            return False
        player, games = self.players[id_]
        if not plays_enough(player, games):
            return False
        if row and column and (kind := SHOTS_OF_A_KIND.fullmatch(column)):
            # Tables with GP hold averages per game, and shot zones hold totals.
            # Some tables have no attempts at all. Then nobody is ranked, as a few lucky shots would win.
            attempts = row.get(f"{kind[1]}{kind[2]}A") or 0
            return attempts * (row.get("GP") or 1) >= games - 0.5  # averages are rounded
        return enough_shots(player, column, games)


def qualifier(season: Season, kind: Kind) -> Qualified:
    return season.cached("qualified", kind.id, lambda: Qualified(season, kind))


def ranked_values(season: Season, kind: Kind, table: str) -> dict[str, list]:
    """For each stat the values that count in the ranking, from low to high."""
    def load():
        rows, qualified = season.table(table), qualifier(season, kind)
        return {c: sorted(r[c] for r in rows if r[c] is not None and qualified(r[kind.id], c, r))
                for c in season.columns(table)}
    return season.cached("field", table, load)


def place(column: str, value, values: list, qualified: bool) -> dict:
    entry = {"value": value, "rank": None, "of": len(values), "percentile": None}
    if value is not None and qualified:
        lower, higher = bisect_left(values, value), len(values) - bisect_right(values, value)
        better, worse = (lower, higher) if lower_is_better(column) else (higher, lower)
        entry["rank"] = better + 1
        if len(values) > 1:
            entry["percentile"] = round(100 * worse / (len(values) - 1), 1)
    return entry


def ranked(season: Season, kind: Kind, table: str, ids: list[int]) -> dict[int, dict]:
    """For each id every stat with its rank (1 is best, ties share a rank) and percentile."""
    qualified, field = qualifier(season, kind), ranked_values(season, kind, table)
    return {r[kind.id]: {c: place(c, r[c], values, qualified(r[kind.id], c, r)) for c, values in field.items()}
            for r in season.table(table) if r[kind.id] in ids}


def player_stats(season: Season, id_: int) -> dict:
    """The calculated stats of a player with ranks. Those who play too little to be ranked get `would_be`
    instead: their percentile next to the ranked players, whose own ranks and percentiles stay the same.

    A percentage needs as many made shots a game as for the ranking, but only in the games they played."""
    kind = KINDS["players"]
    stats = ranked(season, kind, "calc_player", [id_])[id_]
    if qualifier(season, kind)(id_):
        return stats
    values, games = ranked_values(season, kind, "calc_player"), stats["GP"]["value"] or 0
    for column, entry in stats.items():
        made, minimum = QUALIFYING_MADE.get(column, (None, 0))
        enough = games and (not made or (stats[made]["value"] or 0) * 82 >= minimum * games)
        if enough and entry["value"] is not None and (others := values[column]):
            lower, higher = bisect_left(others, entry["value"]), len(others) - bisect_right(others, entry["value"])
            worse = higher if lower_is_better(column) else lower
            entry["would_be"] = round(100 * worse / len(others), 1)
    return stats


# The standings columns worth showing, by the name they get in answers.
STANDING = {"conference": "CONFERENCE", "division": "DIVISION", "conference_rank": "PLAYOFFRANK", "record": "RECORD",
            "home": "HOME", "road": "ROAD", "last_10": "L10", "streak": "STRCURRENTSTREAK",
            "games_back": "CONFERENCEGAMESBACK"}


# --- General ---

@app.get("/api/status")
def status(database: OpenDatabase):
    """Which seasons there are, how many games they contain and when they were last updated.

    `complete` seasons have every group of stats. The others only have the calculated ones, no game logs, and no
    ratings of players. `last_10` tells if there are stats for the last ten games."""
    return {"seasons": [{"season": r["season"], "season_type": r["season_type"], "games": r["games"],
                         "updated_at": r["updated_at"], "failed_datasets": r["failed"],
                         "complete": has_rows(database.con, "team_games", r["season"], r["season_type"]),
                         "last_10": calculate.has_last_10(database.con, r["season"], r["season_type"])}
                        for r in seasons(database.con)]}


@app.get("/api/groups")
def groups(season: CurrentSeason):
    """The groups of stats for teams and players, with the stats in each."""
    return season.answer(**{
        name: {group: [{"stat": c, "lower_is_better": lower_is_better(c)} for c in season.columns(table)]
               for group, table in kind.groups.items()}
        for name, kind in KINDS.items()})


def full_name(info: dict) -> str:
    return " ".join(n.strip() for n in (info["PLAYER_FIRST_NAME"], info["PLAYER_LAST_NAME"]) if n and n.strip())


def plain(text: str) -> str:
    """Lower case without accents and punctuation: 'Dončić' -> 'doncic', 'C.J.' -> 'cj'."""
    text = text.lower().translate(str.maketrans({"đ": "d", "ø": "o", "ł": "l", "ı": "i", "-": " "}))
    text = unicodedata.normalize("NFKD", text)
    return "".join(c for c in text if c.isalnum() or c.isspace())


@app.get("/api/search")
def search(season: CurrentSeason, q: Annotated[str, Query(min_length=1, max_length=50)],
           limit: Annotated[int, Query(ge=1, le=50)] = 10):
    """Teams and players by the start of any part of their name or nickname, the highest rated first.
    If nobody matches, small typing mistakes are forgiven."""
    found = find(season, plain(q).split(), str.startswith)
    if not any(found):
        found = find(season, plain(q).split(), similar)
    teams, players = found
    return season.answer(teams=teams[:limit], players=players[:limit])


def similar(part: str, word: str) -> bool:
    """The start of a name, or one or two wrong letters in a word long enough to still be recognised."""
    if part.startswith(word):
        return True
    return min(len(part), len(word)) >= 4 and SequenceMatcher(None, part[:len(word) + 1], word).ratio() >= 0.8


def people(season: Season) -> list[dict]:
    """The list of players. An earlier season has none, so then it is everyone who played."""
    return season.table("players") or [
        {"PERSON_ID": p["PLAYER_ID"], "PLAYER_FIRST_NAME": p["PLAYER_NAME"], "PLAYER_LAST_NAME": None,
         "TEAM_ABBREVIATION": p["TEAM_ABBREVIATION"], "POSITION": p["POSITION"]} for p in season.table("calc_player")]


def position_of(season: Season, id: int | None, listed: str | None) -> str | None:
    """Where a player starts, such as "PG" or "SF-PF", or what NBA.com's list says, such as "G" or "F-G"."""
    starts = cache.get(season.database.version, ("starts",), lambda: starters.starts(season.con))
    return starters.usual(starts.get(id, []), listed)


def find(season: Season, words: list[str], same) -> tuple[list[dict], list[dict]]:
    """Teams and players, first those with exactly this nickname, and then the highest rated.
    Players without a rating come last, by minutes."""
    def matches(*names):
        parts = plain(" ".join(n for n in names if n)).split()
        return bool(words) and all(any(same(p, w) for p in parts) for w in words)

    def nickname(*names):
        return bool(words) and set(words) <= set(plain(" ".join(n for n in names if n)).split())

    def order(table, key):
        return {r[key]: (-(r.get("RATING") or 0), -(r.get("MIN") or 0)) for r in season.whole.table(table)}

    best = order("calc_player", "PLAYER_ID")
    players = [{"id": p["PERSON_ID"], "name": full_name(p), "team": p["TEAM_ABBREVIATION"],
                "position": position_of(season, p["PERSON_ID"], p["POSITION"]),
                "nickname": nickname(nicknames.PLAYERS.get(plain(full_name(p))))}
               for p in people(season) if matches(full_name(p), nicknames.PLAYERS.get(plain(full_name(p))))]
    players.sort(key=lambda p: (not p["nickname"], best.get(p["id"], (0, 0)), p["name"]))
    teams = [{"id": t["TEAM_ID"], "name": t["TEAM_NAME"], "team": t["TEAM_ABBREVIATION"],
              "nickname": nickname(t["TEAM_ABBREVIATION"], nicknames.TEAMS.get(t["TEAM_ABBREVIATION"]))}
             for t in season.table("calc_team")
             if matches(t["TEAM_NAME"], t["TEAM_ABBREVIATION"], nicknames.TEAMS.get(t["TEAM_ABBREVIATION"]))]
    best = order("calc_team", "TEAM_ID")
    teams.sort(key=lambda t: (not t["nickname"], best[t["id"]], t["name"]))
    return teams, players


def parse_ids(ids: str) -> list[int]:
    if not re.fullmatch(r"\d{1,15}(,\d{1,15})*", ids):
        raise HTTPException(422, "ids must be numbers separated by commas")
    return list(dict.fromkeys(int(i) for i in ids.split(",")))


@app.get("/api/compare/{kind}")
def compare(season: CurrentSeason, kind: KindName, ids: Annotated[str, Query(examples=["203999,1629029"])],
            group: str = "calculated"):
    """Two to ten teams or players side by side, with ranks."""
    k, wanted = KINDS[kind], parse_ids(ids)
    if not 2 <= len(wanted) <= 10:
        raise HTTPException(422, "Choose 2 to 10 different ids")
    table = group_table(k, group)
    by_id = {r[k.id]: r for r in season.table(table)}
    if missing := [i for i in wanted if i not in by_id]:
        raise HTTPException(404, f"No {group} stats for {', '.join(map(str, missing))}")
    stats = ranked(season, k, table, wanted)
    return season.answer(group=group, rows=[
        {"id": i, "name": by_id[i][k.name], "team": by_id[i].get("TEAM_ABBREVIATION"), "stats": stats[i]}
        for i in wanted])


@app.get("/api/spread/{kind}")
def spread(season: CurrentSeason, kind: KindName, stat: Annotated[str, Query(max_length=60)],
           group: str = "calculated"):
    """How one stat is spread over the league: the average of everyone who is ranked, and each of them as [id, value],
    the best first."""
    k = KINDS[kind]
    table = group_table(k, group)
    if stat not in season.columns(table):
        raise HTTPException(422, f"Unknown stat in {group}")
    counts = qualifier(season, k)
    ranks = [[r[k.id], r[stat]] for r in season.table(table) if r[stat] is not None and counts(r[k.id], stat, r)]
    ranks.sort(key=lambda r: r[1], reverse=not lower_is_better(stat))
    return season.answer(group=group, stat=stat, ranked=ranks,
                         average=sum(v for _, v in ranks) / len(ranks) if ranks else None)


MOST_CAREERS = 10


@app.get("/api/careers")
def careers(season: CurrentSeason, ids: Annotated[str, Query(examples=["2544,1629029"])],
            columns: Annotated[str, Query(description="Comma separated calculated stats")] = "PTS_PG,GP"):
    """Every season of up to ten players, the first one first, to compare them at the same point of their careers.

    `began` is the player's first season in the league, or empty when it is not known. `complete` tells whether every
    season since then is in the database. If not, the first row is not the start of the career. A season without games
    has no row. `unfinished` is the season that still has games to play. Players without any season are left out.
    """
    wanted, chosen = parse_ids(ids), list(dict.fromkeys(columns.split(",")))
    if len(wanted) > MOST_CAREERS or max(wanted) > MAX_ID:
        raise HTTPException(422, f"Choose up to {MOST_CAREERS} ids")
    if not periods.has_table(season.con, "calc_player"):
        return season.answer(unfinished=None, players=[])
    # Ratings and Real 3P% are not in the table.
    in_table = {r["name"] for r in season.con.execute("PRAGMA table_info(calc_player)")}
    if unknown := [c for c in chosen if c not in in_table.intersection(season.columns("calc_player"))]:
        raise HTTPException(422, f"Unknown stats: {', '.join(unknown)[:200]}")
    rows = defaultdict(list)
    for r in season.con.execute(f"""SELECT * FROM calc_player WHERE SEASON_TYPE = ? AND GP > 0
            AND PLAYER_ID IN ({', '.join('?' * len(wanted))}) ORDER BY SEASON""", (season.season_type, *wanted)):
        rows[r["PLAYER_ID"]].append(r)
    stored = {r["season"] for r in seasons(season.con) if r["season_type"] == season.season_type}

    def of(id):
        first = career.first_year(season.con, season.season, id)
        return {"id": id, "name": rows[id][-1]["PLAYER_NAME"], "began": career.season_name(first) if first else None,
                "complete": bool(first) and set(career.seasons_between(first, season.season)) <= stored,
                "rows": [{"season": r["SEASON"], "teams": r["TEAMS"].split(", "), "stats": {c: r[c] for c in chosen}}
                         for r in rows[id]]}
    return season.answer(unfinished=season.season if to_play(season) else None,
                         players=[of(id) for id in wanted if id in rows])


def to_play(season: Season) -> bool:
    """Whether games of this part of the season are left. Postponed ones have no new day yet, so they count too."""
    return periods.has_table(season.con, SCHEDULE.table) and season.con.execute(
        f"SELECT 1 FROM {SCHEDULE.table} WHERE SEASON = ? AND GAME_TYPE = ? AND STATUS <> 'final' LIMIT 1",
        (season.season, season.season_type)).fetchone() is not None


@app.get("/api/standings")
def standings(season: CurrentSeason):
    """The regular season standings, best of each conference first."""
    teams = {t["TEAM_ID"]: t for t in season.table("calc_team")}
    rows = [{"id": s["TEAMID"], "name": t["TEAM_NAME"], "team": t["TEAM_ABBREVIATION"], "wins": s["WINS"],
             "losses": s["LOSSES"], **{name: s.get(c) for name, c in STANDING.items()}}
            for s in season.table("standings") if (t := teams.get(s["TEAMID"]))]
    return season.answer(rows=sorted(rows, key=lambda r: (r["conference"], r["conference_rank"])))


def game_day(now: datetime | None = None) -> date:
    """The NBA's current day: US Eastern time, where late games still belong to the day before."""
    return ((now or datetime.now(UTC)).astimezone(ZoneInfo("America/New_York")) - timedelta(hours=6)).date()


def top_scorers(con: sqlite3.Connection, season: str) -> dict[tuple, list[dict]]:
    """The player with the most points by game and team, in every part of the season. Ties give several."""
    if not con.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'player_games'").fetchone():
        return {}
    best = defaultdict(list)
    for r in con.execute("""SELECT * FROM (
            SELECT GAME_ID, TEAM_ID, PLAYER_ID, PLAYER_NAME, PTS, MIN,
                   RANK() OVER (PARTITION BY GAME_ID, TEAM_ID ORDER BY PTS DESC) AS place
            FROM player_games WHERE SEASON = ? AND PTS IS NOT NULL)
            WHERE place = 1 ORDER BY MIN DESC, PLAYER_ID""", (season,)):
        best[r["GAME_ID"], r["TEAM_ID"]].append({"id": r["PLAYER_ID"], "name": r["PLAYER_NAME"], "points": r["PTS"]})
    return dict(best)


def scheduled_game(g: dict, best: dict[tuple, list[dict]]) -> dict:
    """A game of the schedule. `best` is from top_scorers()."""
    def side(name):
        return {"id": g[f"{name}_TEAM_ID"], "team": g[f"{name}_TEAM_ABBREVIATION"], "name": g[f"{name}_TEAM_NAME"],
                "score": g[f"{name}_SCORE"], "wins": g[f"{name}_WINS"], "losses": g[f"{name}_LOSSES"],
                "top_scorers": best.get((g["GAME_ID"], g[f"{name}_TEAM_ID"]), []) if g["STATUS"] == "final" else []}

    return {"id": g["GAME_ID"], "type": g["GAME_TYPE"], "date": g["GAME_DATE"], "start": g["START_UTC"],
            "status": g["STATUS"], "status_text": g["STATUS_TEXT"], "label": g["LABEL"], "sub_label": g["SUB_LABEL"],
            "series": g["SERIES_TEXT"], "if_necessary": bool(g["IF_NECESSARY"]), "arena": g["ARENA"],
            "city": g["ARENA_CITY"], "neutral": bool(g["NEUTRAL"]), "national_tv": g["NATIONAL_TV"],
            "home": side("HOME"), "away": side("AWAY")}


def watchability(database: Database, season: str, today: date) -> dict[str, dict]:
    """How worth watching the games of the next days are, by game. See watch.py."""
    con, regular = database.con, Season(database, season, career.SEASON_TYPE)
    ratings = defaultdict(list)
    for p in regular.table("calc_player"):
        if p.get("RATING") is not None:
            ratings[p["TEAM_ID"]].append((p["PLAYER_ID"], p["RATING"]))
    out = {p["id"] for team in ratings for p in hurt(regular, team, only_hurt=False)[1] if p["status"] == "Out"}
    everyone, able, others, result = watch.stars(ratings), watch.stars(ratings, out), None, {}
    days = (today.isoformat(), (today + timedelta(days=watch.DAYS)).isoformat())
    strength, home, _ = chances.at(con, season, days[0])
    for g in con.execute("""SELECT * FROM schedule WHERE SEASON = ? AND STATUS = 'scheduled'
                            AND GAME_DATE BETWEEN ? AND ?""", (season, *days)):
        chance = chances.of_home_team(g, (strength, home, chances.tired(con, season, g["GAME_DATE"])))
        if chance is None or not ratings:
            continue
        others = others or watch.usual(strength, home, everyone)
        result[g["GAME_ID"]] = watch.score(
            watch.parts(g["HOME_TEAM_ID"], g["AWAY_TEAM_ID"], strength, able, chance), others)
    return result


@app.get("/api/schedule")
def schedule(database: OpenDatabase,
             season: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}$", description="Default: the latest")] = None,
             start: Annotated[date | None, Query(description="Default: today, unless end or season is given")] = None,
             end: Annotated[date | None, Query(description="Including this day")] = None,
             team_id: Annotated[int | None, Query(ge=1, le=MAX_ID)] = None,
             status: Annotated[Literal["scheduled", "live", "final", "postponed"] | None, Query()] = None,
             order: Annotated[Literal["asc", "desc"], Query(description="desc: latest first, for results")] = "asc",
             limit: Annotated[int, Query(ge=1, le=2000)] = 50):
    """Upcoming and played games. Dates are in US Eastern time, `start` is the exact time in UTC.

    `start` is empty when the time is not decided, and a team is empty when it is not known yet.
    Whether a game is live is only as recent as `updated_at`. `watch` is how worth watching a game of the next seven
    days is expected to be, from 0 to 100.
    """
    known = database.con.execute("""SELECT season, updated_at FROM dataset_status WHERE dataset = ? AND season_type = ?
                                    AND updated_at IS NOT NULL ORDER BY season DESC""",
                                 (SCHEDULE.key, WHOLE_SEASON)).fetchall()
    found = next((r for r in known if season in (None, r["season"])), None)
    if not found:
        raise HTTPException(404, f"No schedule for {season or 'any season'}")
    if not (start or end or season):
        start = game_day()

    whole = Season(database, found["season"], WHOLE_SEASON)
    best = whole.cached("best", "player_games", lambda: top_scorers(database.con, found["season"]))

    today = game_day()
    worth = whole.cached(f"watch {today}", SCHEDULE.table, lambda: watchability(database, found["season"], today))

    rows = [g for g in whole.table(SCHEDULE.table)
            if (not start or g["GAME_DATE"] >= start.isoformat()) and (not end or g["GAME_DATE"] <= end.isoformat())
            and (team_id is None or team_id in (g["HOME_TEAM_ID"], g["AWAY_TEAM_ID"]))
            and status in (None, g["STATUS"])]
    # Games without a time come last on their day.
    rows.sort(key=lambda g: (g["GAME_DATE"], g["START_UTC"] or "9", g["GAME_ID"]), reverse=order == "desc")
    return JSONResponse({"season": found["season"], "updated_at": found["updated_at"], "total": len(rows),
                         "rows": [{**scheduled_game(g, best), "watch": worth.get(g["GAME_ID"])} for g in rows[:limit]]})


scores = live.Scores()


@app.get("/api/live")
def live_scores(database: OpenDatabase):
    """The scores of games that have begun and are not in the schedule as finished yet. Usually up to ten minutes old,
    so every game has the time of its score in `updated_at`. Games without a score are not in it. A final score stays
    until the schedule has it."""
    begun, late = live.started(database.con, datetime.now(UTC))
    database.close()  # NBA.com can be slow, and nothing more is read
    return JSONResponse({"games": [
        {"id": g["GAME_ID"], "status": g["STATUS"], "status_text": g["STATUS_TEXT"], "updated_at": g["UPDATED_AT"],
         **{side: {"score": g[f"{side.upper()}_SCORE"], "periods": g[f"{side.upper()}_PERIODS"]}
            for side in ("home", "away")}} for g in scores.games(begun, late)]},
        headers={"Cache-Control": "public, max-age=15"})


def record_at(con: sqlite3.Connection, game: dict, side: str) -> dict:
    """The team's wins and losses at home or away, up to and including this game, like the record beside it."""
    other = "AWAY" if side == "HOME" else "HOME"
    row = con.execute(f"""SELECT SUM({side}_SCORE > {other}_SCORE), SUM({side}_SCORE < {other}_SCORE)
                          FROM {SCHEDULE.table} WHERE SEASON = ? AND GAME_TYPE = ? AND STATUS = 'final'
                          AND {side}_TEAM_ID = ? AND GAME_DATE <= ? AND NOT NEUTRAL""",
                      (game["SEASON"], game["GAME_TYPE"], game[f"{side}_TEAM_ID"], game["GAME_DATE"])).fetchone()
    return {"wins": row[0] or 0, "losses": row[1] or 0}


def meetings(con: sqlite3.Connection, game: dict, limit=5) -> list[dict]:
    """The latest finished games between the two teams, in all seasons there are and without this one."""
    pair = (game["HOME_TEAM_ID"], game["AWAY_TEAM_ID"])
    return [{"season": g["SEASON"], **scheduled_game(dict(g), {})} for g in con.execute(
        f"""SELECT * FROM {SCHEDULE.table} WHERE STATUS = 'final' AND GAME_ID <> ?
            AND GAME_TYPE NOT IN ('Preseason', 'All-Star')
            AND ((HOME_TEAM_ID = ? AND AWAY_TEAM_ID = ?) OR (AWAY_TEAM_ID = ? AND HOME_TEAM_ID = ?))
            ORDER BY GAME_DATE DESC, GAME_ID DESC LIMIT ?""", (game["GAME_ID"], *pair, *pair, limit))]


@app.get("/api/games/{id}")
def game_page(database: OpenDatabase, id: Annotated[str, Path(pattern=r"^[A-Za-z0-9]{1,20}$")]):
    """One game: the points of every period, and the stats of both teams and everyone who played.

    `periods` is empty until it is downloaded, and so are the stats of games that are not in the game logs,
    such as preseason games. Players are sorted by minutes. `meetings` are the latest other games between the teams.
    `home_chance` is how likely the home team is to win, before a game that counts.
    """
    con = database.con
    found = (con.execute(f"SELECT * FROM {SCHEDULE.table} WHERE GAME_ID = ?", (id,)).fetchone()
             if periods.has_table(con, SCHEDULE.table) else None)
    if not found:
        raise HTTPException(404, "No such game")
    g = dict(found)

    def lines(table):
        if g["STATUS"] != "final" or not periods.has_table(con, table):
            return []
        return [dict(r) for r in con.execute(f"SELECT * FROM {table} WHERE SEASON = ? AND GAME_ID = ?",
                                             (g["SEASON"], id))]

    whole = Season(database, g["SEASON"], WHOLE_SEASON)
    best = whole.cached("best", "player_games", lambda: top_scorers(con, g["SEASON"]))
    points = whole.cached("periods", periods.TABLE, lambda: periods.of_season(con, g["SEASON"]))
    teams, players = {t["TEAM_ID"]: t for t in lines("team_games")}, lines("player_games")
    result = scheduled_game(g, best)
    for side, other in (("home", "away"), ("away", "home")):
        own, against = (teams.get(result[s]["id"]) for s in (side, other))
        squad = [p for p in players if own and p["TEAM_ID"] == own["TEAM_ID"]]
        squad.sort(key=lambda p: (-(p["MIN"] or 0), -(p["PTS"] or 0), p["PLAYER_NAME"]))
        result[side] |= {
            "record": record_at(con, g, side.upper()),
            "periods": points.get((id, result[side]["id"]), []) if g["STATUS"] == "final" else [],
            "stats": game.team_stats(own, against) if own and against else None,
            "players": [{"id": p["PLAYER_ID"], "name": p["PLAYER_NAME"], "stats": game.player_stats(p, own)}
                        for p in squad]}
    chance = None
    if g["STATUS"] == "scheduled":
        found = cache.get(database.version, ("strengths", g["GAME_DATE"], g["SEASON"]),
                          lambda: chances.at(con, g["SEASON"], g["GAME_DATE"]))
        chance = chances.of_home_team(g, found)
    return JSONResponse({"season": g["SEASON"], **result, "meetings": meetings(con, g),
                         "home_chance": None if chance is None else round(chance, 2)})


def latest_best(con: sqlite3.Connection, count: int) -> list[dict]:
    """The best performances in each of the latest finished games, in any part of the season."""
    if not periods.has_table(con, "player_games"):
        return []
    known = " AND ".join(f"{c} IS NOT NULL" for c in ["WL", *BOX])
    # The latest day with games is at most a day away from the American one in every time zone, and so are its games.
    played = [dict(r) for r in con.execute(f"""SELECT * FROM player_games WHERE {known} AND GAME_DATE >=
        (SELECT date(MAX(GAME_DATE), '-2 days') FROM player_games WHERE {known})""")]
    ids, starts = list({p["GAME_ID"] for p in played}), {}
    if periods.has_table(con, SCHEDULE.table):
        starts = dict(con.execute(f"""SELECT GAME_ID, START_UTC FROM {SCHEDULE.table}
                                      WHERE GAME_ID IN ({', '.join('?' * len(ids))})""", ids).fetchall())
    scored = sorted(((game.game_score(p), p) for p in played), key=lambda s: (-s[0], -s[1]["PTS"], s[1]["PLAYER_ID"]))
    rows, taken = [], defaultdict(int)
    for score, p in scored:
        taken[p["GAME_ID"]] += 1
        if taken[p["GAME_ID"]] <= count:
            rows.append({
                "id": p["PLAYER_ID"], "name": p["PLAYER_NAME"], "team_id": p["TEAM_ID"], "team": p["TEAM_ABBREVIATION"],
                "game_id": p["GAME_ID"], "date": p["GAME_DATE"], "start": starts.get(p["GAME_ID"]),
                "opponent": p["MATCHUP"].split()[-1], "home": "@" not in p["MATCHUP"], "won": p["WL"] == "W",
                "game_score": round(score, 1), **{c: p[c] for c in ("PTS", "REB", "AST", "STL", "BLK")}})
    return rows


@app.get("/api/best-games")
def best_games(database: OpenDatabase, limit: Annotated[int, Query(ge=1, le=20, description="From each game")] = 5):
    """The best performances of players by Game Score, the best first, in every game of the latest days.

    `date` is in US Eastern time, and `start` is the exact time in UTC, or empty when it is not known. The games are
    enough for the whole latest day with finished games in any time zone, so the answer is the same for everyone."""
    return JSONResponse({"rows": cache.get(
        database.version, ("best_games", limit), lambda: latest_best(database.con, limit))})


# --- Teams and players ---

def known(season: Season, table: str, key: str, column: str) -> dict[int, object]:
    """One fact about every team or player, from a table that only complete seasons have."""
    rows = season.whole.table(table)
    if not rows:
        raise HTTPException(422, f"{column.lower()} is not known for {season.season}")
    return {r[key]: r.get(column) for r in rows}


# --- Pick a player ---

answer_limit = answers.Limit()


def pairs_of(season: Season, number: int) -> list[tuple[int, int]]:
    return season.cached(f"pairs {number}", "calc_player", lambda: pairs.choose(season.table("calc_player"), number))


def this_season(database: OpenDatabase) -> Season:
    return current(database, None, "Regular Season", False)


ThisSeason = Annotated[Season, Depends(this_season)]


@app.get("/api/pairs")
def pairs_to_pick(season: ThisSeason):
    """Pairs of players who are hard to choose between, the same for everyone and in the same order, with the stats to
    compare. The list changes every second Monday."""
    chosen = pairs_of(season, pairs.period())
    used = {id for pair in chosen for id in pair}
    return season.answer(pairs=chosen, players=[
        {"id": p["PLAYER_ID"], "name": p["PLAYER_NAME"], "team_id": p["TEAM_ID"], "team": p["TEAM_ABBREVIATION"],
         **{c: p[c] for c in (*pairs.STATS, pairs.RATING)}}
        for p in season.table("calc_player") if p["PLAYER_ID"] in used])


class Answer(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    pair: Annotated[list[Annotated[int, Field(ge=1, le=MAX_ID)]], Field(min_length=2, max_length=2)]
    choice: int | None = None


async def sent_answer(request: Request) -> Answer:
    """Read by hand, so that a large body is refused before it is in memory."""
    if request.headers.get("sec-fetch-site", "same-origin") != "same-origin":
        raise HTTPException(403, "Only from this website")
    body = b""
    async for part in request.stream():
        body += part
        if len(body) > 200:
            raise HTTPException(413, "Too large")
    try:
        return Answer.model_validate_json(body)
    except ValidationError:
        raise HTTPException(422, 'Send {"pair": [id, id], "choice": id}') from None


@app.post("/api/pairs/answers", openapi_extra={"requestBody": {"required": True, "content": {
    "application/json": {"schema": Answer.model_json_schema()}}}})
def pick(request: Request, answer: Annotated[Answer, Depends(sent_answer)], season: ThisSeason):
    """Counts an answer, and tells how many picked each of the two. Without `choice` it only tells.

    Only the total is saved. `counted` is false when the same address has answered this pair, or very many, in the last
    hour. Someone who opened the page before the list changed can still answer the pairs of the one before."""
    pair, now = tuple(sorted(answer.pair)), pairs.period()
    if not any(pair in pairs_of(season, number) for number in (now, now - 1)):
        raise HTTPException(404, "Not one of the pairs")
    if answer.choice is not None and answer.choice not in pair:
        raise HTTPException(422, "The choice is not one of the pair")
    who = answers.visitor(request.headers.get("x-visitor") or (request.client and request.client.host))
    counted = answer.choice is not None and answer_limit.take(
        who, pair, lambda: answers.add(season.season, pair, answer.choice))
    return JSONResponse({"counted": counted, "answers": answers.totals(season.season, pair)},
                        headers={"Cache-Control": "no-store"})


# Use a separate lock so that building the index after a data refresh never holds up the profile cache.
leader_cache = Cache()


def leader_index(database):
    def build():
        index = defaultdict(dict)
        known = [r["season"] for r in seasons(database.con) if r["season_type"] == career.SEASON_TYPE
                 and re.fullmatch(r"[0-9]{4}-[0-9]{2}", r["season"])]
        for year in known:
            season = Season(database, year, career.SEASON_TYPE)
            teams = season.rows("calc_team")
            games = {t["TEAM_ID"]: t["GP"] for t in teams if t.get("GP")}
            for kind, rows in (("teams", teams), ("players", season.rows("calc_player"))):
                for metric, top in leaderboards.rankings(kind, rows, eligibility(kind, games), lower_is_better):
                    index[kind, metric][year] = top
        if not index:
            raise HTTPException(503, "Rankings temporarily unavailable")
        return known[0], dict(index)

    return leader_cache.get(database.version, ("leaderboards",), build)


def eligibility(kind, games):
    if kind == "teams":
        return lambda r, stat: True

    def eligible(row, stat):
        count = games.get(row.get("TEAM_ID"))
        return count and row.get("MIN") and plays_enough(row, count) and enough_shots(row, stat, count)

    return eligible


def board_data(database, kind, metric, year):
    board = leaderboards.BOARDS.get((kind, metric))
    if not board:
        raise HTTPException(404, "Unknown leaderboard")
    latest, index = leader_index(database)
    if (year or latest) not in index.get((kind, metric), {}):
        raise HTTPException(404, "No qualifying leaderboard for this season")
    if kind == "teams":
        qualification = "All teams with a recorded value in the regular season."
    else:
        qualification = f"Regular season. At least {QUALIFYING_MINUTES} minutes per team game"
        if board["stat"] in QUALIFYING_MADE:
            made, minimum = QUALIFYING_MADE[board["stat"]]
            label = {"FGM": "field goals", "FG3M": "three-pointers", "FTM": "free throws"}[made]
            qualification += f" and {minimum} made {label} per 82 team games"
        qualification += "."
    return leaderboards.result(index, kind, metric, year or latest, latest, qualification)


@app.get("/leaderboards.xml", include_in_schema=False)
def leader_sitemap(database: OpenDatabase):
    latest, index = leader_index(database)
    return Response(leaderboards.sitemap(index, latest), media_type="application/xml")


@app.get("/api/leaderboards/{kind}/{metric}")
@app.get("/api/leaderboards/{kind}/{metric}/{year}")
def leaderboard(database: OpenDatabase, kind: KindName, metric: str, year: str | None = None):
    """Top 50 in one regular-season stat. Omit the year for the latest season."""
    return JSONResponse(board_data(database, kind, metric, year))


@app.get("/leaders/{kind}/{metric}", include_in_schema=False)
@app.get("/leaders/{kind}/{metric}/{year}", include_in_schema=False)
def leaderboard_page(request: Request, database: OpenDatabase, kind: KindName, metric: str):
    year = request.path_params.get("year")
    try:
        data = board_data(database, kind, metric, year)
    except HTTPException as error:
        if error.status_code != 404:
            raise
        return HTMLResponse(f'<a href="/leaders/{kind}">See all leaders</a>', status_code=404)
    if year == data["latest"]:
        return RedirectResponse(data["path"], status_code=302, headers={"Cache-Control": "no-store"})
    return HTMLResponse(leaderboards.document(data), headers={"Cache-Control": "no-cache"})


@app.get("/api/player-directory")
def player_directory(database: OpenDatabase):
    """Current and historical profiles by surname with the first and last regular seasons on file."""
    return JSONResponse({"players": directory_entries(profile_season(database))})


@app.get("/players/directory", include_in_schema=False)
def directory_page(database: OpenDatabase):
    players = directory_entries(profile_season(database))
    return HTMLResponse(profile_html.directory(players), headers={"Cache-Control": "no-cache"})


@app.get("/api/{kind}")
def table(season: CurrentSeason, kind: KindName, group: str = "calculated",
          columns: Annotated[str | None, Query(description="Comma separated stats. Default: all")] = None,
          sort: Annotated[str | None, Query(description="A stat. Default: by name")] = None,
          order: Annotated[Literal["best", "asc", "desc"],
                           Query(description="best: lowest first for DRTG and the like")] = "best",
          qualified: Annotated[bool, Query(description="Only players with enough minutes and shots")] = False,
          award_eligible_only: Annotated[bool, Query(
              description="Only players on pace for the 65 games that most season awards need")] = False,
          team_id: Annotated[int | None, Query(ge=1, le=MAX_ID)] = None,
          position: Annotated[Literal["G", "F", "C"] | None, Query()] = None,
          conference: Annotated[Literal["East", "West"] | None, Query(
              description="Of the team. For players, of the team they play for now")] = None,
          min_age: Annotated[int | None, Query(ge=0, le=99, description="Players of at least this age")] = None,
          max_age: Annotated[int | None, Query(ge=0, le=99, description="Players of at most this age")] = None,
          min_games: Annotated[int, Query(ge=0, le=200)] = 0,
          min_minutes: Annotated[int, Query(ge=0, le=10000, description="Total minutes")] = 0,
          percentiles: Annotated[bool, Query(description="Add the percentile of every stat")] = False,
          limit: Annotated[int, Query(ge=1, le=1000)] = 1000,
          offset: Annotated[int, Query(ge=0, le=10000)] = 0):
    """All teams or players with their stats. Sort by a stat to get a leaderboard.

    Conferences and ages are only known for `complete` seasons. Percentiles compare with the whole league, whatever the
    filters are."""
    k = KINDS[kind]
    source = group_table(k, group)
    rows, available = season.table(source), season.columns(source)
    if not rows:
        return season.answer(group=group, total=0, rows=[])
    wanted = columns.split(",") if columns else available
    if unknown := [c for c in [*wanted, *([sort] if sort else [])] if c not in available]:
        raise HTTPException(422, f"Unknown stats in {group}: {', '.join(unknown)[:200]}")

    base = {r[k.id]: r for r in season.table(k.groups["calculated"])}
    counts = qualifier(season, k) if qualified else None
    # Awards are for the regular season and for players.
    awarded = (award_eligible(season) if award_eligible_only and kind == "players"
               and season.season_type == "Regular Season" else None)
    conferences = known(season, "standings", "TEAMID", "CONFERENCE") if conference else {}
    by_age = kind == "players" and (min_age, max_age) != (None, None)
    ages = known(season, "player_base", "PLAYER_ID", "AGE") if by_age else {}

    def right_age(age):
        return age is not None and (min_age is None or age >= min_age) and (max_age is None or age <= max_age)

    def keep(r):
        b = base.get(r[k.id], {})
        return ((team_id is None or (b or r).get("TEAM_ID") == team_id)
                and (position is None or position in  # PG and SG are guards too
                     [p[-1:] for p in (position_of(season, r[k.id], b.get("POSITION")) or "").split("-")])
                and (not conference or conferences.get((b or r).get("TEAM_ID")) == conference)
                and (not by_age or right_age(ages.get(r[k.id])))
                and (b.get("GP") or 0) >= min_games and (b.get("MIN") or 0) >= min_minutes
                and (awarded is None or r[k.id] in awarded)
                and (counts is None or counts(r[k.id], sort, r)))

    rows = [r for r in rows if keep(r)]
    rows.sort(key=lambda r: r[k.name] or "")
    if sort:
        reverse = order == "desc" or (order == "best" and not lower_is_better(sort))
        present = sorted((r for r in rows if r[sort] is not None), key=lambda r: r[sort], reverse=reverse)
        rows = present + [r for r in rows if r[sort] is None]
    if percentiles:
        field, ranks_for = ranked_values(season, k, source), qualifier(season, k)

    def percentile_of(r):
        return {c: place(c, r[c], field[c], ranks_for(r[k.id], c, r))["percentile"] for c in wanted}

    def where(r):
        return {"position": position_of(season, r[k.id], base.get(r[k.id], {}).get("POSITION"))}

    return season.answer(group=group, total=len(rows), rows=[
        {"id": r[k.id], "name": r[k.name],
         "team_id": base.get(r[k.id], r).get("TEAM_ID"), "team": base.get(r[k.id], r).get("TEAM_ABBREVIATION"),
         **(where(r) if kind == "players" else {}),
         **({"percentiles": percentile_of(r)} if percentiles else {}),
         **{c: r[c] for c in wanted}} for r in rows[offset:offset + limit]])


@app.get("/api/teams/{id}")
def team(season: CurrentSeason, id: Id):
    """A team with its place in the standings and its calculated stats."""
    row = next((r for r in season.table("calc_team") if r["TEAM_ID"] == id), None)
    if not row:
        raise HTTPException(404, "No such team in this part of the season")
    standing = next(iter(season.whole.rows("standings", "AND TEAMID = ?", (id,))), None)
    return season.answer(
        id=id, name=row["TEAM_NAME"], team=row["TEAM_ABBREVIATION"],
        standing=standing and {name: standing.get(c) for name, c in STANDING.items()},
        stats=ranked(season, KINDS["teams"], "calc_team", [id])[id])


def seasons_of_players(season: Season) -> dict[int, list[str]]:
    def load():
        found = defaultdict(list)
        for r in season.con.execute("SELECT PLAYER_ID, SEASON FROM calc_player WHERE SEASON_TYPE = ? "
                                    "ORDER BY SEASON DESC", (season.season_type,)):
            found[r["PLAYER_ID"]].append(r["SEASON"])
        return dict(found)
    if not periods.has_table(season.con, "calc_player"):
        return {}
    return cache.get(season.database.version, ("seasons of players", season.season_type), load)


@app.get("/api/players/{id}")
def player(season: CurrentSeason, id: Id):
    """A player's details, calculated stats and career. Stats are empty for a player without games.

    The career covers the regular seasons until this one. It is empty if earlier seasons are not in the database.
    `seasons` are those with stats of this player, the latest first. `trophies` are from the whole career.
    """
    info = next(iter(season.rows("players", "AND PERSON_ID = ?", (id,))), None)
    row = next((r for r in season.table("calc_player") if r["PLAYER_ID"] == id), None)
    seasons = seasons_of_players(season).get(id, [])
    if not info and seasons:  # not in the league in this season
        info = career.known_player(season.con, id) or {}
    if not info and not row:
        raise HTTPException(404, "No such player in this part of the season")
    k, info = KINDS["players"], info or {}
    base = next(iter(season.whole.rows("player_base", "AND PLAYER_ID = ?", (id,))), {})
    all_games = next((r for r in season.whole.table("calc_player") if r["PLAYER_ID"] == id), None)
    whole = (career.of_player(season.con, season.season, id, all_games) if season.season_type == career.SEASON_TYPE
             else None)
    return season.answer(
        id=id, name=row["PLAYER_NAME"] if row else full_name(info),
        team_id=info.get("TEAM_ID") or (row and row["TEAM_ID"]),
        team=info.get("TEAM_ABBREVIATION") or (row and row["TEAM_ABBREVIATION"]),
        teams_this_season=row["TEAMS"].split(", ") if row else [],
        position=position_of(season, id, info.get("POSITION") or (row and row["POSITION"])), age=base.get("AGE"),
        number=info.get("JERSEY_NUMBER"), height=info.get("HEIGHT"), weight=info.get("WEIGHT"),
        college=info.get("COLLEGE"), country=info.get("COUNTRY"),
        draft={"year": info.get("DRAFT_YEAR"), "round": info.get("DRAFT_ROUND"), "pick": info.get("DRAFT_NUMBER")},
        qualified=qualifier(season, k)(id), stats=player_stats(season, id) if row else {},
        career=whole, seasons=seasons, trophies=trophies.of_player(season.con, id))


SEASON_BY_SEASON = ("GP", "MIN_PG", "PTS_PG", "REB_PG", "AST_PG", "FG_PCT", "FG3_PCT", "TS_PCT", "BPM")


def profile_season(database: Database) -> Season:
    known = next((s for s in seasons(database.con) if s["season_type"] == career.SEASON_TYPE), None)
    if not known:
        raise HTTPException(503, "Stats temporarily unavailable")
    return Season(database, known["season"], career.SEASON_TYPE)


def directory_entries(season: Season) -> list[dict]:
    """The directory and sitemap share a single list, refreshed when the database changes."""
    def build():
        if not periods.has_table(season.con, "calc_player"):
            raise HTTPException(503, "Stats temporarily unavailable")
        people = {}
        if periods.has_table(season.con, career.ALL_PLAYERS):
            people = {r["PERSON_ID"]: r for r in season.con.execute(
                f"SELECT PERSON_ID, PLAYER_FIRST_NAME, PLAYER_LAST_NAME FROM {career.ALL_PLAYERS}")}
        people.update((r["PERSON_ID"], r) for r in season.rows("players"))
        current = {r["PLAYER_ID"]: r["PLAYER_NAME"] for r in season.con.execute(
            "SELECT PLAYER_ID, PLAYER_NAME FROM calc_player WHERE SEASON=? AND SEASON_TYPE=?",
            (season.season, season.season_type))}
        rows = season.con.execute("""
            SELECT PLAYER_ID, MIN(SEASON), MAX(SEASON), COUNT(*), SUM(GP) FROM calc_player
            WHERE SEASON_TYPE=? AND SEASON<=? AND GP>0 AND PTS_PG IS NOT NULL GROUP BY PLAYER_ID
        """, (season.season_type, season.season))
        entries = []
        for ident, first, last, count, games in rows:
            if not isinstance(ident, int) or not 0 < ident <= MAX_ID:
                continue
            if last != season.season and not profile_html.enough_history(count, games):
                continue
            person = people.get(ident)
            name = current.get(ident) or (full_name(person) if person else "")
            if not name or not name.strip():
                continue
            surname = (person["PLAYER_LAST_NAME"] or "").strip() if person else ""
            key = plain(surname or name.split()[-1]).strip()
            letter = key[0].upper() if key and "a" <= key[0] <= "z" else "#"
            entry = dict(id=ident, name=name, letter=letter, first=first, last=last)
            entries.append(((letter == "#", key, plain(name), ident), entry))
        if not entries:
            raise HTTPException(503, "Players temporarily unavailable")
        return [entry for _, entry in sorted(entries)]

    return season.cached("directory", "calc_player", build)


@app.get("/profiles.xml", include_in_schema=False)
def profile_sitemap(database: OpenDatabase):
    season = profile_season(database)

    def build():
        if not periods.has_table(season.con, "calc_team"):
            raise HTTPException(503, "Stats temporarily unavailable")
        players = sorted(p["id"] for p in directory_entries(season))
        teams = season.con.execute("SELECT DISTINCT TEAM_ID FROM calc_team WHERE SEASON=? AND SEASON_TYPE=? "
                                   "AND GP>0 AND PTS_PG IS NOT NULL ORDER BY TEAM_ID",
                                   (season.season, season.season_type))
        urls = [f"<url><loc>{profile_html.ORIGIN}/players/directory</loc></url>"]
        urls += [f"<url><loc>{profile_html.ORIGIN}/players/{i}</loc></url>" for i in players]
        urls += [f"<url><loc>{profile_html.ORIGIN}/teams/{i}</loc></url>"
                 for (i,) in teams if isinstance(i, int) and 0 < i <= MAX_ID]
        return '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + "".join(urls) + "</urlset>"

    return Response(season.cached("sitemap", "profiles", build), media_type="application/xml")


@app.get("/profile/{kind}/{id}", include_in_schema=False)
def profile_page(database: OpenDatabase, kind: KindName, id: int):
    missing = HTMLResponse('<a href="/">Back to TheStatsMerchant</a>', status_code=404)
    if not 0 < id <= MAX_ID:
        return missing
    season = profile_season(database)
    player_page = kind == "players"
    table, key = ("calc_player", "PLAYER_ID") if player_page else ("calc_team", "TEAM_ID")
    if not periods.has_table(season.con, table):
        raise HTTPException(503, "Stats temporarily unavailable")
    stats = next(iter(season.rows(table, f"AND {key} = ?", (id,))), {})
    name = stats.get("PLAYER_NAME" if player_page else "TEAM_NAME")
    history = []
    if player_page:
        history = [dict(r) for r in season.con.execute(
            f"SELECT SEASON, {', '.join(SEASON_BY_SEASON)} FROM calc_player "
            "WHERE PLAYER_ID=? AND SEASON_TYPE=? AND SEASON<? ORDER BY SEASON DESC",
            (id, season.season_type, season.season))]
        if not name:
            info = next(iter(season.rows("players", "AND PERSON_ID = ?", (id,))), None)
            if not info and history:
                info = career.known_player(season.con, id)
            name = full_name(info) if info else None
    if not name:
        return missing
    headers = {"Cache-Control": "no-cache"}
    past = [r for r in history if profile_html.has_scoring(r)]
    if not (profile_html.has_scoring(stats) or profile_html.enough_history(len(past), sum(r["GP"] for r in past))):
        headers["X-Robots-Tag"] = "noindex"
    return HTMLResponse(profile_html.document(kind, id, name, season.season, stats, history), headers=headers)


@app.get("/api/players/{id}/seasons")
def season_by_season(season: CurrentSeason, id: Id):
    """Every season the player played, the latest first, whichever season is chosen.

    There is one row for a season with several teams, and `teams` has them in the order the player had them. `stats`
    have the same names as in the career of the player.
    """
    if not periods.has_table(season.con, "calc_player"):
        return season.answer(rows=[])
    found = season.con.execute(f"SELECT SEASON, TEAMS, {', '.join(SEASON_BY_SEASON)} FROM calc_player "
                               "WHERE PLAYER_ID = ? AND SEASON_TYPE = ? ORDER BY SEASON DESC", (id, season.season_type))
    return season.answer(rows=[{"season": r["SEASON"], "teams": r["TEAMS"].split(", "),
                                "stats": {c: r[c] for c in SEASON_BY_SEASON}} for r in found])


@app.get("/api/{kind}/{id}/stats/{group}")
def group_stats(season: CurrentSeason, kind: KindName, id: Id, group: str):
    """One group of stats, such as shot_zones, hustle or track_drives, with ranks."""
    k = KINDS[kind]
    stats = ranked(season, k, group_table(k, group), [id])
    if id not in stats:
        raise HTTPException(404, f"No {group} stats")
    return season.answer(id=id, group=group, stats=stats[id])


@app.get("/api/{kind}/{id}/games")
def games(season: CurrentSeason, kind: KindName, id: Id):
    """The game log, latest game first. WL is empty while a game is being played.

    GAME_DATE is in US Eastern time. START_UTC is the exact start. TEAM_SCORE and OPP_SCORE are the
    final score. They are empty if the schedule does not have them. Games of players have GAME_SCORE.
    """
    schedule = Season(season.database, season.season, WHOLE_SEASON).table(SCHEDULE.table)
    known = {g["GAME_ID"]: g for g in schedule}

    def with_game(r):
        g = known.get(r["GAME_ID"], {})
        scores = [g.get("HOME_SCORE"), g.get("AWAY_SCORE")]
        ours, theirs = scores if g.get("HOME_TEAM_ID") == r["TEAM_ID"] else reversed(scores)
        score = game.game_score(r) if kind == "players" else None
        return {**r, "START_UTC": g.get("START_UTC"), "TEAM_SCORE": ours, "OPP_SCORE": theirs,
                **({"GAME_SCORE": score and round(score, 1)} if kind == "players" else {})}

    rows = [with_game(r)
            for r in season.whole.rows(f"{kind.removesuffix('s')}_games", f"AND {KINDS[kind].id} = ?", (id,))]
    rows.sort(key=lambda r: (r["GAME_DATE"], r["GAME_ID"]), reverse=True)
    if season.last_10:
        rows = [r for r in rows if r["WL"]][:recent.GAMES]
    return season.answer(rows=rows)


@app.get("/api/{kind}/{id}/play-types")
def play_types(season: CurrentSeason, kind: KindName, id: Id):
    """Offense and defense by play type. PERCENTILE is NBA.com's own, and RANK is the place in points per
    possession among everyone NBA.com lists for that play, with the fewest first on defense."""
    table = f"{kind.removesuffix('s')}_play_types"

    def load():
        points = defaultdict(list)
        for r in season.table(table):
            if r["PPP"] is not None:
                points[r["PLAY_TYPE"], r["TYPE_GROUPING"]].append(r["PPP"])
        return {play: sorted(values) for play, values in points.items()}
    points = season.cached("points", table, load)

    def ranks(r: dict) -> dict:
        found = place("OPP_PPP" if r["TYPE_GROUPING"] == "defensive" else "PPP", r["PPP"],
                      points.get((r["PLAY_TYPE"], r["TYPE_GROUPING"]), []), True)
        return {"RANK": found["rank"], "OF": found["of"]}
    return season.answer(rows=[{**r, **ranks(r)} for r in season.table(table) if r[KINDS[kind].id] == id])


@app.get("/api/players/{id}/shot-defense")
def shot_defense(season: CurrentSeason, id: Id):
    """How opponents shoot when this player is the closest defender, by distance, per game.

    NORMAL_FG_PCT is how the same opponents usually shoot, and DIFFERENCE is negative for good defense.
    """
    # NBA.com names these columns differently for every distance.
    names = {"FGM": ("D_FGM", "FG2M", "FG3M", "FGM_LT_06", "FGM_LT_10", "FGM_GT_15"),
             "FGA": ("D_FGA", "FG2A", "FG3A", "FGA_LT_06", "FGA_LT_10", "FGA_GT_15"),
             "FG_PCT": ("D_FG_PCT", "FG2_PCT", "FG3_PCT", "LT_06_PCT", "LT_10_PCT", "GT_15_PCT"),
             "NORMAL_FG_PCT": ("NORMAL_FG_PCT", "NS_FG2_PCT", "NS_FG3_PCT", "NS_LT_06_PCT", "NS_LT_10_PCT",
                               "NS_GT_15_PCT"),
             "DIFFERENCE": ("PCT_PLUSMINUS", "PLUSMINUS")}
    return season.answer(rows=[
        {"DEFENSE_CATEGORY": r["DEFENSE_CATEGORY"], "GP": r["GP"], "FREQ": r["FREQ"],
         **{name: next((r[c] for c in options if r.get(c) is not None), None) for name, options in names.items()}}
        for r in season.rows("player_shot_defense", "AND CLOSE_DEF_PERSON_ID = ?", (id,))])


@app.get("/api/{kind}/{id}/on-off")
def on_off(season: CurrentSeason, kind: KindName, id: Id):
    """Team results with a player on and off the court. MIN is the season total.

    `rank` is the place of the difference among all who are on the court enough for one team."""
    def load():
        rows = on_off_pairs(season.rows("player_on_off"))
        games = {t["TEAM_ID"]: t["GP"] for t in season.table("calc_team")}
        counts = [p["net_difference"] is not None and plays_enough(p["on"], games.get(p["team_id"], 0)) for p in rows]
        values = sorted(p["net_difference"] for p, count in zip(rows, counts, strict=True) if count)
        places = [place("net_difference", p["net_difference"], values, count)
                  for p, count in zip(rows, counts, strict=True)]
        return [{**p, "rank": found["rank"], "of": found["of"]} for p, found in zip(rows, places, strict=True)]
    key = "team_id" if kind == "teams" else "player_id"
    return season.answer(rows=[p for p in season.cached("pairs", "player_on_off", load) if p[key] == id])


def on_off_pairs(sides: list[dict]) -> list[dict]:
    """One row per player and team, with both sides together. Most minutes first."""
    pairs: dict[tuple, dict] = {}
    for r in sides:
        pair = pairs.setdefault((r["TEAM_ID"], r["VS_PLAYER_ID"]), {
            "team_id": r["TEAM_ID"], "team": r["TEAM_ABBREVIATION"], "player_id": r["VS_PLAYER_ID"],
            # NBA.com writes "Last, First" here.
            "name": " ".join(reversed((r["VS_PLAYER_NAME"] or "").split(", ", 1))), "on": None, "off": None})
        pair[r["COURT_STATUS"].lower()] = {c: r[c] for c in ("GP", "MIN", "OFF_RATING", "DEF_RATING", "NET_RATING")}
    rows = list(pairs.values())
    for p in rows:
        ratings = [(p[side] or {}).get("NET_RATING") for side in ("on", "off")]
        p["net_difference"] = None if None in ratings else round(ratings[0] - ratings[1], 1)
    return sorted(rows, key=lambda p: -((p["on"] or {}).get("MIN") or 0))


UNAVAILABLE = ["Out", "Doubtful", "Questionable", "Probable"]  # and "Available", who can play


def same_name(name: str) -> str:
    """The injury report leaves out accents and some dots, and is not consistent about "Jr."."""
    return " ".join(w for w in plain(name).split() if w not in ("jr", "sr", "ii", "iii", "iv"))


@app.get("/api/teams/{id}/injuries")
def injured(season: CurrentSeason, id: Id):
    """Injured and ill players in the team's latest injury report, those who are surely out first.
    `updated` is the time of the report, or null when there is none."""
    updated, rows = hurt(season, id)
    return season.answer(updated=updated, rows=rows)


def hurt(season: Season, id: int, only_hurt=True) -> tuple[str | None, list[dict]]:
    """The injury report of a team. Without `only_hurt` also those who rest or are away for other reasons."""
    updated, listed = injuries.of_team(season.con, season.season, id)
    minutes = {p["PLAYER_ID"]: p["MIN"] for p in season.whole.table("calc_player")}
    names = {}
    for p in sorted(season.whole.table("players"), key=lambda p: p["TEAM_ID"] == id):  # the team's own players win
        names[same_name(full_name(p))] = {"id": p["PERSON_ID"], "name": full_name(p),
                                          "position": position_of(season, p["PERSON_ID"], p["POSITION"])}
    rows = [{**names.get(same_name(p["PLAYER_NAME"]), {"id": None, "name": p["PLAYER_NAME"], "position": None}),
             "status": p["STATUS"], "injury": p["REASON"] or None}
            for p in listed if (p["KIND"] == "Injury/Illness" or not only_hurt) and p["STATUS"] in UNAVAILABLE]
    rows.sort(key=lambda p: (UNAVAILABLE.index(p["status"]), -(minutes.get(p["id"]) or 0), p["name"]))
    return updated, rows


def ids_in(lineup: dict) -> list[int]:
    return [int(p) for p in lineup["GROUP_ID"].split("-") if p]


@app.get("/api/teams/{id}/lineups")
def lineups(season: CurrentSeason, id: Id, min_minutes: Annotated[int, Query(ge=0, le=5000)] = 0,
            limit: Annotated[int, Query(ge=1, le=500)] = 50):
    """Five-man lineups, most used first. MIN is the season total, and PLAYERS go from guard to center."""
    guesses = {p["PLAYER_ID"]: p["BPM_POSITION"] for p in season.whole.table("calc_player")}
    track = {p["PLAYER_ID"]: p for p in season.whole.table("player_track_possessions")}
    fits = {(i := p["PERSON_ID"]): lineup.misfits(lineup.size(p, guesses.get(i)), lineup.ball(track.get(i)))
            for p in season.whole.table("players")}

    def five(r):
        ids, names = ids_in(r), r["GROUP_NAME"].split(" - ")
        if len(ids) != len(names):
            return [{"id": None, "name": n} for n in names]  # not known who is who
        name = dict(zip(ids, names, strict=True))
        return [{"id": i, "name": name[i]} for i in (lineup.line_up(ids, fits) if len(ids) == 5 else ids)]

    advanced = {r["GROUP_ID"]: r for r in season.rows("lineups_advanced", "AND TEAM_ID = ?", (id,))}
    rows = [{**r, **{c: v for c, v in advanced.get(r["GROUP_ID"], {}).items() if c not in r},
             "PLAYERS": five(r)}
            for r in season.rows("lineups_base", "AND TEAM_ID = ?", (id,)) if (r["MIN"] or 0) >= min_minutes]
    rows.sort(key=lambda r: r["MIN"] or 0, reverse=True)
    return season.answer(total=len(rows), rows=rows[:limit])
