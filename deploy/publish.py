"""Downloads new data on this computer and sends it to the server, because NBA.com does not answer the server:

python deploy/publish.py                 download, check and send. Other options are for the download job, like --force
python deploy/publish.py --no-download   only check and send what is here

DEPLOY_HOST says where to, for example deploy@example.com. It can also be a line in deploy/.env, which is not in git.
"""
import argparse
import os
import sqlite3
import subprocess
import sys
import tempfile
from contextlib import closing
from pathlib import Path

HERE = Path(__file__).resolve().parent
BACKEND = HERE.parent / "backend"
LOAD = "cd thestatsmerchant/deploy && docker compose run --rm -T job python -m nbastats.load"
SSH = ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=20", "-o", "ServerAliveInterval=15"]


def host(folder: Path = HERE) -> str | None:
    lines = (folder / ".env").read_text(encoding="utf-8").splitlines() if (folder / ".env").is_file() else []
    saved = dict(line.split("=", 1) for line in lines if "=" in line and not line.startswith("#"))
    return os.environ.get("DEPLOY_HOST") or saved.get("DEPLOY_HOST", "").strip() or None


def snapshot(database: Path, copy: Path):
    """A whole copy in one file, also while a job is saving."""
    with closing(sqlite3.connect(f"{database.resolve().as_uri()}?mode=ro", uri=True)) as old, \
            closing(sqlite3.connect(copy)) as new:
        old.backup(new)
        new.execute("PRAGMA journal_mode=DELETE")


def main(argv=None, run=subprocess.run) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--no-download", action="store_true")
    a, options = p.parse_known_args(argv)
    if a.no_download and options:
        p.error(f"unknown options: {' '.join(options)}")
    to = host()
    if not to:
        print("ERROR: DEPLOY_HOST is not set, see deploy/publish.py")
        return 1
    failed = False
    if not a.no_download:  # a few failed datasets keep their old data, so the rest is still worth sending
        failed = run([sys.executable, "-m", "nbastats.update", *options], cwd=BACKEND).returncode != 0
    if run([sys.executable, "-m", "nbastats.validate"], cwd=BACKEND).returncode:
        print("ERROR: the data has errors, so it was not sent")
        return 1
    database = Path(os.environ.get("NBA_DB", HERE.parent / "data" / "nba.sqlite"))
    with tempfile.TemporaryDirectory() as folder:
        copy = Path(folder) / "nba.sqlite"
        snapshot(database, copy)
        with copy.open("rb") as sent:
            if run([*SSH, to, LOAD], stdin=sent).returncode:
                print("ERROR: the server did not take the data, and keeps what it had")
                return 1
    print("The download had failures, but the rest was sent" if failed else "Sent")
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
