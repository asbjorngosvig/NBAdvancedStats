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
