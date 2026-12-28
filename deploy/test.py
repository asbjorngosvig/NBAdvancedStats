"""Starts the containers with a made-up league and checks what a server needs of them:  python check.py containers

Everything it makes has a name of its own and is removed again, so it can run beside the real website."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).parent
NAME = "thestatsmerchant-test"
PORT = os.environ.get("TEST_PORT", "8097")
ENV = {**os.environ, "SHARED_NETWORK": NAME, "DATA_VOLUME": NAME, "IMAGE": NAME, "TEST_PORT": PORT}
COMPOSE = ["docker", "compose", "-p", NAME, "-f", str(HERE / "compose.yml"), "-f", str(HERE / "compose.test.yml")]
PREPARE = "import sys; sys.path[:0] = ['/app', '/repo/backend/tests']; from nbastats import db; con = db.connect(); "


def run(*command, **options):
    return subprocess.run(command, env=ENV, text=True, encoding="utf-8", **{"check": True, **options})


def job(code: str):
    run(*COMPOSE, "run", "--rm", "-T", "job", "python", "-c", PREPARE + code)


def get(path: str):
    """Status, headers and text of an address."""
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{PORT}{path}", timeout=20) as r:
            return r.status, r.headers, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read().decode()


def check(what: str, ok):
    print(f"{'ok  ' if ok else 'FAIL'} {what}", flush=True)
    if not ok:
        check.failed.append(what)


check.failed = []


def website():
    status, headers, page = get("/")
    check("the front page", status == 200 and "<title>TheStatsMerchant</title>" in page)
    check("pages are asked for again, so a new version shows at once", headers["Cache-Control"] == "no-cache")
    check("browsers don't guess types", headers["X-Content-Type-Options"] == "nosniff")
    check("the address of a page", get("/players/101?season=2025-26")[::2] == (200, page))
    script = page.split('src="/assets/')[1].split('"')[0]
    status, headers, _ = get(f"/assets/{script}")
    check("scripts are kept", status == 200 and "immutable" in headers["Cache-Control"])
    status, headers, _ = get("/assets/old.js")
    check("a missing script is not a page, and not kept", status == 404 and headers["Cache-Control"] == "no-store")
    check("a missing photo is not a page", get("/photos/0.webp")[0] == 404)
    check("a logo", "<svg" in get("/logos/BOS.svg")[2])


def api():
    def status():
        return json.loads(get("/api/status")[2])
    before = status()
    check("the API has the made-up league", before["seasons"][0]["season"] == "2026-27")
    status_code, headers, _ = get("/api/nothing/at/all/here")
    check("an unknown address of the API is not a page", status_code == 404 and "json" in headers["Content-Type"])
    job("db.set_status(con, 'team_games', '2026-27', 'Regular Season', 1, 1); "
        "con.execute(\"UPDATE dataset_status SET updated_at = '2099-01-01T00:00:00+00:00'\"); con.commit()")
    check("what a job saves shows without a restart",
          "2099" in json.dumps(status()) and "2099" not in json.dumps(before))
    user = run(*COMPOSE, "exec", "-T", "api", "id", "-u", capture_output=True).stdout.strip()
    check("the API is not root", user == "10001")
    run(*COMPOSE, "stop", "api")
    check("pages work without the API", get("/")[0] == 200)
    check("and the API says that it is gone", get("/api/status")[0] in (502, 503, 504))


def shared_caddy():
    """The part for the Caddy in front, with the shared settings it expects there."""
    with tempfile.TemporaryDirectory() as folder:
        config = "(common) {\n\tencode zstd gzip\n}\n" + (HERE / "site.caddy").read_text(encoding="utf-8")
        found = run("docker", "run", "--rm", "-i", "caddy:2", "caddy", "adapt", "--config", "-",
                    "--adapter", "caddyfile", input=config, capture_output=True, check=False, cwd=folder)
    check("the shared Caddy understands site.caddy",
          found.returncode == 0 and "thestatsmerchant-web:8080" in found.stdout)


def update_script():
    """With a pretended docker, so that nothing is downloaded."""
    if not shutil.which("flock"):
        print("skip update.sh: needs flock, which this computer does not have")
        return
    with tempfile.TemporaryDirectory() as folder:
        calls = Path(folder) / "calls"
        fake = Path(folder) / "docker"
        fake.write_text(f'#!/bin/sh\necho "$*" >> "{calls}"\ncase "$*" in *"$FAIL"*) exit 1;; esac\n')
        fake.chmod(0o755)
        lock = str(Path(folder) / "lock")

        def update(*options, fail="nothing", before=()):
            calls.write_text("")
            env = {**os.environ, "PATH": f"{folder}:{os.environ['PATH']}", "FAIL": fail, "LOCK": lock}
            code = subprocess.run([*before, str(HERE / "update.sh"), *options], env=env, capture_output=True).returncode
            return code, calls.read_text().splitlines()

        code, called = update("--force")
        check("update.sh downloads with its options, then checks", code == 0 and len(called) == 2
              and called[0].endswith("nbastats.update --force") and called[1].endswith("nbastats.validate"))
        code, called = update(fail="nbastats.update")
        check("a failed download is still checked, and reported", code == 1 and len(called) == 2)
        check("failed checks are reported", update(fail="nbastats.validate")[0] == 1)
        check("two updates never run at once", update(before=["flock", lock]) == (0, []))


def main() -> int:
    if subprocess.run(["docker", "info"], capture_output=True).returncode:
        print("Docker is not running")
        return 1
    down = [*COMPOSE, "--profile", "job", "down", "--volumes", "--remove-orphans", "--timeout", "2"]
    run(*down, check=False, capture_output=True)
    run("docker", "network", "create", "--internal", NAME, check=False, capture_output=True)
    try:
        shared_caddy()
        update_script()
        run(*COMPOSE, "build", "--quiet")
        job("import demo; demo.fill(con)")
        run(*COMPOSE, "up", "-d", "--wait", "--wait-timeout", "90")
        website()
        api()
    except BaseException:
        run(*COMPOSE, "logs", "--tail", "50", check=False)
        raise
    finally:
        run(*down, check=False, capture_output=True)
        run("docker", "network", "rm", NAME, check=False, capture_output=True)
    print("FAILED: " + ", ".join(check.failed) if check.failed else "The containers work")
    return bool(check.failed)


if __name__ == "__main__":
    sys.exit(main())
