"""Everything a change must pass. Used by the pre-push hook, GitHub Actions and QA:  python check.py
`python check.py backend`, `website` and `browser` run one part."""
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
        "lint": [sys.executable, "-m", "ruff", "check", "."],
        "tests and coverage": [sys.executable, "-m", "pytest", "-q", "--cov=nbastats", "--cov-branch",
                               "--cov-report=term-missing:skip-covered", "--cov-fail-under=90"],
    },
    # Lint, types, tests with coverage, and build, see package.json.
    "website": {"website": [NPM, "run", "check"]},
    # The built website in Chrome, with a made-up league from tests/demo.py.
    "browser": {"browser tests": [NPM, "run", "browser"]},
}


def main(parts: list[str]) -> int:
    if unknown := set(parts) - CHECKS.keys():
        sys.exit(f"Unknown part: {', '.join(unknown)}. Choose from {', '.join(CHECKS)}")
    failed = []
    for part in parts or CHECKS:
        if part != "backend" and not (WEBSITE / "node_modules").exists():
            print(f"== {part}: run `npm ci` in frontend/ first", flush=True)
            failed.append(part)
            continue
        for name, command in CHECKS[part].items():
            print(f"== {name}", flush=True)
            if subprocess.run(command, cwd=BACKEND if part == "backend" else WEBSITE,
                              env={**os.environ, "PYTHON": sys.executable}).returncode:
                failed.append(name)
    print("FAILED: " + ", ".join(failed) if failed else "All checks passed")
    return bool(failed)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
