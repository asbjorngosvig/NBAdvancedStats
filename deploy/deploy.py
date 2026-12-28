#!/usr/bin/env python3
"""Puts the newest main online on the server, when its tests on GitHub have passed. cron runs it every five minutes:

deploy/deploy.py         does nothing if the newest main is online, still being tested, or did not work before
deploy/deploy.py --now   without waiting for the tests, and also if it did not work before

If the new version does not build or start, the one before it comes back. It uses the server's own Python.
"""
import argparse
import json
import subprocess
import sys
import urllib.request
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
IMAGES = ["thestatsmerchant-api", "thestatsmerchant-web"]
RUNS = ("https://api.github.com/repos/asbjorngosvig/TheStatsMerchant/actions/workflows/ci.yml/runs"
        "?branch=main&event=push&head_sha=")


def say(text: str):
    print(f"{datetime.now():%Y-%m-%d %H:%M:%S} {text}", flush=True)


def git(*command) -> str:
    return subprocess.run(["git", *command], cwd=REPO, check=True, text=True, capture_output=True).stdout.strip()


def docker(*command, check=True) -> bool:
    return subprocess.run(["docker", *command], cwd=REPO / "deploy", check=check).returncode == 0


def tests_passed(commit: str, opened=urllib.request.urlopen) -> bool:
    """False also while they run, and when GitHub does not answer. Then the next run asks again."""
    try:
        with opened(RUNS + commit, timeout=20) as answer:
            runs = json.load(answer)["workflow_runs"]
    except (OSError, ValueError, KeyError) as e:
        say(f"GitHub did not say whether {commit[:7]} is tested: {e}")
        return False
    # The first one is the latest, if the tests were run again.
    return bool(runs) and runs[0]["head_sha"] == commit and runs[0]["conclusion"] == "success"


def start():
    docker("compose", "up", "-d", "--wait", "--wait-timeout", "120")


def deploy(now=False) -> int:
    git("fetch", "--quiet", "origin", "main")
    new = git("rev-parse", "origin/main")
    # Kept in .git: written when a version works, so an interrupted deployment is done again.
    online, failed = (REPO / ".git" / name for name in ("deployed", "deploy-failed"))
    if not online.exists():  # the first time, it is what was started by hand
        online.write_text(git("rev-parse", "HEAD"))
    old = online.read_text().strip()
    if not now and (new == old or failed.exists() and failed.read_text().strip() == new
                    or not tests_passed(new)):
        return 0
    say(f"Putting {new[:7]} online: {git('log', '-1', '--format=%s', new)}")
    for image in IMAGES:  # the first time, what runs now is what to go back to
        if not docker("image", "inspect", "--format", "found", f"{image}:online", check=False):
            docker("tag", image, f"{image}:online")
    try:
        git("reset", "--quiet", "--keep", new)
        docker("compose", "build", "--quiet")
        start()
    except subprocess.CalledProcessError as e:
        say(f"FAILED, going back to {old[:7]}: {e} {e.stderr or ''}")
        failed.write_text(new)
        git("reset", "--quiet", "--keep", old)
        for image in IMAGES:
            docker("tag", f"{image}:online", image)
        start()
        return 1
    for image in IMAGES:
        docker("tag", image, f"{image}:online")
    online.write_text(new)
    failed.unlink(missing_ok=True)
    docker("image", "prune", "-f", "--filter", "label=thestatsmerchant", check=False)  # not those of other websites
    say(f"{new[:7]} is online")
    return 0


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--now", action="store_true")
    a = p.parse_args(argv)
    import fcntl  # not on Windows, where only the tests run
    with (REPO / ".git" / "deploy-lock").open("w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            if a.now:
                say("Another deployment is running")
            return int(a.now)
        return deploy(a.now)


if __name__ == "__main__":
    sys.exit(main())
