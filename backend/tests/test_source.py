import ast
import inspect
from pathlib import Path

import pytest
from nba_api.stats import endpoints

import nbastats
from nbastats import source
from nbastats.datasets import build_catalog
from nbastats.source import NbaSource, SourceError, clean_name, parse

PAYLOAD = {"resultSets": [{"name": "A", "headers": ["TEAM_ID", "W%"], "rowSet": [[1, 0.5]]},
                          {"name": "B", "headers": ["TEAM_ID"], "rowSet": [[2]]}]}


@pytest.fixture
def api(monkeypatch):
    """Replaces the NBA endpoints. `api.answers` is consumed one per request; the last one repeats."""
    class Api:
        answers, calls, sleeps = [PAYLOAD], [], []

    class Endpoint:
        def __init__(self, team_id=0, season=None, season_type_all_star=None, timeout=None):
            Api.calls.append((team_id, season, season_type_all_star, timeout))
            self.answer = Api.answers.pop(0) if len(Api.answers) > 1 else Api.answers[0]
            if isinstance(self.answer, Exception):
                raise self.answer

        def get_dict(self):
            return self.answer
    Api.answers, Api.calls, Api.sleeps = [PAYLOAD], [], []
    monkeypatch.setattr(source.endpoints, "Fake", Endpoint, raising=False)
    monkeypatch.setattr(source.time, "sleep", Api.sleeps.append)
    return Api


def fetch(src, result_set=None, **params):
    return src.fetch("Fake", params, "2026-27", "Playoffs", result_set)


def test_passes_season_and_waits_before_each_request(api):
    t = fetch(NbaSource(delay=1.5, timeout=9), team_id=7)
    assert (t.columns, t.rows) == (["TEAM_ID", "WPCT"], [[1, 0.5]])
    assert api.calls == [(7, "2026-27", "Playoffs", 9)] and api.sleeps == [1.5]


def test_two_result_sets_need_one_request(api):
    src = NbaSource()
    assert fetch(src, "A", team_id=1).rows == [[1, 0.5]]
    assert fetch(src, "B", team_id=1).rows == [[2]]
    assert len(api.calls) == 1
    fetch(src, "B", team_id=2)
    assert len(api.calls) == 2


def test_retries_with_longer_waits(api):
    api.answers = [TimeoutError("slow"), ValueError("not json"), PAYLOAD]
    assert fetch(NbaSource(delay=1)).rows == [[1, 0.5]]
    assert api.sleeps == [1, 10, 20]


def test_gives_up_after_all_attempts(api):
    api.answers = [TimeoutError("slow")]
    with pytest.raises(SourceError, match="TimeoutError: slow"):
        fetch(NbaSource(attempts=2))
    assert len(api.calls) == 2


@pytest.mark.parametrize("payload, name", [({}, None), ({"resultSets": []}, None), (PAYLOAD, "missing")])
def test_parse_rejects_unusable_responses(payload, name):
    with pytest.raises(SourceError):
        parse(payload, name)


def side(team_id=1, **changes):
    return dict(teamId=team_id, teamName="Celtics", teamCity="Boston", teamTricode="BOS", wins=22, losses=8,
                score=0) | changes


def game(**changes):
    return dict(gameId="0022600011", gameStatus=1, gameStatusText="2:30 pm ET", gameDateEst="2026-12-25T00:00:00Z",
                gameDateTimeUTC="2026-12-25T19:30:00Z", weekNumber=10, gameLabel="", gameSubLabel="", seriesText="",
                ifNecessary="false", arenaName="TD Garden", arenaCity="Boston", arenaState="MA", postponedStatus="N",
                isNeutral=False, homeTeam=side(1), awayTeam=side(2, teamTricode="MIA"),
                broadcasters={"nationalBroadcasters": [{"broadcasterDisplay": "ABC"}, {"broadcasterDisplay": "ESPN"}],
                              "nationalOttBroadcasters": [{"broadcasterDisplay": "ESPN"}]}) | changes


def schedule_of(*games):
    table = parse({"leagueSchedule": {"gameDates": [{"games": [g]} for g in games]}})
    return [dict(zip(table.columns, r, strict=True)) for r in table.rows]


def test_scoreboard_has_the_points_of_every_period_of_finished_games():
    def periods(*points):
        return [{"period": i, "periodType": "REGULAR", "score": p} for i, p in enumerate(points, 1)]
    table = parse({"scoreboard": {"games": [
        game(gameStatus=3, homeTeam=side(1, periods=periods(30, 20)), awayTeam=side(2, periods=periods(25, 27))),
        game(gameId="live", gameStatus=2, homeTeam=side(3, periods=periods(9)), awayTeam=side(4)),
        game(gameId="none", gameStatus=3)]}})
    assert table.columns == ["GAME_ID", "TEAM_ID", "PERIOD", "PTS"]
    assert table.rows == [["0022600011", 1, 1, 30], ["0022600011", 1, 2, 20],
                          ["0022600011", 2, 1, 25], ["0022600011", 2, 2, 27]]


