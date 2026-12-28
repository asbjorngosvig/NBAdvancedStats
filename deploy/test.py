"""Starts the containers with a made-up league and checks what a server needs of them:  python check.py containers

Everything it makes has a name of its own and is removed again, so it can run beside the real website."""
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from contextlib import closing
from pathlib import Path

import publish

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


def get(path: str, body: bytes | None = None, **headers):
    """Status, headers and text of an address. With a body it is sent there."""
    ask = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}", body, {k.replace("_", "-"): v
                                                                         for k, v in headers.items()})
    try:
        with urllib.request.urlopen(ask, timeout=20) as r:
            return r.status, r.headers, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read().decode()


def note(text: str):
    """On GitHub, failures are also notes, which can be read without signing in."""
    if os.environ.get("GITHUB_ACTIONS"):
        print("::error title=containers::" + text[-1500:].replace("%", "%25").replace("\n", "%0A"), flush=True)


def check(what: str, ok):
    print(f"{'ok  ' if ok else 'FAIL'} {what}", flush=True)
    if not ok:
        check.failed.append(what)
        note(what)


check.failed = []


def website():
    status, headers, page = get("/")
    origin = "https://thestatsmerchant.com"
    check("the front page", status == 200 and "<title>NBA Stats," in page and 'href="/players"' in page)
    check("the search and leader categories before scripts run",
          "Search for a player or team" in page and "Points per game" in page)
    check("pages are asked for again, so a new version shows at once", headers["Cache-Control"] == "no-cache")
    check("browsers don't guess types", headers["X-Content-Type-Options"] == "nosniff")
    for path in ("/players/101?season=2025-26", "/teams/1?view=scoring", "/games/00123", "/privacy"):
        code, _, html = get(path)
        check(path, code == 200 and 'src="/assets/' in html and 'rel="canonical"' not in html)
    code, headers, robots = get("/robots.txt")
    check("robots", code == 200 and "text/plain" in headers["Content-Type"]
          and f"Sitemap: {origin}/sitemap.xml" in robots and f"Sitemap: {origin}/profiles.xml" in robots)
    code, headers, profiles = get("/profiles.xml")
    check("profile sitemap", code == 200 and "application/xml" in headers["Content-Type"])
    for profile in ("/players/101", "/teams/1"):
        code, headers, html = get(profile)
        check("initial stats for " + profile, code == 200 and "X-Robots-Tag" not in headers
              and f"<loc>{origin}{profile}</loc>" in profiles and f'rel="canonical" href="{origin}{profile}"' in html
              and "<table" in html and page.split('src="/assets/')[1].split('"')[0] in html)
    check("unknown ID", get("/players/99999999")[0] == 404)
    code, headers, xml = get("/sitemap.xml")
    check("XML sitemap", code == 200 and "xml" in headers["Content-Type"])
    urls = [node.text for node in ET.fromstring(xml).findall(".//{http://www.sitemaps.org/schemas/sitemap/0.9}loc")]
    check("core destinations", len(set(urls)) == len(urls) and {origin + p for p in
          ("/", "/players", "/teams", "/leaders/players", "/glossary", "/ratings")} <= set(urls))
    for url in urls:
        code, headers, html = get(url.removeprefix(origin))
        check(url, code == 200 and "X-Robots-Tag" not in headers and "?" not in url and "<h1" in html
              and html.count('rel="canonical"') == 1 and f'rel="canonical" href="{url}"' in html
              and 'property="og:title"' in html and 'name="description"' in html)
    check("definitions without JavaScript", "VORP" in get("/glossary")[2])
    check("ratings without JavaScript", "The higher the better, and 50 is average." in get("/ratings")[2])
    check("a tracking link", get("/?utm_source=test")[2] == page)
    code, headers, html = get("/compare/players?ids=1,2")
    check("custom view", code == 200 and headers.get("X-Robots-Tag") == "noindex" and "canonical" not in html)
    check("old links keep filters", get("/leaders/?season=2020-21")[1].get("X-Robots-Tag") == "noindex")
    check("unknown pages", all(get(path)[0] == 404 for path in ("/missing", "/players/abc", "/_pages/players.html")))
    script = page.split('src="/assets/')[1].split('"')[0]
    status, headers, _ = get(f"/assets/{script}")
    check("scripts are kept", status == 200 and "immutable" in headers["Cache-Control"])
    status, headers, _ = get("/assets/old.js")
    check("a missing script is not a page, and not kept", status == 404 and headers["Cache-Control"] == "no-store")
    check("a missing photo is not a page", get("/photos/0.webp")[0] == 404)
    check("a logo", "<svg" in get("/logos/BOS.svg")[2])


def answer(address: str, body: dict | None = None, **headers):
    """Picks the first player of the first pair, as sent by the Caddy in front. Returns if it counted, and the total."""
    pair = json.loads(get("/api/pairs")[2])["pairs"][0]
    status, _, text = get("/api/pairs/answers", json.dumps(body or {"pair": pair, "choice": pair[0]}).encode(),
                          X_Forwarded_For=address, **headers)
    if status != 200:
        return status
    found = json.loads(text)
    return found["counted"], found["answers"][str(pair[0])]


