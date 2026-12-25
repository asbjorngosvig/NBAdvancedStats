"""NBA.com access through nba_api. The rest of the app only sees Table objects,
so another provider can replace this module."""
import inspect
import re
import time
from dataclasses import dataclass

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


def parse_schedule(payload: dict) -> Table:
    """One row per game. Scores are left out until a game is final, because this source has no live scores."""
    rows = []
    for g in (g for day in payload["leagueSchedule"]["gameDates"] for g in day["games"]):
        # One game with an empty field must not keep out all the others.
        status, text = GAME_STATUS.get(g["gameStatus"], "scheduled"), (g["gameStatusText"] or "").strip()
        postponed = g["postponedStatus"] not in ("N", "", None)
        row = {
            "GAME_ID": g["gameId"], "GAME_TYPE": GAME_TYPES.get(g["gameId"][:3], "Other"),
            "GAME_DATE": g["gameDateEst"][:10],
            "START_UTC": None if text.upper() in ("TBD", "") else g["gameDateTimeUTC"],
            "STATUS": "postponed" if postponed and status == "scheduled" else status, "STATUS_TEXT": text,
            "WEEK": g["weekNumber"], "LABEL": g["gameLabel"] or None, "SUB_LABEL": g["gameSubLabel"] or None,
            "SERIES_TEXT": g["seriesText"] or None, "IF_NECESSARY": int(str(g["ifNecessary"]).lower() == "true"),
            "ARENA": g["arenaName"] or None, "ARENA_CITY": g["arenaCity"] or None,
            "ARENA_STATE": g["arenaState"] or None, "NEUTRAL": int(bool(g["isNeutral"])),
            "NATIONAL_TV": ", ".join(dict.fromkeys(
                b["broadcasterDisplay"] for kind in ("nationalBroadcasters", "nationalOttBroadcasters")
                for b in (g["broadcasters"] or {}).get(kind) or [])) or None}
        for side in ("HOME", "AWAY"):
            t = g[f"{side.lower()}Team"]
            known = bool(t["teamId"])  # playoff games are listed before the teams are known
            row |= {f"{side}_TEAM_ID": t["teamId"] or None, f"{side}_TEAM_ABBREVIATION": t["teamTricode"] or None,
                    f"{side}_TEAM_NAME": f"{t['teamCity'] or ''} {t['teamName'] or ''}".strip() or None,
                    f"{side}_WINS": t["wins"] if known else None, f"{side}_LOSSES": t["losses"] if known else None,
                    f"{side}_SCORE": t["score"] if status == "final" else None}
        rows.append(row)
    return Table(list(rows[0]) if rows else [], [list(r.values()) for r in rows])


def parse(payload: dict, result_set: str | None = None) -> Table:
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
        kwargs = dict(params, season=season)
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