def test_schedule_game():
    g, = schedule_of(game())
    assert (g["GAME_TYPE"], g["GAME_DATE"], g["START_UTC"], g["STATUS"]) == (
        "Regular Season", "2026-12-25", "2026-12-25T19:30:00Z", "scheduled")
    assert (g["HOME_TEAM_NAME"], g["AWAY_TEAM_ID"], g["HOME_WINS"], g["NATIONAL_TV"]) == (
        "Boston Celtics", 2, 22, "ABC, ESPN")
    assert g["HOME_SCORE"] is None and g["LABEL"] is None and g["IF_NECESSARY"] == 0


def test_schedule_scores_only_count_when_final():
    final, live = schedule_of(
        game(gameStatus=3, gameStatusText="Final/OT ", homeTeam=side(score=110), awayTeam=side(2, score=108)),
        game(gameStatus=2, gameStatusText="1st Qtr    "))
    assert (final["STATUS"], final["STATUS_TEXT"], final["HOME_SCORE"], final["AWAY_SCORE"]) == (
        "final", "Final/OT", 110, 108)
    assert (live["STATUS"], live["STATUS_TEXT"], live["HOME_SCORE"]) == ("live", "1st Qtr", None)


def test_schedule_with_unknown_teams_times_and_postponed_games():
    unknown = side(0, teamName=None, teamCity=None, teamTricode=None, wins=0, losses=0)
    playoff, postponed = schedule_of(
        game(gameId="0042600101", gameStatusText="TBD", ifNecessary="true", homeTeam=unknown, broadcasters={}),
        game(postponedStatus="P", gameStatusText="PPD"))
    assert (playoff["GAME_TYPE"], playoff["START_UTC"], playoff["IF_NECESSARY"]) == ("Playoffs", None, 1)
    assert [playoff[f"HOME_{c}"] for c in ("TEAM_ID", "TEAM_NAME", "WINS")] == [None] * 3
    assert playoff["NATIONAL_TV"] is None
    assert postponed["STATUS"] == "postponed"


def test_one_odd_game_does_not_keep_out_the_others():
    odd, final = schedule_of(
        game(gameStatus=9, gameStatusText=None, isNeutral=None, broadcasters=None, weekNumber=None),
        game(gameId="0062600001", broadcasters={"nationalBroadcasters": None}))
    assert (odd["STATUS"], odd["START_UTC"], odd["NEUTRAL"], odd["NATIONAL_TV"]) == ("scheduled", None, 0, None)
    assert final["GAME_TYPE"] == "NBA Cup Final"


@pytest.mark.parametrize("field", ["gameId", "gameDateEst", "homeTeam", "awayTeam", "broadcasters", "gameStatusText"])
@pytest.mark.parametrize("missing", [True, False])
def test_an_empty_or_missing_field_only_affects_its_own_game(field, missing, capsys):
    odd = game(gameId="0022600099") | {field: None}
    if missing:
        del odd[field]
    games = {g["GAME_ID"]: g for g in schedule_of(odd, game())}
    assert games["0022600011"]["HOME_TEAM_NAME"] == "Boston Celtics"
    # Without a number or date it cannot be shown. Otherwise the rest of the game is kept.
    unusable = field in ("gameId", "gameDateEst")
    assert ("0022600099" in games) != unusable
    assert ("left out 1 games" in capsys.readouterr().out) == unusable


def test_a_schedule_where_no_game_can_be_read_is_an_error():
    with pytest.raises(SourceError):
        schedule_of(game(gameId=None), game(gameDateEst="soon"))


def test_empty_schedule():
    assert schedule_of() == []


def test_clean_name():
    assert clean_name("Less Than 5 ft. FG%") == "LESS_THAN_5_FT_FGPCT"


@pytest.mark.parametrize("name", sorted({d.endpoint for d in build_catalog([1])}))
def test_nba_api_accepts_every_catalog_parameter(name):
    accepted = inspect.signature(getattr(endpoints, name).__init__).parameters
    assert "season" in accepted
    for d in build_catalog([1]):
        if d.endpoint == name:
            assert set(d.params) <= set(accepted), d.key


def test_only_source_uses_nba_api():
    for path in Path(nbastats.__file__).parent.rglob("*.py"):
        names = {n for node in ast.walk(ast.parse(path.read_text(encoding="utf8")))
                 for n in ([a.name for a in node.names] if isinstance(node, ast.Import)
                           else [node.module or ""] if isinstance(node, ast.ImportFrom) else [])}
        assert path.name == "source.py" or not any(n.startswith("nba_api") for n in names), path
