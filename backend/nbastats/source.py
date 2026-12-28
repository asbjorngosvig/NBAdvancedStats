"""NBA.com access through nba_api. The rest of the app only sees Table objects,
so another provider can replace this module."""
import inspect
import io
import re
import time
from contextlib import suppress
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import requests
from nba_api.stats import endpoints
from pypdf import PdfReader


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


INJURY_REPORT = "https://ak-static.cms.nba.com/referee/injury/Injury-Report_{:%Y-%m-%d_%I_%M%p}.pdf"
INJURY_COLUMNS = {"Date": "date", "Time": "time", "Matchup": "matchup", "Team": "team", "Player": "player",
                  "Current": "status", "Reason": "reason"}


def pdf_words(content: bytes) -> list[list[tuple[float, float, str]]]:
    """The words of every page in reading order, with their distance from the left and the bottom."""
    pages = []
    for page in PdfReader(io.BytesIO(content)).pages:
        words = []

        def visit(text, matrix, position, font, size, words=words):
            if text.strip():
                words.append((position[4] * matrix[0] + matrix[4], position[5] * matrix[3] + matrix[5], text.strip()))
        page.extract_text(visitor_text=visit)
        pages.append(words)
    return pages


def joined(words: list[str]) -> str:
    """'Gilgeous- Alexander' and 'ACL/ MCL' are one word that was divided."""
    return re.sub(r"(?<=\w)([-/]) (?=\w)", r"\1", " ".join(words))


def parse_injury_report(pages: list[list[tuple[float, float, str]]]) -> Table:
    """One row per player. A team that has not sent in its list yet has one row without a player, and with a reason.
    A game where a team is missing, because nobody on it is injured, has at least one row, also without any teams.
    A cell has several words and lines, and a list can go on on the next page."""
    head_y = next((y for x, y, word in pages[0] if word == "Matchup"), None) if pages else None
    head = [(x, word) for x, y, word in pages[0] if y == head_y] if head_y is not None else []
    starts = {}
    for i, (x, word) in enumerate(head):  # "Game Date" and "Game Time" begin at "Game"
        if word in INJURY_COLUMNS:
            starts[INJURY_COLUMNS[word]] = head[i - 1][0] if word in ("Date", "Time") else x
    if len(starts) != len(INJURY_COLUMNS):
        raise SourceError("the injury report does not have the usual columns")
    rows, day, team, player = [], None, None, None
    matchup, games = None, []
    before, before_y = None, 0.0
    for number, page in enumerate(pages):
        outside = {y for _, y, word in page if word in ("Report:", "Page")} | ({head_y} if number == 0 else set())
        for x, y, word in page:
            if y in outside:
                continue
            column = max((c for c in starts if starts[c] <= x + 3), key=starts.get, default="date")
            if column == "date":
                day = datetime.strptime(word, "%m/%d/%Y").date().isoformat()
            elif column == "matchup":
                matchup = word
                games.append((day, matchup))
            elif column == "team":
                if before != "team" or abs(y - before_y) > 18:  # farther than to the next line of the same cell
                    team, player = {"game": (day, matchup), "name": [], "note": [], "players": []}, None
                    rows.append(team)
                team["name"].append(word)
            elif column in ("player", "status", "reason"):
                if column == "player" and before != "player":
                    player = {"player": [], "status": [], "reason": []}
                    team["players"].append(player)
                (player[column] if player else team["note"]).append(word)
            before, before_y = column, y
    found = []
    for t in rows:
        about = [*t["game"], joined(t["name"])]
        for p in t["players"]:
            last, _, first = joined(p["player"]).partition(", ")
            kind, _, reason = joined(p["reason"]).partition(" - ")
            found.append([*about, f"{first} {last}".strip(), joined(p["status"]), kind, reason])
        if not t["players"]:
            found.append([*about, None, None, None, joined(t["note"]) or None])
    found += [[*game, None, None, None, None, None] for game in games if game not in [t["game"] for t in rows]]
    return Table(["GAME_DATE", "MATCHUP", "TEAM_NAME", "PLAYER_NAME", "STATUS", "KIND", "REASON"], found)


