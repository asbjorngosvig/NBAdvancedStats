# Make NBA stats easier to find

TheStatsMerchant’s biggest search problem is that a valid player page, a missing page and the sitemap all returned the same **721-byte HTML shell** in the pre-change checks on 28 December 2026 ([player](https://thestatsmerchant.com/players/201939), [sitemap](https://thestatsmerchant.com/sitemap.xml)). Google can run JavaScript, but discovering links and reading stats depends on rendering and successful data requests ([Google’s rendering guide](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics)). Start by serving useful HTML for core routes, publishing a real sitemap and returning accurate HTTP statuses. Then pilot dated player summaries that answer a specific question, starting with how a player’s last ten games compare with the season. **Index coverage and search demand are unknown**; use Search Console to decide how far to expand.

## What can be reused

Vite builds a React and TypeScript application. React Router already links tools, players and teams. JavaScript sets titles on navigation, but a crawler receiving the old HTML had no links to follow. No page-specific Open Graph tags or structured data appeared in the sampled responses. Keep the existing host, URLs, links, glossary and shareable filters. Use `/` for broad NBA stats searches, `/players` for player tables, `/teams` for team tables and `/leaders/players` for player leaders. Avoid creating a second set of keyword aliases.

FastAPI reads SQLite. [`db.py`](../backend/nbastats/db.py) indexes slices by season, competition and additional source dimensions. It supplies a `data_version` for invalidating cached results and `dataset_status` for checking freshness and errors. The [API](../README.md#api) already distinguishes complete seasons from calculated historical rows. Use those distinctions before promising game logs, splits or a full career. Check source terms before expanding distribution. Never derive page modification dates from the build clock.

The live [season inventory](https://thestatsmerchant.com/api/status) listed 24 regular seasons from 2003–04 through 2026–27. The earliest is marked incomplete and the latest complete. [Curry’s season endpoint](https://thestatsmerchant.com/api/players/201939/seasons) returned 18 rows. Use `calc_player`, `calc_team` and the existing career functions to generate compact summaries. The API caches up to five seasons and normally sends a five-minute cache lifetime. Test direct profile response times before adding database indexes.

The local production build measured about 150 kB compressed for the main JavaScript and 121 kB for the lazy player chunk. Caddy caches fingerprinted assets for a year. A single cold Chrome visit per page and width on the original live site gave these results, without network or CPU throttling:

| Page | Width | First byte | Largest paint | Sum of observed shifts |
|---|---:|---:|---:|---:|
| Home | 375 px | 427 ms | 1.40 s | 0.191 |
| Curry | 375 px | 398 ms | 2.00 s | 0.325 |
| Home | 1366 px | 392 ms | 1.10 s | 0.001 |
| Curry | 1366 px | 380 ms | 2.10 s | 0.223 |

Neither page overflowed the viewport. A second mobile trace showed the leader cards moving when `BestGames` in `HomePage.tsx` fills, and `Footer` disappearing below the fold when the player loads. Reserve space for the list while waiting and keep the footer below the initial viewport during profile loading. Retest short lists, empty days, failed requests and a slow connection. These are lab observations; shift sums do not apply CLS session windows and no interaction latency was measured.

## Days 1–30: Give each core route a useful first response

Keep **`https://thestatsmerchant.com`** as the preferred origin. HTTP already redirected with 308 and `www` with 301 ([host rules](../deploy/site.caddy)). Before changes, the sampled [team](https://thestatsmerchant.com/teams/1610612744), [player](https://thestatsmerchant.com/players/201939), [robots file](https://thestatsmerchant.com/robots.txt), sitemap and invented URL returned HTTP 200 with generic metadata, an empty app root and no canonical. The [Caddy fallback](../deploy/Caddyfile) left [React](../frontend/src/App.tsx) to recognize missing routes. That creates a **soft 404 risk**; only Search Console can establish which URLs Google classified that way ([Google’s guidance](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics)).

Use `frontend/vite.config.ts` and `frontend/index.html` to generate static HTML at build time. Start with `/`, `/players`, `/teams`, `/leaders/players`, `/leaders/teams`, `/glossary` and `/ratings`. Give each a specific title, description, absolute self-canonical, visible heading, short explanation and ordinary links to related tools. Reuse `frontend/src/pages/GlossaryPage.tsx` and `frontend/src/lib/explain.ts` for definitions; link true shooting to the relevant player table and back. Keep `frontend/src/components/Page.tsx` and `frontend/src/App.tsx` consistent with direct loads when users navigate. A table introduction can explain eligibility immediately; live rows still require data.

In `deploy/Caddyfile`, serve `/robots.txt` as plain text pointing to `https://thestatsmerchant.com/sitemap.xml`. Generate XML from the same preferred route list, omitting aliases, arbitrary filters and unreliable modification dates ([sitemap guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)). Preserve `/api/`, assets and valid deep links. Redirect `/leaders` to `/leaders/players` and `/compare` to `/compare/players`, retaining query strings. Return **HTTP 404** for unknown paths and missing files. A numeric ID requires a record lookup before declaring it missing.

**Release check:** test the built files and the deployed server with JavaScript disabled, then navigate with JavaScript enabled. Verify content, status, MIME type, links and a single correct canonical on each core route. Check that `/players/201939`, `/teams/1610612744` and valid `/games/:id` still load directly. Extend `frontend/browser/check.ts` and `frontend/browser/use.spec.ts`; include a made-up route and a missing asset in server checks.

## Days 31–60: Publish a small set of dated profiles

Start with `/players/:id` and `/teams/:id`, keeping existing IDs and adding browsable links from `frontend/src/pages/StatsPage.tsx` through `frontend/src/components/Names.tsx`. In `PlayerPage.tsx` and `TeamPage.tsx`, show the name, season, competition type, data cutoff, sample size and key figures in the initial HTML and after React loads. Generate summaries locally from the same snapshot and eligibility rules used by [the API](../backend/nbastats/api.py). Data publication and code deployment run separately on a [memory-constrained host](../README.md#L415). Refresh summaries and the sitemap together when either changes, check asset versions and retain the last good release if generation fails.

Use `frontend/src/components/SeasonTable.tsx` to link to distinct historical seasons. Consolidate equivalent sort or `view` variants, preserving `season` when it changes the answer. Give a supported historical season its own canonical only when its stats are available at that URL. Keep arbitrary comparison and diagram configurations shareable and outside the sitemap. Never put the home canonical in a shared profile shell ([canonical guidance](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls)).

**Expansion check:** compare raw HTML, rendered values and API results against the same fixture. Test active and inactive players, missing seasons, unknown IDs and API outages. Return 404 for confirmed missing records where the server can validate them; otherwise apply `noindex` only after confirmed absence. Keep temporary failures retryable. Measure generation time, storage and mobile time to first visible stats before expanding.

## Days 61–90: Test questions that benefit from context

[Basketball Reference](https://www.basketball-reference.com/leagues/NBA_2025_advanced.html) and [ESPN](https://www.espn.com/nba/stats/_/season/2025/seasontype/2) already offer broad season tables. Test narrower questions where the reader benefits from a denominator, comparison or qualifying rule. These examples reflect competitor page formats and [existing tools](../README.md#L287-L304). **Verify season coverage and filter support before publishing**; the examples establish neither search volume nor ranking difficulty.

| Query to test, in priority order | Competitor example | Destination and answer |
|---|---|---|
| Jokić true shooting last 10 vs season | [StatMuse](https://www.statmuse.com/nba/ask/nikola-jokic-ts-over-his-last-10-games) | `/players/:id` · `PlayerPage.tsx`: show both TS% figures, games, minutes and end date. Link to `/glossary`. |
| Wembanyama restricted area FG% | [NBA Stats](https://www.nba.com/stats/player/1641705/shooting) | `/players/:id` · `PlayerPage.tsx`: show makes, attempts and percentage for that zone only in seasons with shot data. |
| LeBron vs Curry 2015–16 true shooting percentile | [CraftedNBA](https://craftednba.com/players/comparison/lebron-james-vs-stephen-curry) | `/compare/players` · `ComparePage.tsx`: link to a saved comparison showing the season, peer group and threshold. |
| Eastern Conference scoring leaders under 25 | [ESPN](https://www.espn.com/nba/stats/player/_/stat/scoring/conference/6/table/offensive/sort/avgFreeThrowsMade/dir/asc) | `/players` · `StatsPage.tsx`: show a filtered table with age cutoff, scoring unit and eligibility. |

For outreach, publish a dated chart with a reproducible `/diagrams` link and a definition from `/glossary`. Offer a relevant example to a team newsletter. Check for an existing listing and submission rules at [Hoop Informatics](https://hoopinformatics.com/resource-database/) and [Awesome NBA Data](https://github.com/JovaniPink/awesome-nba-data) before suggesting the tool. Editorial interest and existing backlinks are unknown.

## Start measuring on day one without tracking visitors

Verify the domain via [DNS](https://support.google.com/webmasters/answer/9008080?hl=en), save the available baseline and submit the sitemap once it serves valid XML. Weekly, review sitemap errors, indexed pages, soft 404s and exclusions by route. Inspect a glossary page, leaderboard, player, team and season variant. Use the **live test** to check rendered headings, figures and links; use the **indexed report** for Google’s chosen canonical ([URL Inspection](https://support.google.com/webmasters/answer/9012289?hl=en)).

At each monthly review, compare equal periods for impressions, clicks and click-through rate by page, query and device. Record release dates and NBA calendar events alongside results. Investigate missing content before rewriting titles; when impressions appear, check whether the page answers the queries generating them. Search Console measures Google Search visibility and clicks, leaving on-site usage and other referrals unknown ([Search Console overview](https://developers.google.com/search/docs/monitor-debug/search-console-start)). Keep the [privacy commitment](../frontend/src/pages/PrivacyPage.tsx): no visitor scripts, search histories or new request logs.

Run repeatable cold mobile checks at the existing 360 and 375 px widths for first visible stats, layout shifts, interaction delay and access to horizontally scrolling tabs ([browser tests](../frontend/browser/use.spec.ts)). No field performance data, private Search Console reports or full database coverage audit informed this assessment. A successful live inspection cannot guarantee indexing or rankings ([technical requirements](https://developers.google.com/search/docs/essentials/technical)).

Use **non-branded Google clicks** as the primary measure. Exclude singular, plural, spaced and joined brand spellings in Search Console, recording the same filter each month. Anonymized queries mean this is an estimate. Track average position, query coverage, indexed URLs and external links alongside it. For mobile and desktop separately, aim for 75th-percentile LCP ≤ 2.5 seconds, INP ≤ 200 ms and CLS ≤ 0.1 using [field data](https://web.dev/articles/vitals) where available.

Add [structured data](https://developers.google.com/search/docs/appearance/structured-data/sd-policies) incrementally: `WebSite` for the home page, `BreadcrumbList` when visible navigation exists, and `Person` for verified player details. Reserve `Article` for published research and `Dataset` for an actual described dataset. Check rendered markup against visible content. No rich result is guaranteed.

## Conclusion

At day 90, expand the page type that readers find through relevant queries and that the site can keep accurate after each data refresh. If evidence is sparse, keep the pilot small and check discovery, rendering and data freshness before creating more URLs.
