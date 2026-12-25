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


def parse(payload: dict, result_set: str | None = None) -> Table:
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