def api():
    def status():
        return json.loads(get("/api/status")[2])
    before = status()
    check("the API has the made-up league", before["seasons"][0]["season"] == "2026-27")
    check("an answer is saved", answer("8.8.8.8") == (True, 1))
    check("the same visitor counts once, whatever the request says",
          answer("8.8.8.8", X_Visitor="9.9.9.9") == answer("9.9.9.9, 8.8.8.8") == (False, 1))
    check("another visitor counts", answer("1.1.1.1") == (True, 2))
    check("a large answer is refused", answer("8.8.8.8", {"pair": [1] * 1000}) == 413)
    status_code, headers, _ = get("/api/nothing/at/all/here")
    check("an unknown address of the API is not a page", status_code == 404 and "json" in headers["Content-Type"])
    job("db.set_status(con, 'team_games', '2026-27', 'Regular Season', 1, 1); "
        "con.execute(\"UPDATE dataset_status SET updated_at = '2099-01-01T00:00:00+00:00'\"); con.commit()")
    check("what a job saves shows without a restart",
          "2099" in json.dumps(status()) and "2099" not in json.dumps(before))
    # The way publish.py sends it, with a database that has one game more.
    with tempfile.TemporaryDirectory() as folder:
        copy = Path(folder) / "copy.sqlite"
        run(*COMPOSE, "cp", "api:/data/nba.sqlite", str(copy), capture_output=True)
        with closing(sqlite3.connect(copy)) as con:
            con.execute("""INSERT INTO team_games (SEASON, SEASON_TYPE, GAME_ID, TEAM_ID, WL)
                           VALUES ('2026-27', 'Regular Season', 'more', 1, 'W')""")
            con.execute("UPDATE dataset_status SET updated_at = '2100-01-01T00:00:00+00:00'")
            con.commit()
        publish.snapshot(copy, Path(folder) / "sent.sqlite")
        with (Path(folder) / "sent.sqlite").open("rb") as sent:
            loaded = run(*COMPOSE, *publish.LOAD.split("docker compose ")[1].split(), stdin=sent, check=False)
    check("data that is sent shows without a restart", loaded.returncode == 0 and "2100" in json.dumps(status()))
    run(*COMPOSE, "up", "-d", "--force-recreate", "--wait", "--wait-timeout", "90", "api", capture_output=True)
    check("answers survive new data and a new container", answer("8.8.4.4") == (True, 3))
    refused = run(*COMPOSE, "run", "--rm", "-T", "job", input="nonsense", check=False, capture_output=True)
    check("nonsense is refused and changes nothing", refused.returncode == 1 and "2100" in json.dumps(status()))
    user = run(*COMPOSE, "exec", "-T", "api", "id", "-u", capture_output=True).stdout.strip()
    check("the API is not root", user == "10001")
    check("the documentation, which gets files from other sites, is not online",
          "<html" not in get("/api/docs")[2] and get("/api/docs")[0] in (404, 422))
    run(*COMPOSE, "stop", "api")
    check("pages work without the API", get("/")[0] == 200)
    check("and the API says that it is gone", get("/api/status", X_Forwarded_For="8.8.8.8")[0] in (502, 503, 504))
    log = run(*COMPOSE, "logs", capture_output=True).stdout
    check("the logs don't say who the visitors were",
          "server running" in log and not any(who in log for who in ("8.8.8.8", "8.8.4.4", "1.1.1.1", "Python-urllib")))


def shared_caddy():
    """The part for the Caddy in front, with the shared settings it expects there."""
    with tempfile.TemporaryDirectory() as folder:
        config = "(common) {\n\tencode zstd gzip\n}\n" + (HERE / "site.caddy").read_text(encoding="utf-8")
        found = run("docker", "run", "--rm", "-i", "caddy:2", "caddy", "adapt", "--config", "-",
                    "--adapter", "caddyfile", input=config, capture_output=True, check=False, cwd=folder)
    check("the shared Caddy understands site.caddy",
          found.returncode == 0 and "thestatsmerchant-web:8080" in found.stdout)


def main() -> int:
    if subprocess.run(["docker", "info"], capture_output=True).returncode:
        print("Docker is not running")
        return 1
    down = [*COMPOSE, "--profile", "job", "down", "--volumes", "--remove-orphans", "--timeout", "2"]
    run(*down, check=False, capture_output=True)
    run("docker", "network", "create", "--internal", NAME, check=False, capture_output=True)
    try:
        shared_caddy()
        run(*COMPOSE, "build", "--quiet")
        job("import demo; demo.fill(con)")
        run(*COMPOSE, "up", "-d", "--wait", "--wait-timeout", "90")
        website()
        api()
    except BaseException as error:
        note(f"{type(error).__name__}: {error} {getattr(error, 'stderr', None) or ''}")
        run(*COMPOSE, "logs", "--tail", "50", check=False)
        raise
    finally:
        run(*down, check=False, capture_output=True)
        run("docker", "network", "rm", NAME, check=False, capture_output=True)
    print("FAILED: " + ", ".join(check.failed) if check.failed else "The containers work")
    return bool(check.failed)


if __name__ == "__main__":
    sys.exit(main())
