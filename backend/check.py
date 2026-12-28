"""Everything a change must pass. GitHub Actions runs all of it:  python check.py
`python check.py backend`, `website`, `browser` and `containers` run one part.
`python check.py quick` is for before a push."""
import os
import shutil
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).parent
WEBSITE = BACKEND.parent / "frontend"
NPM = shutil.which("npm") or "npm"
CHECKS = {
    "backend": {
        "lint": [sys.executable, "-m", "ruff", "check", "--config", "ruff.toml", ".", "../deploy"],
        "tests and coverage": [sys.executable, "-m", "pytest", "-q", "--cov=nbastats", "--cov-branch",
                               "--cov-report=term-missing:skip-covered", "--cov-fail-under=90"],
    },
    # Lint, types, tests with coverage, and build, see package.json.
    "website": {"website": [NPM, "run", "check"]},
    # The built website in Chrome, with a made-up league from tests/demo.py.
    "browser": {"browser tests": [NPM, "run", "browser"]},
    # What runs on the server, with the same league. Needs Docker.
    "containers": {"containers": [sys.executable, str(BACKEND.parent / "deploy" / "test.py")]},
}


# Seconds: the style of all code, and the types and build of the website. The tests run on GitHub, before every merge.
QUICK = {"backend": {"lint": CHECKS["backend"]["lint"]},
         "website": {name: [NPM, "run", name] for name in ("lint", "typecheck", "build")}}


def main(parts: list[str]) -> int:
    checks = QUICK if parts == ["quick"] else CHECKS
    if checks is QUICK:
        parts = []
    if unknown := set(parts) - CHECKS.keys():
        sys.exit(f"Unknown part: {', '.join(unknown)}. Choose from quick, {', '.join(CHECKS)}")
    failed = []
    for part in parts or checks:
        if part in ("website", "browser") and not (WEBSITE / "node_modules").exists():
            print(f"== {part}: run `npm ci` in frontend/ first", flush=True)
            failed.append(part)
            continue
        for name, command in checks[part].items():
            print(f"== {name}", flush=True)
            if subprocess.run(command, cwd=WEBSITE if part in ("website", "browser") else BACKEND,
                              env={**os.environ, "PYTHON": sys.executable}).returncode:
                failed.append(name)
    print("FAILED: " + ", ".join(failed) if failed else f"All {'quick ' if checks is QUICK else ''}checks passed")
    return bool(failed)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
