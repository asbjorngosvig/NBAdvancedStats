"""NBA.com access through nba_api. The rest of the app only sees Table objects,
so another provider can replace this module."""
import inspect
import re
import time
from contextlib import suppress
from dataclasses import dataclass
from datetime import date

from nba_api.stats import endpoints


@dataclass
class Table:
    columns: list[str]
    rows: list[list]


class SourceError(Exception):
    pass


def clean_name(name: str) -> str:
    return re.sub(r"[^A-Z0-9]+", "_", str(name).upper().replace("%", "PCT")).strip("_")


GAME_TYPES = {"001": "Preseason", "002": "Regular Season", "003": "All-Star", "004": "Playoffs", "005": "PlayIn",
              "006": "NBA Cup Final"}
GAME_STATUS = {1: "scheduled", 2: "live", 3: "final"}


def parse_game(g: dict) -> dict:
    status, text = GAME_STATUS.get(g.get("gameStatus"), "scheduled"), (g.get("gameStatusText") or "").strip()
    postponed = g.get("postponedStatus") not in ("N", "", None)
    row = {
        "GAME_ID": g["gameId"], "GAME_TYPE": GAME_TYPES.get(g["gameId"][:3], "Other"),
        "GAME_DATE": date.fromisoformat(g["gameDateEst"][:10]).isoformat(),
        "START_UTC": None if text.upper() in ("TBD", "") else g.get("gameDateTimeUTC"),
        "STATUS": "postponed" if postponed and status == "scheduled" else status, "STATUS_TEXT": text,
        "WEEK": g.get("weekNumber"), "LABEL": g.get("gameLabel") or None, "SUB_LABEL": g.get("gameSubLabel") or None,
        "SERIES_TEXT": g.get("seriesText") or None, "IF_NECESSARY": int(str(g.get("ifNecessary")).lower() == "true"),
        "ARENA": g.get("arenaName") or None, "ARENA_CITY": g.get("arenaCity") or None,
        "ARENA_STATE": g.get("arenaState") or None, "NEUTRAL": int(bool(g.get("isNeutral"))),
        "NATIONAL_TV": ", ".join(dict.fromkeys(
            b["broadcasterDisplay"] for kind in ("nationalBroadcasters", "nationalOttBroadcasters")
            for b in (g.get("broadcasters") or {}).get(kind) or [] if b.get("broadcasterDisplay"))) or None}
    for side in ("HOME", "AWAY"):
        t = g.get(f"{side.lower()}Team") or {}
        known = bool(t.get("teamId"))  # playoff games are listed before the teams are known
        name = f"{t.get('teamCity') or ''} {t.get('teamName') or ''}".strip()
        row |= {f"{side}_TEAM_ID": t.get("teamId") or None, f"{side}_TEAM_ABBREVIATION": t.get("teamTricode") or None,
                f"{side}_TEAM_NAME": name or None,
                f"{side}_WINS": t.get("wins") if known else None, f"{side}_LOSSES": t.get("losses") if known else None,
                f"{side}_SCORE": t.get("score") if status == "final" else None}
    return row


def parse_schedule(payload: dict) -> Table:
    """One row per game. Scores are left out until a game is final, because this source has no live scores.

    A game without a number or date cannot be shown anywhere, and must not keep out all the others.
    """
    games, rows = [g for day in payload["leagueSchedule"]["gameDates"] for g in day["games"]], []
    for g in games:
        with suppress(KeyError, TypeError, ValueError):
            rows.append(parse_game(g))
    if games and not rows:
        raise SourceError("no game in the schedule could be read")
    if len(rows) < len(games):
        print(f"schedule: left out {len(games) - len(rows)} games without a number or date", flush=True)
    return Table(list(rows[0]) if rows else [], [list(r.values()) for r in rows])


def parse_scoreboard(payload: dict) -> Table:
    """The points of every team in every period of the finished games of a day. Overtimes are period 5 and up."""
    rows = []
    for g in payload["scoreboard"]["games"]:
        if GAME_STATUS.get(g.get("gameStatus")) == "final":
            rows += [[g["gameId"], t["teamId"], p["period"], p["score"]]
                     for t in (g["homeTeam"], g["awayTeam"]) for p in t.get("periods") or []]
    return Table(["GAME_ID", "TEAM_ID", "PERIOD", "PTS"], rows)


def parse(payload: dict, result_set: str | None = None) -> Table:
    if "scoreboard" in payload:
        return parse_scoreboard(payload)
    if "leagueSchedule" in payload:
        return parse_schedule(payload)
    sets = payload.get("resultSets", payload.get("resultSet"))
    if isinstance(sets, dict):
        sets = [sets]
    if not sets:
        raise SourceError("response has no result sets")
    rs = sets[0] if result_set is None else next((s for s in sets if s["name"] == result_set), None)
    if rs is None:
        raise SourceError(f"result set {result_set} missing, got {[s['name'] for s in sets]}")
    headers = rs["headers"]
    if headers and isinstance(headers[0], dict):  # shot zones: a zone row above the column row
        top, bottom = headers
        skip, span = top["columnsToSkip"], top["columnSpan"]
        names = list(bottom["columnNames"])
        for i in range(skip, len(names)):
            names[i] = f"{top['columnNames'][(i - skip) // span]} {names[i]}"
        headers = names
    return Table([clean_name(h) for h in headers], rs["rowSet"])


class NbaSource:
    def __init__(self, delay: float = 1.0, timeout: int = 30, attempts: int = 3):
        self.delay, self.timeout, self.attempts = delay, timeout, attempts
        self._cache: tuple | None = None  # last response; on/off reads two sets from one request

    def fetch(self, endpoint: str, params: dict, season: str, season_type: str,
              result_set: str | None = None) -> Table:
        cls = getattr(endpoints, endpoint)
        accepted = inspect.signature(cls.__init__).parameters
        kwargs = dict(params, season=season) if "season" in accepted else dict(params)
        for name in ("season_type_all_star", "season_type"):
            if name in accepted:
                kwargs[name] = season_type
        key = (endpoint, tuple(sorted(kwargs.items())))
        if self._cache and self._cache[0] == key:
            return parse(self._cache[1], result_set)
        error = None
        for attempt in range(self.attempts):
            time.sleep(self.delay if attempt == 0 else 10 * attempt)
            try:
                payload = cls(**kwargs, timeout=self.timeout).get_dict()
                table = parse(payload, result_set)
                self._cache = (key, payload)
                return table
            except Exception as e:  # network errors, HTML error pages, malformed JSON
                error = e
        raise SourceError(f"{type(error).__name__}: {error}")
