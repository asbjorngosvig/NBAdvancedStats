# NBAdvancedStats

NBA team and player stats, updated after games. Unofficial; data comes from NBA.com.

NBA.com's terms require the NBA's consent for public sites that feature a regularly
updated stats database. Read them before publishing: https://www.nba.com/termsofuse

## Layout

- `backend/nbastats/datasets.py`: catalog of everything we download
- `backend/nbastats/source.py`: NBA.com access (the only file that knows about `nba_api`)
- `backend/nbastats/update.py`: download job
- `backend/nbastats/db.py`: SQLite storage
- `data/nba.sqlite`: the database (not in git)

## Setup (Windows)

```powershell
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
```

## Download data

Run from `backend`:

```powershell
.venv\Scripts\python -m nbastats.update
```

Only datasets that are out of date are refreshed, so it is safe to run often and
continues where it stopped. Options: `--force` (refresh everything, for the morning
run), `--season 2025-26`, `--season-type Playoffs`, `--only shot_zones`.

## Data notes

- Every table has `SEASON` and `SEASON_TYPE` columns. `dataset_status` shows when each
  dataset was last refreshed and any error.
- Most tables are per game. `*_totals` and `*_per100_possessions` are what they say;
  shot zones, lineups and basic clutch stats are totals.
- NBA.com's rank columns are dropped, because ranks can be calculated.

## Tests

```powershell
.venv\Scripts\python -m pytest
```
