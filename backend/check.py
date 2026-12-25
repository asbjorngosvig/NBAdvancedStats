"""Everything a change must pass. Used by the pre-push hook, GitHub Actions and QA:  python check.py"""
import subprocess
import sys
from pathlib import Path

CHECKS = {
    "lint": ["ruff", "check", "."],
    "tests and coverage": ["pytest", "-q", "--cov=nbastats", "--cov-branch", "--cov-report=term-missing:skip-covered",
                           "--cov-fail-under=90"],
}

failed = []
for name, command in CHECKS.items():
    print(f"== {name}", flush=True)
    if subprocess.run([sys.executable, "-m", *command], cwd=Path(__file__).parent).returncode:
        failed.append(name)
print("FAILED: " + ", ".join(failed) if failed else "All checks passed")
sys.exit(bool(failed))
