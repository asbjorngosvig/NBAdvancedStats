# NBAdvancedStats

[![CI](https://github.com/asbjorngosvig/NBAdvancedStats/actions/workflows/ci.yml/badge.svg)](https://github.com/asbjorngosvig/NBAdvancedStats/actions/workflows/ci.yml)

A free, non-commercial website for NBA team and player stats, from box scores to advanced
metrics, updated after games.

**Status:** in development. The data download works; there is no website yet.

> Unofficial project, not affiliated with or endorsed by the NBA. Statistics come from
> [NBA.com](https://www.nba.com/stats).

## Progress

- [x] Download job and local database
- [x] Automated tests and data checks
- [ ] Calculated stats: season averages from game logs, SRS, expected wins, PER, Win Shares, BPM, VORP
- [ ] API
- [ ] Website: team, player, leaderboard and comparison pages
- [ ] Automatic updates after games
- [ ] Deployment

Later: RAPM, which needs play-by-play data that is not downloaded yet.

## What is downloaded

| Area | Teams | Players |
|---|---|---|
| Standings and game logs | Yes | Game logs |
| Base, advanced, misc, scoring, defense | Yes | Yes |
| Four factors and opponent stats | Yes | - |
| Usage | - | Yes |
| Clutch, shot zones, hustle | Yes | Yes |
| Tracking (drives, passing, touches, speed and more) | Yes | Yes |
| Play types, offense and defense | Yes | Yes, where NBA.com publishes them |
| Shot defense, on/off | - | Yes |
| Five-man lineups | Yes | - |

EPM, LEBRON and DARKO belong to their creators and are not included.

## Tech stack

| Part | Technology | Status |
|---|---|---|
| Data download | Python, nba_api | In use |
| Database | SQLite | In use |
| Checks | pytest, coverage, Ruff, GitHub Actions | In use |
| Calculated stats | pandas | Planned |
| API | FastAPI | Planned |
| Website | React, TypeScript, Vite, TanStack Table, Recharts, Tailwind CSS | Planned |
| Deployment | Docker Compose, cron | Planned |

## Getting started

You need Python 3.14 (the version used in development). The commands are for Windows
PowerShell.

```powershell
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
git config core.hooksPath .githooks
```

`requirements.txt` alone is enough to run the project without the tests. The last command
runs all checks before every push.

Download the current season. The first run makes about 200 requests with a pause before
each one, so expect it to take several minutes:

```powershell
.venv\Scripts\python -m nbastats.update
```

The database is created at `data/nba.sqlite`. Only datasets that are out of date are
refreshed, so the job is safe to run often and continues where it stopped.

| Option | Effect |
|---|---|
| `--force` | Refresh everything, to pick up stat corrections |
| `--season 2025-26` | Use another season |
| `--season-type Playoffs` | Use another part of the season (`Regular Season`, `PlayIn`, `Playoffs`) |
| `--only shot_zones` | Only datasets whose name contains this text |
| `--db path\to\file.sqlite` | Use another database file |

## Testing

Run everything a change must pass (lint, tests, and at least 90% coverage):

```powershell
.venv\Scripts\python check.py
```

The same command runs before every push and on GitHub for every branch. Tests use fake
data and cannot reach the network.

Check that the downloaded data itself is complete and consistent:

```powershell
.venv\Scripts\python -m nbastats.validate
```

It compares game logs, standings and player totals with each other, and looks for missing,
failed, incomplete or outdated datasets. It exits with code 1 if the data has errors.

## Project layout

| Path | Contents |
|---|---|
| `backend/nbastats/datasets.py` | Catalog of everything that is downloaded |
| `backend/nbastats/source.py` | NBA.com access, the only file that uses `nba_api` |
| `backend/nbastats/update.py` | Download job |
| `backend/nbastats/db.py` | Database storage |
| `backend/nbastats/validate.py` | Data checks |
| `backend/check.py` | Runs all code checks |
| `backend/tests/` | Tests |
| `data/` | The database, not in git |
| `.github/workflows/`, `.githooks/` | Automatic checks on GitHub and before pushes |
| `CLAUDE.md`, `.claude/agents/qa.md` | Workflow rules and the QA reviewer |

## Data notes

- Every stats table has `SEASON` and `SEASON_TYPE` columns. `dataset_status` shows when
  each dataset was last refreshed, and any error.
- Most tables are per game. `*_totals` and `*_per100_possessions` are what they say; shot
  zones, lineups and basic clutch stats are totals.
- `MIN` is a season total in these otherwise per-game or rate tables: `team_advanced`,
  `team_four_factors`, `team_clutch_advanced`, `player_usage` and `player_on_off`. It is
  per game in `player_advanced` and `player_clutch_advanced`.
- `MIN` counts the minutes of all five players together (about 240 per game) in
  `team_games` and the `team_track_*` tables.
- If a response has less than half the previous rows, it is rejected and the previous data
  is kept. Empty responses are rejected too, except for player defensive play types, which
  NBA.com does not always publish.
- NBA.com's season totals can disagree with its own game logs. Game logs agree with the
  standings, so season averages should be calculated from those where possible.
- NBA.com's `*_RANK` columns are dropped, because ranks can be calculated. `standings`
  keeps its own rank columns.

## Workflow

Each task gets its own branch, must pass the automated checks, is reviewed by a QA agent,
and is merged into `main` once approved. See [CLAUDE.md](CLAUDE.md).

## Data source and terms

[NBA.com's terms](https://www.nba.com/termsofuse) require attribution, and require the
NBA's consent for sites that feature a regularly updated stats database. Read them before
publishing anything built with this project.
