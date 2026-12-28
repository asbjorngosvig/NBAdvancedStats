import importlib.util
import sqlite3
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace

import pytest

from nbastats import db

spec = importlib.util.spec_from_file_location("publish", Path(__file__).parents[2] / "deploy" / "publish.py")
publish = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publish)


@pytest.fixture
def runner(tmp_path, monkeypatch):
    """Instead of the jobs and the server. `fail` holds the parts that go wrong."""
    monkeypatch.setenv("NBA_DB", str(tmp_path / "nba.sqlite"))
    monkeypatch.setenv("DEPLOY_HOST", "someone@example.com")
    con = db.connect()  # stays open, so that the newest data is only in the -wal file
    con.execute("CREATE TABLE marker AS SELECT 7 AS n")
    con.commit()
    calls, fail, sent = [], set(), []

    def run(command, stdin=None, cwd=None):
        part = "send" if command[0] == "ssh" else command[2]
        calls.append((part, command))
        if stdin:
            (tmp_path / "sent").write_bytes(stdin.read())
            with closing(sqlite3.connect(tmp_path / "sent")) as copy:
                sent.append(copy.execute("SELECT n FROM marker").fetchone()[0])
        return SimpleNamespace(returncode=int(part in fail))
    yield SimpleNamespace(run=run, calls=calls, fail=fail, sent=sent, parts=lambda: [c[0] for c in calls])
    con.close()


def test_downloads_checks_and_sends(runner):
    assert publish.main(["--force"], runner.run) == 0
    assert runner.parts() == ["nbastats.update", "nbastats.validate", "send"]
    assert runner.calls[0][1][-1] == "--force" and "someone@example.com" in runner.calls[2][1]
    assert runner.sent == [7]


def test_only_sends(runner):
    assert publish.main(["--no-download"], runner.run) == 0
    assert runner.parts() == ["nbastats.validate", "send"]


def test_data_with_errors_is_not_sent(runner):
    runner.fail.add("nbastats.validate")
    assert publish.main([], runner.run) == 1
    assert "send" not in runner.parts()


def test_a_partly_failed_download_is_sent_but_reported(runner):
    runner.fail.add("nbastats.update")
    assert publish.main([], runner.run) == 1
    assert runner.sent == [7]


def test_a_server_that_refuses_is_reported(runner):
    runner.fail.add("send")
    assert publish.main([], runner.run) == 1


def test_without_a_server_nothing_is_done(runner, monkeypatch, tmp_path):
    monkeypatch.delenv("DEPLOY_HOST")
    monkeypatch.setattr(publish, "host", lambda: None)
    assert publish.main([], runner.run) == 1
    assert runner.calls == []


def test_the_server_is_read_from_the_file(monkeypatch, tmp_path):
    monkeypatch.delenv("DEPLOY_HOST", raising=False)
    assert publish.host(tmp_path) is None
    (tmp_path / ".env").write_text("# DEPLOY_HOST=no\nOTHER=1\nDEPLOY_HOST=a@b.example\n", encoding="utf-8")
    assert publish.host(tmp_path) == "a@b.example"
