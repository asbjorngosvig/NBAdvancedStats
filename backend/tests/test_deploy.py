import importlib.util
import io
import json
import subprocess
from pathlib import Path
from types import SimpleNamespace

import pytest

spec = importlib.util.spec_from_file_location("deploy", Path(__file__).parents[2] / "deploy" / "deploy.py")
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)


def git(folder, *command):
    return subprocess.run(["git", "-c", "user.name=Test", "-c", "user.email=test@example.com", *command], cwd=folder,
                          check=True, text=True, capture_output=True).stdout.strip()


@pytest.fixture
def server(tmp_path, monkeypatch):
    """A real repository and its clone on the server, with a pretended Docker that knows the version of each image."""
    github, clone = tmp_path / "github", tmp_path / "server"
    github.mkdir()
    git(github, "init", "-q", "-b", "main")

    def commit(version):
        (github / "version").write_text(version)
        git(github, "add", ".")
        git(github, "commit", "-q", "-m", version)
        return git(github, "rev-parse", "HEAD")
    first = commit("one")
    git(tmp_path, "clone", "-q", str(github), str(clone))
    s = SimpleNamespace(commit=commit, first=first, tested=set(), running="one",
                        images={i: "one" for i in deploy.IMAGES}, broken={}, starts=0,
                        clone=clone, head=lambda: git(clone, "rev-parse", "HEAD"))

    def docker(*command, check=True):
        version, ok = (clone / "version").read_text(), True
        if command[:2] == ("compose", "build"):
            ok = s.broken.get(version) != "build"
            if ok:
                s.images |= {i: version for i in deploy.IMAGES}
        elif command[:2] == ("compose", "up"):
            s.running, s.starts = s.images[deploy.IMAGES[0]], s.starts + 1
            ok = s.broken.get(s.running) != "start"
        elif command[0] == "tag":
            s.images[command[2]] = s.images[command[1]]
        elif command[:2] == ("image", "inspect"):
            ok = command[-1] in s.images
        if check and not ok:
            raise subprocess.CalledProcessError(1, command)
        return ok
    monkeypatch.setattr(deploy, "REPO", clone)
    monkeypatch.setattr(deploy, "docker", docker)
    monkeypatch.setattr(deploy, "tests_passed", lambda c: c in s.tested)
    return s


def test_only_a_tested_version_goes_online_and_only_once(server):
    new = server.commit("two")
    assert deploy.deploy() == 0
    assert (server.running, server.head()) == ("one", server.first)
    server.tested.add(new)
    assert deploy.deploy() == 0
    assert (server.running, server.head()) == ("two", new)
    deploy.deploy()
    assert server.starts == 1


@pytest.mark.parametrize("problem", ["build", "start"])
def test_a_version_that_does_not_work_is_taken_back_and_not_tried_again(server, problem, capsys):
    server.broken["two"] = problem
    server.tested.add(server.commit("two"))
    assert deploy.deploy() == 1
    assert (server.running, server.head()) == ("one", server.first)
    assert set(server.images.values()) == {"one"}
    assert "FAILED" in capsys.readouterr().out
    starts = server.starts
    assert deploy.deploy() == 0  # waits
    assert server.starts == starts
    server.tested.add(server.commit("three"))  # the repaired one
    assert deploy.deploy() == 0
    assert server.running == "three"


@pytest.mark.parametrize("problem, tried", [("build", True), ("start", False)])
def test_only_a_failed_build_is_tried_again_later(server, monkeypatch, problem, tried):
    server.broken["two"] = problem
    server.tested.add(server.commit("two"))
    deploy.deploy()
    server.broken.clear()
    monkeypatch.setattr(deploy, "RETRY", -1)
    deploy.deploy()
    assert server.running == ("two" if tried else "one")


@pytest.mark.parametrize("problem", [KeyboardInterrupt(), subprocess.CalledProcessError(1, "docker"),
                                     subprocess.TimeoutExpired("docker", 1)])
def test_going_back_is_finished_by_the_next_run(server, monkeypatch, problem):
    server.broken["two"] = "start"
    server.tested.add(server.commit("two"))
    start, calls = deploy.start, []

    def second_fails():
        calls.append(1)
        if len(calls) == 2:
            raise problem
        start()
    monkeypatch.setattr(deploy, "start", second_fails)
    if isinstance(problem, KeyboardInterrupt):
        with pytest.raises(KeyboardInterrupt):
            deploy.deploy()
    else:
        assert deploy.deploy() == 1
    assert server.running == "two"
    deploy.deploy()
    assert (server.running, server.head()) == ("one", server.first)
    starts = server.starts
    assert deploy.deploy() == 0
    assert server.starts == starts


def test_without_github_nothing_changes(server, capsys):
    server.commit("two")
    (server.clone.parent / "github").rename(server.clone.parent / "gone")
    assert deploy.deploy(now=True) == 1
    assert (server.running, server.head()) == ("one", server.first)
    assert "did not answer" in capsys.readouterr().out


def test_goes_back_to_the_latest_that_worked(server):
    server.tested.add(two := server.commit("two"))
    deploy.deploy()
    server.broken["three"] = "start"
    server.tested.add(server.commit("three"))
    assert deploy.deploy() == 1
    assert (server.running, server.head()) == ("two", two)


def test_an_interrupted_deployment_is_done_again(server, monkeypatch):
    server.tested.add(new := server.commit("two"))

    def stopped():
        raise KeyboardInterrupt
    with monkeypatch.context() as m:
        m.setattr(deploy, "start", stopped)
        with pytest.raises(KeyboardInterrupt):
            deploy.deploy()
    assert (server.running, server.head()) == ("one", new)
    server.broken["two"] = "start"
    assert deploy.deploy() == 1  # and still knows what worked before
    assert (server.running, server.head()) == ("one", server.first)
    del server.broken["two"]
    assert deploy.deploy(now=True) == 0
    assert server.running == "two"


def test_now_does_not_wait_for_the_tests(server):
    server.commit("two")
    assert deploy.deploy(now=True) == 0
    assert server.running == "two"


@pytest.mark.parametrize("answer, passed", [
    ([{"head_sha": "abc", "conclusion": "success"}], True),
    ([{"head_sha": "abc", "conclusion": "success"}, {"head_sha": "abc", "conclusion": "failure"}], True),
    ([{"head_sha": "abc", "conclusion": None}, {"head_sha": "abc", "conclusion": "success"}], False),
    ([{"head_sha": "abc", "conclusion": "failure"}], False),
    ([{"head_sha": "other", "conclusion": "success"}], False),
    ([], False),
    ("rate limit", False),
    ("broken", False),
    ("offline", False),
])
def test_what_github_says(answer, passed):
    def opened(address, timeout):
        assert address.endswith("head_sha=abc")
        if answer == "offline":
            raise OSError("no connection")
        texts = {"rate limit": '{"message": "API rate limit exceeded"}', "broken": "<html>"}
        return io.StringIO(texts[answer] if isinstance(answer, str) else json.dumps({"workflow_runs": answer}))
    assert deploy.tests_passed("abc", opened) is passed
