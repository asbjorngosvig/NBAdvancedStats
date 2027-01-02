# TheStatsMerchant

[![CI](https://github.com/asbjorngosvig/TheStatsMerchant/actions/workflows/ci.yml/badge.svg)](https://github.com/asbjorngosvig/TheStatsMerchant/actions/workflows/ci.yml)

A free, non-commercial website for NBA team and player stats, from box scores to advanced
metrics, updated after games. Browse the player directory or regular-season leaders in 30 player stats and 20 team stats.

**Status:** online at https://thestatsmerchant.com, and still in development. New data is sent there by hand,
see [Deployment](#deployment).

> Unofficial project, not affiliated with or endorsed by the NBA. Statistics come from
> [NBA.com](https://www.nba.com/stats).

## Progress

- [x] Download job and local database
- [x] Automated tests and data checks
- [x] Calculated stats: season averages from game logs, SRS, expected wins, PER, Win Shares, BPM, VORP
- [x] Career averages and career BPM for every player
- [x] Real 3P%: how well a player probably shoots threes, from this and earlier seasons
- [x] API
- [x] Website, first version: sortable stats tables, schedule, standings, team and player pages, search
- [x] A page for each game: score, points per quarter, box scores and team stats
- [x] Website: leaderboards, and comparison of players or teams
- [x] Website: earlier regular seasons, and the last ten games
- [x] Website: the best games of the visitor's latest day
- [x] Website: every season of a player in one table, and the season highs
- [x] Website: the whole season of a team or a player at a glance
- [x] Website: a preview before each game, with the chances of winning
- [x] Website: the record each team would be expected to have from its points
- [x] Website: diagrams of players and teams, which can be downloaded as images
- [x] Website: careers of players beside each other in a diagram
- [x] Website: a graphic that compares two players, which can be downloaded and shared
- [x] Website: my team, with its games first
- [x] Website: Pick a player, a game of picking the better of two players without their names, with what others picked
- [x] Website: a page about privacy
- [x] Website: press a stat to see what it means, and what the number is worth
- [x] Website: scores of games being played, up to about ten minutes old
- [x] Website: core page metadata, glossary and ratings HTML, robots.txt and sitemap
- [x] Website: current player and team profiles with stats in HTML and a separate sitemap
- [x] Website: individual stat leaders by season and structured data for rankings and profiles
- [x] Website: profiles of retired players with their earlier seasons in HTML and the sitemap
- [x] Website: alphabetical player directory with links to current and historical profiles
- [ ] Website: playoffs
- [ ] Automatic updates after games
- [x] Deployment with Docker Compose, and new versions online by themselves

Later: RAPM, which needs play-by-play data that is not downloaded yet.

## What is downloaded

| Area | Teams | Players |
|---|---|---|
| Standings and game logs | Yes | Game logs |
| Schedule: dates, times, arenas, national TV, results | Yes | |
| Points per quarter and overtime | Yes | One request for each day with games |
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
| Checks | pytest, coverage, Ruff, Vitest, Oxlint, GitHub Actions | In use |
| Calculated stats | pandas | In use |
| API | FastAPI | In use |
| Website | React, TypeScript, Vite, TanStack Table, Recharts, Tailwind CSS | In use |
| Deployment | Docker Compose, Caddy | In use |

## Getting started

You need Python 3.14 and Node.js 22 (the versions used in development). The commands are for Windows
PowerShell.

```powershell
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
git config core.hooksPath .githooks
cd ..\frontend
npm ci
cd ..\backend
```

`requirements.txt` alone is enough to run the project without the tests. The
`git config` line runs all checks before every push.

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
| `--allow-fewer` | Save answers with far fewer rows than before, when the smaller number is right |
| `--season 2025-26` | Use another season |
| `--season-type Playoffs` | Use another part of the season (`Regular Season`, `PlayIn`, `Playoffs`) |
| `--only shot_zones` | Only datasets whose name contains this text |
| `--db path\to\file.sqlite` | Use another database file |

The job also reads the NBA's public injury report, a PDF that comes every 15 minutes. It has the teams that play today or
tomorrow, so each team keeps its last list until there is a newer one. A team in a game that is not on the report itself has nobody injured. The first run also reads the last report of each of the
seven days before. `--only injuries` gets nothing else. If a report can't be read, the old lists stay and say from which day they are.

It also gets the starters of every finished game and their positions, one file for each day (`--only starters`). The first
run gets this season and the one before, and `--force` asks again for games without starters. The site shows the position a player starts at the most,
and a second one with at least 30% of the starts, from the last season or two with at least 5 starts. Only starts that agree with NBA.com's list of players
count, because a third guard is called a small forward in a lineup. The others have the position from that list, which is only guard, forward or center.

The job then calculates season stats from the game logs, which takes a few seconds. If that
fails, the download is kept, the previous calculated stats stay, and the next run tries again.
To calculate without downloading:

```powershell
.venv\Scripts\python -m nbastats.calculate
```

It uses the latest season in the database and every part of it, unless you pass `--season`,
`--season-type` or `--db`.

### Earlier seasons and careers

The website can show earlier seasons, and the career on the page of a player. Both need the earlier seasons. Download
them once, after the first download of the current season:

```powershell
.venv\Scripts\python -m nbastats.history
```

It goes back to the season where the longest career in the league began. That is 23 seasons, 47 requests and about
four minutes. Each season is calculated in memory from its game logs, and only the season stats of teams and players are stored,
not the games. The whole database is then about 30 MB. It can be stopped and started again, skips seasons that are done, and refuses a season
where games or players are missing. `--season 2012-13` repeats one season, `--allow-fewer` accepts a season with fewer games
than expected, and `--db` works as above.

Championships, MVPs and other honors are downloaded one player at a time, which takes about 15 minutes for the league, and
about an hour with `--everyone`, which also gets those who only played in earlier seasons:

```powershell
.venv\Scripts\python -m nbastats.trophies --everyone
```

It continues where it stopped. After that the download job asks again for 40 players every time, so new honors appear within
about six weeks.

A database from before the stats of earlier seasons were kept only has careers. Run the command again, or let the
download job do it: it gets every season again once.

After that the download job keeps the seasons complete by itself: it gets a season that is over when a new one begins, and older
seasons if someone returns who began before all others. Without the earlier seasons, only rookies have a career.

### API

Start the API on http://localhost:8000. It needs a database, and only reads from it. The answers in [Pick a player](#pick-a-player)
are saved in a file of their own, `answers.sqlite` beside the database, or where `ANSWERS_DB` says.
Tables stay in memory until a job saves something, so edits made by hand only show after a
restart.

```powershell
.venv\Scripts\python -m uvicorn nbastats.api:app --reload
```

http://localhost:8000/api/docs shows every option and lets you try it out. It is turned off online with `API_DOCS=off`, because it gets files from other sites.

| Address | Contents |
|---|---|
| `/api/status` | Seasons in the database, number of games, last update. `complete` seasons have everything, others only the calculated stats. `last_10` says whether the last ten games can be chosen |
| `/api/groups` | The groups of stats and the stats in each |
| `/api/schedule` | Upcoming and played games, by date, team or status, with the top scorers of finished games and, for the next seven days, how worth watching a game is expected to be (`watch.py`) |
| `/api/games/{id}` | One game: points per quarter, records, team stats and everyone who played, or before it the chance of winning |
| `/api/best-games` | The best performances by Game Score in each game of the latest days, with its start, so that the website can pick the visitor's own latest day |
| `/api/live` | The scores of games being played, each with the time it is from, and final scores until the database has them |
| `/api/standings` | Both conferences |
| `/api/search?q=jokic` | Teams and players by name, accents optional, the highest rated first |
| `/api/player-directory` | Players in the profile sitemap by surname, with first and last regular seasons on file |
| `/api/leaderboards/{kind}/{metric}` | Up to 50 qualified players or teams, with the definition, qualification rules and available seasons. Append `/2024-25` for an earlier season. |
| `/api/teams`, `/api/players` | Everyone with their stats. Can be sorted and filtered, for tables and leaderboards, with `percentiles=true` for the percentile of every stat, `award_eligible_only=true` for players on pace for season awards, and `conference`, `min_age` and `max_age` for this season |
| `/api/pairs` | The pairs of Pick a player in their order, and the players with their stats |
| `POST /api/pairs/answers` | Counts an answer, `{"pair": [1, 2], "choice": 1}`, and tells how many picked each of the two. Without `choice` it only tells. The only address that saves anything |
| `/api/compare/players?ids=1,2` | Two to ten players, or `teams`, side by side |
| `/api/spread/teams?stat=DRTG` | One stat of all teams, or of the `players` who are ranked, the best first, with the average. `group` for stats of another group |
| `/api/careers?ids=2544,1629029&columns=PTS_PG,GP` | Every season of up to ten players, the first one first. `began` is when the career began, and without `complete` seasons since then are missing |
| `/api/teams/{id}`, `/api/players/{id}` | Details and calculated stats, and for players the career until this season and `seasons`, those with stats. A player who did not play in the season has empty `stats` |
| `/api/players/{id}/stats/{group}` | Another group, such as `shot_zones` or `track_drives`. Also for teams |
| `/api/players/{id}/games`, `/play-types`, `/on-off` | Game log, for players with the Game Score of each game, play types and on/off, the last two with the place in the league. Also for teams |
| `/api/players/{id}/seasons` | One row for every season of a player, the latest first, with the teams and the main stats. The same whichever season is chosen |
| `/api/players/{id}/shot-defense` | How opponents shoot against a player |
| `/api/teams/{id}/injuries` | Injured players, their status and injury, and when the list is from |
| `/api/teams/{id}/lineups` | Five-man lineups, each from guard to center |

To put another database in place, such as a backup, first stop the API and all jobs. Then delete
`nba.sqlite-wal` and `nba.sqlite-shm` if they exist, or SQLite may mix them with the new file.

Every address except `/api/status`, `/api/pairs`, `/api/schedule`, `/api/best-games`, `/api/live` and `/api/games/{id}` takes `season` and `season_type`, by
default the latest regular season. The schedule covers the whole season, starting from today
unless you ask for other dates. Stats have the same names and units as in the database.

The same addresses take `last_10=true`, for the last ten games: those of each team, and for a player the last ten that this
player played, also when others played in between or the player has changed teams. The team's numbers that a player's stats need
are from the same games. How strong the opponents are, and what an average player does, still come from the whole season.
`last_10` works for seasons with game logs. What exists depends on the choice:

| | This season | Last ten games | Earlier seasons |
|---|---|---|---|
| Calculated stats, ranks, percentiles | Yes | Yes | Yes |
| Ratings of teams | Yes | No | Yes |
| Ratings of players | Yes | No | No, on/off and shot defense are missing |
| Real 3P% | Yes | No | Yes, from what was known then |
| Game log | Yes | Those ten | No |
| Shot zones, tracking, play types, on/off, lineups and other stats from NBA.com | Yes | No | No |
| Standings | Yes | No | No |

A rank of 1 is best, so for stats such as `DRTG` and `TOV` the lowest number ranks first. The
percentile is the share of others that are worse. Players are ranked when they average at least
10 minutes per team game, and in `FG_PCT`, `EFG_PCT`, `TS_PCT`, `FG3_PCT` and `FT_PCT` when they are also on
pace for the NBA's minimum number of made shots: 300 field goals, 82 threes or 125 free throws
in 82 games. `REAL_3P_PCT` needs a pace of 230 attempts instead, which is about 82 threes at the league average, so that nobody drops out by missing. With `last_10` the same minimums count for ten games: 100 minutes, and for example 37 field goals. Percentages for one kind of shot, such as `DRIVE_FG_PCT`, need one attempt per team game. `/api/players/{id}` gives players with
too few minutes `would_be` instead: the percentile they would have next to the ranked players.

MVP, Defensive Player of the Year, Most Improved Player, All-NBA and All-Defense need 65 games of at least 20
minutes, where two games of 15 to 20 minutes also count. `award_eligible_only` leaves out players who can't reach
that anymore, or won't if they keep missing games as often as so far. It always looks at the whole season, also with
`last_10`, and needs the game log, so it does not work for earlier seasons. It uses the whole minutes of the game log. It
does not know the exception for injuries that end a season after 62 games. Rookie and Sixth Man of the Year don't
have the rule.

Players get three ratings and teams one, from 0 to 100, where 50 is average: `OFFENSE_RATING`, `DEFENSE_RATING`
and `RATING`, which for players is 75% offense and 25% defense. For each part, the distance from the
average is measured in standard deviations, and these are added with a weight:

| Offense | Weight | Defense | Weight | Teams | Weight |
|---|---|---|---|---|---|
| Points plus 1.15 per assist, per game | 30% | DBPM\* | 35% | Net rating adjusted for opponents | 50% |
| Points per game beyond what a poor shooter, six points of true shooting below average, makes of the same shots | 15% | Points opponents lose on shots with the player closest\* | 25% | Share of games won | 35% |
| OBPM\* | 20% | Defensive Win Shares | 20% | Margin in the last ten games, adjusted for opponents | 15% |
| Offensive Win Shares | 15% | Points the team allows without minus with the player\* | 20% | | |
| Points the team scores with minus without the player\* | 20% | | | | |

\* pulled towards average for players with few minutes.

As a last step, every finished rating above 50 is stretched towards 100, so that the very best get above 90:
80 becomes 85.8, for example. This keeps the order. `RATING` is combined first and stretched afterwards, so it
can differ a little from 75% and 25% of the other two as they are shown.

The method and weights are this project's own judgement. The API calculates the ratings when it reads
the data, so they are not in the database. In the first 15 games of a season they stay closer to 50.
Only players who play enough to be ranked get them.

`REAL_3P_PCT`, shown as Real 3P%, is how well a player probably shoots threes. A few hundred shots say little, so it adds
half of the player's shots from earlier regular seasons, and 300 shots at the league average of this and last season:

```
(makes + earlier makes / 2 + 300 x league average) / (attempts + earlier attempts / 2 + 300)
```

In 3,539 pairs of seasons since 2003-04 with at least 100 attempts in both, it missed the next season's 3P% by 2.9 points
on average, against 3.7 for the season's own 3P% and 3.3 for the league average. The method is this project's own, and
its numbers were chosen on the same seasons. It is empty without a three this season, and until at least 100 shots count.
Shots from before the first stored season, 2003-04, are missing. Like the ratings, it is calculated when the API reads the
data, so it is not in the database, and it is not a part of any rating.

### Website

With the API running, start the website on http://localhost:5173:

```powershell
cd frontend
npm run dev
```

It sends requests for `/api` to http://127.0.0.1:8000, or to `API_URL` if that is set.
`npm run build` puts the finished site in `frontend/dist`. `deploy/Caddyfile` routes `/api` to the API,
serves the main pages from `_pages`, and returns 404 for unknown paths. Games, privacy and custom
views use `index.html`. For direct player and team links, FastAPI uses the same built `index.html` to
send a first table before React loads the interactive profile. No data is copied into the website build.
`backend/nbastats/profile_html.py` formats regular-season stats, including earlier seasons for players.
Missing profiles return 404. `/profiles.xml` lists the player directory, this season's profiles with games and scoring data, and players
without games this season who have at least two earlier regular seasons and 82 games in them. It is cached until the
database changes. Others without games this season get `X-Robots-Tag: noindex`. A retired player's page says which
seasons it covers, because those before the first stored one are missing. Single seasons and custom views of a profile
stay outside the sitemap and get `noindex`. Player leaderboards of earlier seasons link to that season of each player,
and to the page with all seasons. If the interactive page fails to load, the first table stays with a button to try again.
Profiles include Person or SportsTeam data. The player page loads the chart library separately when it has games.

`backend/nbastats/leaderboards.py` uses the same `frontend/src/lib/leaderboards.json` catalog as the site.
The API caches rankings until the database changes. `/leaderboards.xml` lists regular seasons with at least
five qualified players or three teams for that stat. The initial HTML includes the results, breadcrumbs
and matching JSON-LD. Exact ties share a rank; the table stops after 50 rows.

`frontend/src/lib/searchPages.ts` lists the public destinations. `frontend/searchBuild.tsx` builds their
HTML, `/robots.txt` and `/sitemap.xml` without a database. The glossary and rating definitions are readable
without JavaScript. Custom views of these core routes stay shareable but get `X-Robots-Tag: noindex`.
For a new destination, update the route list, React router and browser tests, then run `python check.py containers`
from `backend/` to test the public addresses. Verify the domain in Google Search Console and submit
`https://thestatsmerchant.com/sitemap.xml`, `https://thestatsmerchant.com/profiles.xml` and
`https://thestatsmerchant.com/leaderboards.xml` after deployment.
No visitor tracking is required.

| Address | Contents |
|---|---|
| `/` | Search, my team, the five best players in overall, offensive and defensive rating, points, assists and rebounds, the best teams, and the top of the standings |
| `/players`, `/teams` | Tables divided into categories, with tiers from S+ to F. The address holds the category, sorting and filters, so a view can be shared. The back button goes to the category before, as with the tabs of leaders and diagrams. Players can be filtered by position, conference, team and age |
| `/players/{id}`, `/teams/{id}` | This season, the career and the trophies of a player, with a table of all seasons where each leads to its page. Percentile bars, for a player of every stat in the tables in the same categories, games, shot zones, play types, on/off, for players season highs, and for teams lineups, players and injuries |
| `/players/directory` | Current and former players by surname. Jump to a letter or filter by name. The initial HTML links to every player in the profile sitemap. |
| `/leaders/players`, `/leaders/teams` | The five best in twelve stats, and in every stat of a category |
| `/leaders/players/per`, `/leaders/teams/defensive-rating/2024-25` | Leaders in one stat. Omit the season for the latest rankings. |
| `/compare/players?ids=1,2`, `/compare/teams?ids=1,2` | Up to four side by side, two of them with the stats between them, and with the best number in each row marked. The names stay at the top, and on phones the cards are small so that the numbers start on the first screen. Players with too few minutes also get bars. Two players have a link to a graphic of them |
| `/diagrams` | Make a diagram of players or teams: scatter plot, bars, radar, the trend of a stat through the season, careers side by side, or two players against each other. The address holds everything that is chosen |
| `/pick-a-player` | Two players without their names. Pick the better one, and see who they are, which one our rating prefers and what others picked. `/blind-test`, its old address, leads there |
| `/glossary` | Every stat in plain words |
| `/ratings` | How the ratings and the tiers work |
| `/privacy` | What is saved about visitors, why and for how long |
| `/standings`, `/schedule` | Both conferences or, with `view=expected`, the record of each team beside the one expected from its points, and a week of games with the top scorers of finished ones, the watchability of those in the next seven days, and a button for more |
| `/games/{id}` | One game. Every place that shows a game leads here |

The tables, leaders, comparison, diagrams and the pages of players and teams have a choice of season: this one, the last ten games, or an
earlier one. The address holds it as `season=2015-16` or `season=last-10`, and links between these pages keep it. Stats that
don't exist for the choice are left out, and so are the filters for conference and age in earlier seasons. The page of a player has the choice as buttons above the categories of stats, with a menu of the earlier seasons in which that player played. The category is in the address as `view=scoring`, as in the tables, and stays when the season changes. The games and minutes are on top of the numbers of the season. On a phone the size, age, school and draft come after the numbers.

Pressing the name of a stat opens a small box with its full name, what it means and a link to the glossary. On the pages of players and teams, in the comparison
and in the preview of a game it also has the number, its rank, the average, and everyone in the league as a dot, the best to the right.
The average of players is that of those who are ranked. A career has no rank or average, and a single game only the explanation. In
Pick a player the numbers come after the choice. In tables a press on a name sorts, so there the box opens when the name is held, or with Shift and Enter, and in the
tables of all players and teams also when a number is pressed. For the Tab key each group of names is one stop, and the arrows go through them.

The badge next to a player or team comes from their overall rating: S+ from 97, S from 90, A from 70,
B from 50, C from 40, D from 30 and F below, so that S is rare and S+ very rare. There is no fixed number of
places in a tier. The colours of single stats use the same limits on the percentile instead, so S+ is the top
3%, S the top 10% and so on. Differences without a percentile, such as plus/minus, the net rating
in the standings and a team with and without a player, are green above zero and red below it, like wins and losses. Stats
that are neither good nor bad, such as pace and minutes, have no colour.

Player and team pages show the last five results, and the next game of the team with the day, time and channel, but not
when an earlier season is chosen. Both have a bar that scrolls to the parts of the page: stats, games, shots, seasons and game log for a player, and stats, schedule, injuries, roster and game log for a team. A part that is not there has no button.
This season is also shown at a glance, with every game of the regular season in order. A team has a bar for each game: up and green for a win, down and red
for a loss, and full from 30 points, with a line for the games that are left. A player has a square for each game with the Game Score, stronger from 5, 12, 20 and 30. An empty square is a
game that the player missed. Those before the first one played are left out, and so are all of them for a player who has had several teams, because the day of
the trade is not in the data. Each game opens with a press, and the arrow keys go through them. On a phone the first press on a bar only shows which game it is.
Season highs are the most points, rebounds, assists, steals and blocks and the best TS% in a game of this season, where TS% needs at least 10 shots, and each leads to that game. Of equal games it is the latest. They are not shown for the last ten games, for seasons without a game log, or for a player with a single game. The schedule has two weeks and a button for more. The page of a game compares the leaders of both teams in points, assists, rebounds and stocks, and has the last five games between them. Every list with stats of players, games, lineups, plays or shots can be
sorted by pressing the name of a stat: in tables, box scores, and on player and team pages.

While a profile loads, the footer stays below the first screen. The home page leaves room for the
best games until they arrive, then fits the list to the number of performances available.

#### My team

A visitor can choose one team, with the star on the page of the team or with "Choose my team" on the front page, which can be dismissed for good.
The front page then has the record and the place of the team, and its most important game: the one being played with the score, or else the next one.
A result stays until twelve hours after the start of the game, and the last one is there when no games are left. Postponed games are
skipped until they have a new day. The game of the team comes first in its day in the bar at the top, and its row is marked in the standings.

The choice is kept in the visitor's own browser, as `my-team` and `my-team-dismissed`, without an account, and not part of any request for data: the
page loads the games of all teams and finds those of the chosen one. A logo that is not in the browser yet is asked for, though, which can hint at it. Other open tabs follow at once. If the browser stores nothing, it is kept until the page is closed.

#### Pick a player

The pairs are players with at least 24 minutes per game, whose ratings are 2 to 6 points apart, where neither is ahead in all
six stats. Those with the same main position come first. `pairs.py` makes a list of up to 200, and everyone gets the same ones in the same
order, so that the first pairs quickly have answers from others. A new list begins every second Monday. The list is not saved, because it
follows from the date and the stats: after new data most pairs are still there, in about the same order.

The website takes the first pair that the visitor has not seen, and nobody is in two pairs in a row if that can be avoided. When all are
played, they come again from the beginning. The names are in the answer from the API, but not in the page before the choice. What others
picked is only asked for after it.

How often the visitor agreed with the rating and the last 1,000 pairs are kept in their own browser, as `pick-a-player`. A pair that is
there is not counted again, also after a reload. If the browser stores nothing, it is kept until the page is closed.

The server only saves totals: the season, the pair, and how many picked each player (`answers.py`). To make it hard to vote many times, an
address counts once for each pair and for at most 150 pairs, until the memory of that is cleared, which is an hour after the first answer in
it. It is never written to disk. An address that belongs to nobody, such as one from Docker's own network, can answer the same pair again, but all of those
together only 600 times in an hour. Other websites can't send answers from the browsers of their visitors. If the answer can't be saved, the game goes on without the numbers.

#### Privacy

`/privacy` tells visitors what is saved. Whoever changes that must change the page too. A test fails when another file uses the storage of the
browser, sends requests or has an address of another site.

#### Diagrams

Each type starts with an example of the best players or teams, until some are chosen. A click on a dot, a bar or a
game keeps it open with links, and the address can be shared with a button.

| Type | Shows |
|---|---|
| Scatter plot | Two stats for the whole league with the averages. Teams are their logos, and up to ten players or teams are pointed out |
| Head to head | Two players facing each other in eight stats: all-round, scoring, defense or impact. The one who is ahead has the colour and a box around the number. Only players |
| Bars | One stat, for the 5 to 30 highest or lowest, with the chosen ones pointed out. Those further down come after them with their place. Or only the chosen ones, up to 20 |
| Radar | The percentiles of up to three in 3 to 10 stats. Those with too few minutes are placed where their numbers would be among the ranked |
| Trend | One stat in every game, for up to three, with the average of the last 5, 10 or 20 games. Percentages are made shots through attempts in all of those games. Only for this season |
| Careers | One stat in every season of up to four players, with the first season of all of them beside each other. Box score stats per game or added up through the career. Only players |

The careers start with James, Durant, Curry and Dončić. The first season is the first one with a game, so someone who was injured
in all of the first year begins the year after. A season that is missed later is a gap in the line, and still counts in the number of the season.
A traded player has one number for the whole season. The dashed end is the season that is not over yet. Our seasons begin with 2003-04, so players who came to the league before
that, or whose first year is not known, get no line, and the page says so.

The bars of two players start at zero, and the longer one of a stat is always as long as there is room. A number below zero has no bar. Nobody is ahead
when the shown numbers are equal, when one is missing, or when only one of the two has enough minutes or shots to be ranked. The same goes for
the best number on the comparison page. All of the stats are calculated, so every season and the last ten games have them.

Where a low number is good, the scatter plot turns the axis around, the radar has it further out, and the graphic of two players says so. The scatter plot
and the lists of the highest and lowest leave out players with too few minutes to be ranked, but the scatter plot can show everyone.

"Download image" gives a PNG that is 1600 pixels wide, in the light or dark colours of the page, with the title or the names of the two players, the season and the name of the site. It is
made in the browser. `Diagrams.tsx` draws both the page and the image, and `picture.tsx` makes the PNG.

#### Logos of teams

Teams have a logo in front of their abbreviation, except beside the names of players in lists, where there are only the letters.
The 30 custom badges use team colors and symbols from the team or city. Each is a square, path-only SVG in
`frontend/public/logos/<abbreviation>.svg`. Each has a white edge, so that it can be seen on dark
backgrounds too. Teams that no longer exist, in earlier seasons, only have their letters. `TeamMark` shows the logo and the letters, and `TeamLogo` only the logo.

`logoUrl` in `frontend/src/lib/teams.ts` sets the badge version for the website and charts. Bump it when replacing
artwork because browsers cache the SVG files for a day.

#### Photos of players

Most player pages have a photo. All of them come from Wikimedia Commons and are public domain, CC0, CC BY or CC BY-SA. The page shows
the photographer and the license, with links to both, and says that the photo is cropped. Players without a good free photo get a panel with their number.

The pictures are `frontend/public/photos/<player id>.webp`, 400 x 440 pixels and at most 60 KB, with the face a little left of the middle in the upper part.
`frontend/src/lib/photos.json` has the photographer (`by`), `license`, `license_url` and the `page` on Commons of each one.

- **Replace** a photo: put the new picture in place of the old one and change its entry in `photos.json`. Only use the licenses above.
- **Remove** a photo: delete the picture and its entry.

The tests fail if a picture and its entry don't match, or if the photographer, the page on Commons or an allowed license is missing.
The photos keep their own licenses, so anyone who uses them elsewhere must follow those. For CC BY-SA photos, the cropped version has the same license as the original.

The bar at the top has a box for every game of a day, with the score or the start and the records. The arrows go
a day back or forward, and the day opens a calendar. All days and times are in the visitor's own time zone, also in the game logs, and times are shown with AM and PM. The API has
American days, so the website asks for a day more at both ends and sorts the games into days itself. The best games on the front page
are from the latest of these days.

## Deployment

Two containers run on the server: `api`, and `web` with the finished website, which sends `/api` to the first. Neither has a port of its own.
In front is a Caddy that all websites on the server share. It gets the HTTPS certificates, and reaches `web` through the Docker network
`web`, or the one in `SHARED_NETWORK`. The volume `thestatsmerchant-data` has the database and, in `answers.sqlite`, the
answers in Pick a player. The API makes that file by itself, and new data does not touch it. The API may use 512 MB of memory and the website 96 MB.

NBA.com does not answer the server, probably because of where it is. So your own computer downloads the data, and sends the finished database to the
server, where visitors see it at once. For the same reason the scores of games being played are missing online.

The first time, on a server with Docker, that Caddy, and the domain pointing at it:

```sh
git clone https://github.com/asbjorngosvig/TheStatsMerchant.git ~/thestatsmerchant
cd ~/thestatsmerchant/deploy
docker compose build
```

Then send the data from your own computer, which must be able to log in with an SSH key. Write the server in `deploy/.env`, which is not in git, as
`DEPLOY_HOST=user@server`:

```powershell
backend\.venv\Scripts\python deploy\publish.py
```

It downloads what is new, checks it and sends it. Run `python -m nbastats.history` once before, as described [above](#earlier-seasons-and-careers), or
the earlier seasons are missing online. Data with errors is not sent, and the server refuses a database that is damaged, older, or has fewer games, seasons or tables
than its own. To send one anyway, for example an old backup, pipe it to `python -m nbastats.load --allow-older` in the container, as `publish.py` does. `--no-download` only sends what is there, and other options, such as `--force`, go to the download job.

Last, on the server, start it with `docker compose up -d --wait`. Copy `deploy/site.caddy` to where the shared Caddy reads its sites, and
reload that. It expects shared settings there called `common`.

New versions go online by themselves: every five minutes the server looks for a new `main`, and takes it when all tests on GitHub have passed.
If it does not build or start, the version before it comes back. The server then waits for the next one, but tries a failed build again every hour, because
a download may have failed. To turn this on, make the folder with `mkdir -p ~/logs`, and add this line with `crontab -e`:

```
*/5 * * * * $HOME/thestatsmerchant/deploy/deploy.py >> $HOME/logs/thestatsmerchant.log 2>&1
```

Only the code comes this way. A version that needs new data shows it after the next `publish.py`.

| Command on the server, in `~/thestatsmerchant` | Effect |
|---|---|
| `deploy/deploy.py --now` | Puts the newest `main` online at once, without waiting for its tests on GitHub, also one that failed before |
| `tail ~/logs/thestatsmerchant.log` | Which versions went online, and why one did not |
| `cd deploy && docker compose logs api` | Messages of the API |

The containers keep no list of visits. Only errors are in their logs, without addresses of visitors. The shared Caddy tells `web` who
a visitor is. It keeps no list of ordinary visits either, but a request that fails there is logged with the visitor's address, in a log that is limited by size and not by time.
The page about privacy says so, and must change if this does.

## Testing

Run everything a change must pass (lint, tests and at least 90% coverage for the backend; lint,
types, tests, coverage and build for the website; the browser tests; and the containers for the server, which need Docker):

```powershell
.venv\Scripts\python check.py
```

`check.py backend`, `check.py website`, `check.py browser` and `check.py containers` run one part. All of it runs on
GitHub for every branch. `check.py quick` runs before every push: the style of all code, and the types and build of the website. The tests run on GitHub before a merge. Files that already passed are not checked again. On GitHub four computers share the browser tests (`BROWSER_PART=1/4`). Tests use fake data and cannot reach the network.

The browser tests open the finished website in the Chrome that is installed, with a made-up league
(`backend/tests/demo.py`). They check that every page fits screens from phone to desktop, is
accessible in dark and light mode and gives no errors, the most important ways to use the site, and
that it survives a "monkey" that clicks around at random. A failure leaves a picture in
`frontend/test-results`, and on GitHub also a recording. To look at the made-up league yourself, run `python tests/demo.py 8000` in
`backend/` and the website as usual.

GitHub also looks for weaknesses in the code and in the packages, on every change to `main` and
every week, and suggests new versions of the packages once a month (`.github/`).

Check that the downloaded data itself is complete and consistent:

```powershell
.venv\Scripts\python -m nbastats.validate
```

It compares game logs, schedule, standings, player totals, calculated stats and careers with each other, and looks for missing,
failed, incomplete or outdated datasets. It exits with code 1 if the data has errors.

## Project layout

| Path | Contents |
|---|---|
| `backend/nbastats/datasets.py` | Catalog of everything that is downloaded |
| `backend/nbastats/source.py` | NBA.com access, the only file that uses `nba_api` |
| `backend/nbastats/update.py` | Download job |
| `backend/nbastats/db.py` | Database storage |
| `backend/nbastats/calculate.py` | Calculates season stats and stores them |
| `backend/nbastats/history.py` | Downloads and calculates earlier seasons |
| `backend/nbastats/trophies.py` | Downloads championships, MVPs and other honors |
| `backend/nbastats/periods.py` | Points per quarter, part of the download job |
| `backend/nbastats/game.py` | Team and player stats of one game |
| `backend/nbastats/career.py` | Adds up careers |
| `backend/nbastats/calc/` | The formulas, without database access. `recent.py` is for the last ten games |
| `backend/nbastats/api.py` | The API |
| `backend/nbastats/nicknames.py` | Nicknames of teams and players, for the search |
| `backend/nbastats/lineup.py` | The order of the players in a lineup, from guard to center |
| `backend/nbastats/chances.py` | The chance of winning a game, from the scores of earlier games |
| `backend/nbastats/rating.py` | The ratings of players and teams |
| `backend/nbastats/pairs.py`, `backend/nbastats/answers.py` | The pairs of Pick a player, and how many picked each player |
| `backend/nbastats/awards.py` | Who can still win season awards |
| `backend/nbastats/validate.py` | Data checks |
| `backend/nbastats/load.py` | Puts a database that was sent to the server in place |
| `backend/check.py` | Runs all code checks, also for the website |
| `backend/tests/` | Tests |
| `frontend/src/lib/stats.ts` | The categories and columns of the stats tables |
| `frontend/src/lib/myteam.ts` | The team the visitor has chosen |
| `frontend/src/lib/pick.ts` | Pick a player: the next pair, sending the answer, and the visitor's results |
| `frontend/src/lib/period.ts` | The chosen season, and which stats exist for it |
| `frontend/src/lib/expected.ts` | Records beside the expected ones |
| `frontend/src/lib/diagram.ts`, `frontend/src/lib/picture.tsx`, `frontend/src/components/Diagrams.tsx` | The numbers, the image and the drawing of the diagrams |
| `frontend/src/lib/` | Loading from the API, dates, number formats, tiers, team colours |
| `frontend/public/logos/` | Our own drawings for the teams |
| `frontend/public/photos/`, `frontend/src/lib/photos.json` | Photos of players, and who took them under which license |
| `frontend/src/components/`, `frontend/src/pages/` | The parts of the site and its pages |
| `frontend/src/test/` | Website tests. `groups.json` lists the stats the API really offers, and where low is good |
| `frontend/browser/` | Tests of the finished website in Chrome, with the made-up league in `backend/tests/demo.py` |
| `deploy/` | Everything for the server, see [Deployment](#deployment). `publish.py` sends the data to it, and `deploy.py` puts new versions online. `test.py` starts it with the made-up league and checks it |
| `data/` | The database, and the answers in Pick a player. Not in git |
| `.github/`, `.githooks/` | Automatic checks on GitHub, quick ones before pushes, and suggested package updates |
| `.claude/launch.json` | Lets the Claude app start the API and the website |
| `AGENTS.md` | Leads other AI tools, such as OpenCode, to the same rules, and how to work here at the same time |
| `CLAUDE.md`, `.claude/agents/` | Workflow rules, the QA reviewer, and the monkey tester who tries to break the website |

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
  is kept. If the smaller number is right, `--allow-fewer` saves it. Empty responses are rejected
  too, except for player defensive play types that never had any rows, because NBA.com does not
  publish all of them.
- NBA.com's season totals can disagree with its own game logs. Game logs agree with the
  standings, so `calc_team` and `calc_player` are calculated from those.
- NBA.com's `*_RANK` columns are dropped, because ranks can be calculated. `standings`
  keeps its own rank columns.
- Points per quarter are only saved when they add up to the final score. Other games are asked for again on the next run, and
  `validate` warns about them. Preseason games and the NBA Cup final have quarters, but no player or team stats.
- The schedule is downloaded again on every run, because games are moved. A game is `live` in the
  database if it was being played during the last run.
- The scores of games being played are not saved. While a game is on and somebody has the website open, the API asks for
  NBA.com's scoreboard, at most once a minute for everybody together, and less often after failures. NBA.com only makes a new one
  about every ten minutes, so the website shows the time of the score. Without an answer it says "In progress".
  Games are asked for until 16 hours after the start. The API keeps a final score in memory after that, until the database has the
  result. When the API restarts it asks again, but not for games that are older, which say "Result to come" until the next update.

## Calculated stats

`calc_team` has one row per team and `calc_player` one row per player, per season and season
type. Only finished games count. Traded players have a single row: `TEAMS` lists their teams,
and everything that depends on the team is calculated per team and then combined.
`calc_team_last_10` and `calc_player_last_10` are the same for the last ten games, and only exist for seasons with game logs.

| Columns | Meaning and unit |
|---|---|
| `PTS`, `MIN` and other plain names | Season totals. A team's `MIN` counts all five players |
| `STOCKS` | Steals plus blocks, only for players |
| `*_PG`, `*_PER36`, `*_PER100` | Per game, per 36 minutes, per 100 team possessions |
| `OPP_*` | The opponents' stats against this team |
| `W_PCT`, `FG_PCT`, `FG3_PCT`, `FT_PCT`, `EFG_PCT`, `TS_PCT` | Fractions, 0.5 is 50% |
| `FG3A_RATE`, `FTA_RATE`, `FTM_RATE` | Per field goal attempt. `FTM_RATE` is the free throw factor of the four factors |
| `USG_PCT`, `AST_PCT`, `TOV_PCT`, `OREB_PCT`, `DREB_PCT`, `REB_PCT`, `STL_PCT`, `BLK_PCT` | **0-100**, unlike the downloaded tables |
| `POSS`, `PACE` | Estimated possessions, and possessions per 48 minutes |
| `ORTG`, `DRTG`, `NETRTG` | Points per 100 possessions. `ADJ_*` is corrected for the opponents |
| `MOV`, `SOS`, `SRS` | Points per game. SRS = MOV + SOS |
| `EXPECTED_W`, `EXPECTED_L` | From points scored and allowed, exponent 14 |
| `PER`, `OWS`, `DWS`, `WS`, `WS_PER48` | League average PER is 15. Win Shares are in wins |
| `OBPM`, `DBPM`, `BPM`, `VORP` | BPM is points per 100 possessions above average |
| `BPM_POSITION`, `BPM_ROLE` | Estimates used by BPM: 1 is point guard or creator, 5 is center or receiver |

`player_history` has one row per player for each earlier regular season: games, minutes, possessions, box score totals
and BPM. It has everyone who played, so that a player who returns to the league has a career at once. The seasons
are also in `calc_team` and `calc_player`, where `FORM` is what the rating of a team needs from its last ten games. `all_players`
has the name, position, size and draft of everyone who ever played. Careers are regular season only and are added up when they are shown: percentages come from the total
number of shots, and BPM is the average weighted by possessions. If one of a player's seasons is missing, no career is shown.
Career minutes can differ from NBA.com's by a few, because the game logs have whole minutes.

A stat that cannot be calculated, such as FT% without attempts, is empty (`NULL`).

The formulas are those published by Basketball Reference; each file in `calc/` links to its
source. Results differ slightly from that site:

- BPM is calculated over the season. Basketball Reference adds up single games, which its
  author says can differ by 0.5 or more, mostly for players who missed many games.
- NBA.com only lists players as guard, forward or center. BPM starts from those, which matters
  little after a few hundred minutes.
- Basketball Reference does not publish how it adjusts team ratings for opponents. `ADJ_*`
  applies the SRS method to points per 100 possessions.
- Minutes in the game logs are whole minutes, so a season total can be off by a few.

NBA.com counts possessions, and stats while a player is on the court, from play-by-play, and
includes team rebounds in rebound percentages. The calculated versions are box score estimates.

## Workflow

Each task gets its own branch, must pass the automated checks, is reviewed by a QA agent if it is more than a small change,
and is merged into `main` once approved. See [CLAUDE.md](CLAUDE.md).

## Data source and terms

[NBA.com's terms](https://www.nba.com/termsofuse) require attribution, and require the
NBA's consent for sites that feature a regularly updated stats database. Read them before
publishing anything built with this project.