LINEUPS = "https://stats.nba.com/js/data/leaders/00_daily_lineups_{:%Y%m%d}.json"


def parse_lineups(payload: dict) -> Table:
    """The starters in the games of a day. The others are in the file without a position."""
    return Table(["GAME_ID", "TEAM_ID", "PLAYER_ID", "POSITION"], [
        [g["gameId"], g[side]["teamId"], p["personId"], p["position"]]
        for g in payload["games"] for side in ("homeTeam", "awayTeam") for p in g[side]["players"]
        if p.get("position") and p.get("lineupStatus") == "Confirmed"])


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


def scoreboard_time(text: str, now: datetime) -> datetime:
    """When a scoreboard was made. It is written as UTC, but is the time in New York."""
    written = datetime.fromisoformat(text[:19])
    for fold in (1, 0):  # one hour comes twice when summer time ends
        made = written.replace(tzinfo=ZoneInfo("America/New_York"), fold=fold).astimezone(UTC)
        if made <= now + timedelta(minutes=10):
            return made
    return min(written.replace(tzinfo=UTC), now)  # in case they correct it one day


def parse_live(payload: dict, now: datetime) -> Table:
    """The games of a day. A game without scores that make sense is left out."""
    made = scoreboard_time(payload["meta"]["time"], now).strftime("%Y-%m-%dT%H:%M:%SZ")
    rows = []
    for g in payload["scoreboard"]["games"]:
        home, away = (g.get(f"{side}Team") or {} for side in ("home", "away"))
        status = GAME_STATUS.get(g.get("gameStatus"))
        if not status or not all(type(t.get("score")) is int for t in (home, away)):
            continue
        reached = g.get("period") or 0
        rows.append([g["gameId"], status, (g.get("gameStatusText") or "").strip(), home["score"], away["score"],
                     *([p["score"] for p in t.get("periods") or [] if p["period"] <= reached] for t in (home, away)),
                     made])
    return Table(["GAME_ID", "STATUS", "STATUS_TEXT", "HOME_SCORE", "AWAY_SCORE", "HOME_PERIODS", "AWAY_PERIODS",
                  "UPDATED_AT"], rows)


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

    def scoreboard(self, day: date) -> Table:
        """The scores of a day, as they were a few minutes ago."""
        error = None
        for attempt in range(self.attempts):
            time.sleep(self.delay if attempt == 0 else 10 * attempt)
            try:
                answer = endpoints.ScoreboardV3(game_date=day.isoformat(), timeout=self.timeout)
                return parse_live(answer.get_dict(), datetime.now(UTC))
            except Exception as e:  # network errors, HTML error pages, or something else in it
                error = e
        raise SourceError(f"{type(error).__name__}: {error}")

    def injury_report(self, at: datetime) -> Table | None:
        """The report of a time in New York, which is a quarter of an hour. None if there isn't one."""
        return self._file(INJURY_REPORT.format(at), lambda answer: parse_injury_report(pdf_words(answer.content)))

    def starters(self, day: date) -> Table | None:
        """Everyone who started on a day. None if there is no file, but being refused is an error."""
        return self._file(LINEUPS.format(day), lambda answer: parse_lineups(answer.json()), missing=(404,))

    def _file(self, address: str, read, missing=(403, 404)) -> Table | None:
        """By default 403 is a missing file too, as the store with the injury reports answers that for unknown names."""
        error = None
        for attempt in range(self.attempts):
            time.sleep(self.delay if attempt == 0 else 10 * attempt)
            try:
                answer = requests.get(address, timeout=self.timeout, headers={
                    "User-Agent": "Mozilla/5.0", "Referer": "https://www.nba.com/"})
                if answer.status_code in missing:
                    return None
                answer.raise_for_status()
                return read(answer)
            except Exception as e:  # network errors, or a file with something else in it
                error = e
        raise SourceError(f"{type(error).__name__}: {error}")
