// The whole website with a made-up API, shared by the tests of the pages.
import { act, cleanup, configure, render, screen, within } from "@testing-library/react"
import { MemoryRouter, useLocation, useNavigate } from "react-router"
import { afterEach, beforeAll, beforeEach, vi } from "vitest"
import { App } from "../App"
import { forgetLive } from "../lib/live"
import { forgetMyTeam } from "../lib/myteam"
import { clearAnswers, type Game, type GameDetails, type GameSide } from "../lib/api"
import { addDays, visitorDay } from "../lib/dates"

export const today = visitorDay()
export const side = (id: number, score: number | null = null) => ({ id, team: `T${id}`, name: `Team ${id}`, score, wins: 9, losses: 6 })
export const game = (date: string, changes: Partial<Game> = {}): Game => ({
  id: `g-${date}`, type: "Regular Season", date, start: `${date}T17:00:00Z`, status: "scheduled", status_text: "7:00 pm ET",
  label: null, sub_label: null, series: null, if_necessary: false, arena: "Arena", city: "City", neutral: false, national_tv: null,
  home: side(1), away: side(2), ...changes,
})
export const GAMES = [
  game(addDays(today, -1), { status: "final", status_text: "Final/OT", home: { ...side(1, 101), top_scorers: [{ id: 11, name: "Ann Čapek", points: 31 }] },
    away: { ...side(2, 99), top_scorers: [{ id: 12, name: "Bo Berg", points: 24 }, { id: 13, name: "Cy Young", points: 24 }] } }),
  game(addDays(today, 2)),
]
const LINE = { MIN: 30, REB: 9, OREB: 2, DREB: 7, AST: 4, STL: 1, BLK: 0, TOV: 3, PF: 2, FGM: 10, FGA: 20, FG3M: 3, FG3A: 8, FTM: 0, FTA: 0, FG_PCT: 0.5, FT_PCT: null, TS_PCT: 0.55 }
const playedSide = (id: number, score: number, periods: number[], who: [id: number, name: string, points: number, plusMinus: number][], stats: object = {}): GameSide => ({
  ...side(id, score), record: { wins: 4, losses: id }, periods, stats: { ...LINE, PTS: score, MIN: 265, PACE: 98, ORTG: score + 5, ...stats },
  players: who.map(([player, name, PTS, PLUS_MINUS]) => ({ id: player, name, stats: { ...LINE, PTS, PLUS_MINUS, USG_PCT: 25.5 } })) })
/** The page of the finished game in GAMES. */
export const PLAYED: GameDetails = { ...GAMES[0], season: "2026-27",
  away: playedSide(2, 99, [20, 20, 25, 25, 9], [[12, "Bo Berg", 24, -2]], { TOV: 12, FG_PCT: 0.45 }), home: playedSide(1, 101, [30, 20, 20, 20, 11], [[11, "Ann Čapek", 31, 6]], { TOV: 9 }),
  meetings: [{ ...game("2026-11-02", { status: "final", home: side(2, 90), away: side(1, 110) }), season: "2026-27" },
    { ...game("2026-05-01", { status: "final", type: "Playoffs", home: side(1, 88), away: side(2, 80) }), season: "2025-26" }] }
export const stat = (value: number, percentile: number | null) => ({ value, rank: percentile == null ? null : 1, of: 30, percentile })
export const PLAYERS = [
  { id: 11, name: "Ann Čapek", team_id: 1, team: "T1", position: "G", PTS_PG: 20, PTS_PER36: 21, TOV_PG: 3, PTS: 917, BPM: 5, RATING: 91.6, OFFENSE_RATING: 95, DEFENSE_RATING: 83.7, GP: 30, FG3_PCT: 0.4, percentiles: { PTS_PG: 100, TOV_PG: 0, BPM: 98, GP: 60, FG3_PCT: 70, RATING: 98, OFFENSE_RATING: 97, DEFENSE_RATING: 90 } },
  { id: 12, name: "Bo Berg", team_id: 2, team: "T2", position: "C", PTS_PG: 30, PTS_PER36: 19, TOV_PG: 1, BPM: null, FG3_PCT: 1, percentiles: { PTS_PG: 50, TOV_PG: 100 } },
]
const EXTRA = [{ id: 12, name: "Bo Berg", team_id: 2, team: "T2", position: "C", PASSES_MADE: 50, percentiles: { PASSES_MADE: 90 } }] // 11 is not in it
/** What the tests can change about the made-up API. */
export const fake = {
  asked: [] as string[], sent: [] as unknown[], down: false, extraGames: [] as Game[], noGames: false, ranks: [1],
  broken: /^$/, // addresses that fail
  replies: {} as Record<string, unknown>, // instead of the usual answer of an address
  game: null as GameDetails | null, noScores: false, // games that are in the log but not in the schedule yet
}

export const SEASONS = [["2026-27", true], ["2025-26", false], ["2003-04", false]].map(([season, now]) => ({ season, season_type: "Regular Season", complete: now, last_10: now }))
const OLD = { id: 14, name: "Old Timer", team_id: 1, team: "T1", position: "F", PTS_PG: 28, BPM: 9, GP: 80, percentiles: { PTS_PG: 100, BPM: 99, GP: 95 } }
/** The last ten games, and earlier seasons. Only the calculated stats exist, and players have no rating. */
function otherGames(path: string, q: URLSearchParams, season: { season: string | null; last_10?: boolean }): unknown {
  if (q.get("group") && q.get("group") !== "calculated") return undefined
  if (/\bRATING\b/.test(q.get("columns") ?? "") && (season.last_10 || path === "/api/players")) return undefined
  const about = { ...season, qualified: true, seasons: ["2026-27", "2025-26"], teams_this_season: ["T1"], draft: { year: 2020, round: 1, pick: 3 } }
  switch (path) {
    case "/api/players": return { ...season, rows: season.last_10 ? [{ ...PLAYERS[0], RATING: undefined, PTS_PG: 41, GP: 10 }] : [OLD] }
    case "/api/teams": return { ...season, rows: [{ ...side(1), NETRTG: 1.5, W: 8, RATING: season.last_10 ? undefined : 90 }] }
    case "/api/search": return { teams: [], players: season.last_10 ? [PLAYERS[0]] : [OLD].filter((p) => p.name.toLowerCase().includes(q.get("q")!)) }
    case "/api/players/11": return season.season === "2003-04" ? { ...about, id: 11, name: "Ann Čapek", team: null, team_id: null, position: "G", teams_this_season: [], stats: {} }
      : { ...PLAYERS[0], RATING: undefined, ...about, stats: { GP: stat(10, 60), MIN_PG: stat(33, 80), PTS_PG: { ...stat(41, 100), rank: 1, of: 300 } }, career: { seasons: 6, games: 400, stats: { PTS_PG: 21, PTS: 9000 } } }
    case "/api/players/14": return { ...OLD, ...about, seasons: ["2025-26"], team: season.last_10 ? null : "T1", team_id: season.last_10 ? null : 1, stats: season.last_10 ? {} : { GP: stat(80, 95), PTS_PG: stat(28, 100) } }
    case "/api/teams/1": return { ...side(1), ...season, standing: season.last_10 ? { conference: "East", division: "Atlantic", conference_rank: 2, record: "9-6", home: "5-2", road: "4-4", last_10: "6-4", streak: "W 2" } : null,
      stats: { GP: stat(10, 50), W: stat(8, 90), L: stat(2, 90), NETRTG: stat(1.5, 60), ...(!season.last_10 && { RATING: stat(90, 97) }) } }
    case "/api/players/11/games": case "/api/teams/1/games": return { rows: season.last_10 ? [{ GAME_ID: "2", GAME_DATE: "2026-12-23", START_UTC: null, MATCHUP: "T1 vs. T2", WL: "W", PTS: 31, TEAM_SCORE: 120, OPP_SCORE: 111, MIN: 30, FGM: 10, FGA: 20, PLUS_MINUS: 12 }] : [] }
  }
  return undefined
}

function answer(url: string): unknown {
  const { pathname: path, searchParams: q } = new URL(url, "http://site")
  const season = { season: "2026-27", season_type: "Regular Season" }
  if (path === `/api/games/${fake.game?.id}`) return fake.game
  if (path in fake.replies) return fake.replies[path]
  if (path === "/api/status") return { seasons: SEASONS }
  if (path === "/api/spread/teams") return { ranked: [[1, 4], [3, 1], [2, -2]], average: 1 }
  if (path === "/api/spread/players") return { ranked: [[12, 30], [11, 20], [15, 10]], average: 20 }
  const last = q.get("last_10") === "true", asked = q.get("season")
  if (path.startsWith("/api/schedule") || path.startsWith("/api/standings")) { if (last || asked) return undefined }
  else if (asked && !SEASONS.some((s) => s.season === asked)) return undefined
  else if (last || (asked && asked !== "2026-27")) return otherGames(path, q, last ? { ...season, last_10: true } : { ...season, season: asked })
  switch (path) {
    case "/api/schedule": {
      const rows = [...(fake.noGames ? [] : GAMES), ...fake.extraGames].filter((g) => g.date >= q.get("start")! && g.date <= q.get("end")! && (!q.get("status") || g.status === q.get("status")))
        .sort((a, b) => (a.start ?? a.date).localeCompare(b.start ?? b.date))
      return { season: "2026-27", total: rows.length, rows }
    }
    case "/api/players": {
      const rows = q.get("group") && q.get("group") !== "calculated" ? EXTRA : PLAYERS
      return { ...season, rows: rows.filter((r) => !q.get("position") || ("position" in r && r.position === q.get("position")))
        .filter((r) => q.get("award_eligible_only") !== "true" || r.id !== 12)
        .filter((r) => !q.get("team_id") || String(r.team_id) === q.get("team_id"))
        .filter((r) => !q.get("conference") || (r.team_id === 1) === (q.get("conference") === "East"))
        .filter((r) => { const age = r.id === 11 ? 25 : 31; return age >= Number(q.get("min_age") ?? 0) && age <= Number(q.get("max_age") ?? 99) }) }
    }
    case "/api/teams": if (q.get("group") === "track_defense") return { ...season, rows: [1, 2].map((id) => ({ ...side(id), DEF_RIM_FG_PCT: 0.5 + id / 10, percentiles: { DEF_RIM_FG_PCT: 100 * (2 - id) } })) }
      return { ...season, rows: [{ ...side(1), NETRTG: 4.2, DRTG: 115, W: 9 }, { ...side(2), NETRTG: -3, DRTG: 105, W: 6 }] }
    case "/api/best-games": return { rows: [] }
    case "/api/standings": return { rows: ["East", "West"].flatMap((conference, i) => fake.ranks.map((rank) => ({ ...side(i + 2 * rank - 1), conference, division: "D",
      conference_rank: rank, record: "9-6", home: "5-2", road: "4-4", last_10: "6-4", streak: "W 2", games_back: 0 }))) }
    case "/api/search": if (q.get("q") === "king") return { teams: [{ ...side(2), nickname: false }], players: [{ ...PLAYERS[0], nickname: true }] }
      if (q.get("q") === "twos") return { teams: [{ ...side(2), nickname: true }], players: [] }
      return { teams: [], players: PLAYERS.filter((p) => p.name.toLowerCase().includes(q.get("q")!) || (p.id === 11 && q.get("q") === "annie")) }
    case "/api/players/11": return { ...season, ...PLAYERS[0], teams_this_season: ["T3", "T1"], age: 25, number: "7", height: "6-8", weight: "230",
      college: "None", country: "Denmark", qualified: true, trophies: [{ name: "NBA champion", seasons: ["2024-25"] }, { name: "All-Star", seasons: ["2025-26", "2023-24"] }], draft: { year: 2020, round: 1, pick: 3 },
      stats: { GP: stat(30, 60), PTS_PG: { ...stat(20, 97), rank: 102, of: 303 }, TOV_PG: stat(3, 3), BPM: stat(5, null), RATING: stat(91.6, 98), OFFENSE_RATING: stat(95, 97), DEFENSE_RATING: stat(83.7, 90), FG3_PCT: stat(0.4, 70), BLK_PG: stat(1, null), STOCKS_PG: stat(2.5, 80) },
      career: { seasons: 7, games: 1500, stats: { PTS: 33000, PTS_PG: 22, STOCKS: 3000, STOCKS_PG: 2, FG_PCT: 0.5, FGM: 12000, FG3_PCT: null, FG3M: 0, TS_PCT: 0.6, BPM: -1.25 } } }
    case "/api/players/12": return { ...season, ...PLAYERS[1], teams_this_season: ["T2"], qualified: true, draft: { year: 2022, round: 2, pick: 40 }, stats: { GP: stat(17, 20), PTS_PG: stat(30, 99), TOV_PG: stat(1, 100), BPM: stat(5, 60), FG3_PCT: stat(0.35, 40) } }
    case "/api/players/14": return { ...season, ...OLD, team: null, team_id: null, seasons: ["2025-26"], teams_this_season: [], qualified: false, draft: { year: null, round: null, pick: null }, stats: {} }
    case "/api/players/13": return { ...season, ...PLAYERS[1], id: 13, name: "Cy Dahl", teams_this_season: ["T2"], qualified: false, draft: { year: null, round: null, pick: null }, career: { seasons: 1, games: 1, stats: {} }, stats: { MIN_PG: { value: 4, rank: null, of: null, percentile: null, would_be: 0.7 }, FG3_PCT: stat(1, null), BLK_PG: stat(2, null), PTS_PG: { ...stat(33.3, null), would_be: 98.7 } } }
    case "/api/teams/2": return { ...side(2), standing: null, stats: { W: stat(6, 20), NETRTG: stat(-3, 20) } }
    case "/api/teams/1": return { ...side(1), standing: { conference: "East", division: "Atlantic", conference_rank: 2, record: "9-6", home: "5-2", road: "4-4", last_10: "6-4", streak: "W 2" },
      stats: { W: stat(9, 80), NETRTG: stat(4.2, 80) } }
    case "/api/players/11/games": case "/api/teams/1/games": return { rows: [
      { GAME_ID: "2", GAME_DATE: "2026-12-23", START_UTC: "2026-12-23T17:00:00Z", MATCHUP: "T1 vs. T2", WL: "W", TEAM_SCORE: 113, OPP_SCORE: 104, PTS: 31, MIN: 30, FGM: 10, FGA: 20, PLUS_MINUS: 12 },
      { GAME_ID: "1", GAME_DATE: "2026-12-21", START_UTC: null, MATCHUP: "T1 @ T3", WL: "L", TEAM_SCORE: 90, OPP_SCORE: 98, PTS: 10, MIN: 30, FGM: 4, FGA: 20, PLUS_MINUS: -8 }].map((r) => fake.noScores ? { ...r, TEAM_SCORE: null, OPP_SCORE: null } : r) }
    case "/api/players/11/play-types": case "/api/teams/1/play-types": return { rows: [
      { PLAY_TYPE: "PRBallHandler", TYPE_GROUPING: "offensive", TEAM_ID: 1, PERCENTILE: 0.9, POSS: 5, POSS_PCT: 0.4, PPP: 1.02, EFG_PCT: 0.5, RANK: 21, OF: 213 },
      { PLAY_TYPE: "Postup", TYPE_GROUPING: "defensive", TEAM_ID: 1, PERCENTILE: 0.1, POSS: 5, POSS_PCT: 0.4, PPP: 0.9, EFG_PCT: 0.5 }] }
    case "/api/players/11/on-off": case "/api/teams/1/on-off": return { rows: [{ team_id: 1, team: "T1", player_id: 11, name: "Ann Čapek",
      on: { MIN: 500, NET_RATING: 6 }, off: null, net_difference: null, rank: null, of: 0 }] }
    case "/api/players/11/stats/shot_zones": case "/api/teams/1/stats/shot_zones": return { stats: {
      RESTRICTED_AREA_FGM: stat(30, 50), RESTRICTED_AREA_FGA: stat(60, 50), RESTRICTED_AREA_FG_PCT: stat(0.5, 50),
      MID_RANGE_FGM: stat(5, 50), MID_RANGE_FGA: stat(20, 50), MID_RANGE_FG_PCT: stat(0.25, 10) } }
    case "/api/teams/1/injuries": return { updated: "2026-12-23T17:30:00Z", rows: [{ id: 11, name: "Ann Čapek", position: "G", status: "Out", injury: "Left Knee Surgery" },
      { id: null, name: "New Man", position: null, status: "Questionable", injury: null }] }
    case "/api/teams/1/depth": return { rows: [{ position: "PG", players: [{ id: 11, name: "Ann Čapek", starts: 9, games: 10, status: "Out" }, { id: 12, name: "Bo Berg", starts: 1, games: 10, status: null }] },
      { position: "SG", players: [{ id: 13, name: "Cy Dahl", starts: 8, games: 10, status: null }] }] }
    case "/api/teams/1/lineups": return { rows: [{ GROUP_ID: "-11-12-", PLAYERS: [{ id: 11, name: "A. Čapek" }, { id: 12, name: "B. Berg" }], MIN: 44, OFF_RATING: 110, DEF_RATING: 100, NET_RATING: 10 }] }
  }
  return undefined
}

/** The page shown now. */
export let address = ""
function Address() {
  const navigate = useNavigate()
  back = () => act(() => { void navigate(-1) })
  go = (path) => { void navigate(path) }
  const { pathname, search } = useLocation()
  address = pathname + search
  return null
}
export const open = (path: string) => render(<MemoryRouter initialEntries={[path]}><App /><Address /></MemoryRouter>)
/** The back button of the browser. */
export let back = () => {}
/** A link to another page. */
export let go: (path: string) => void = () => {}
export const names = () => within(screen.getByRole("region", { name: /stats$/ })).getAllByRole("rowheader").map((r) => within(r).getAllByRole("link").at(-1)!.textContent) // after the team
export const cells = (name: RegExp) => within(screen.getByRole("row", { name })).getAllByRole("cell").map((c) => c.textContent)

configure({ asyncUtilTimeout: 5000 }) // on a busy computer

// The charts are slow to load the first time, which should not count as part of a test.
beforeAll(() => import("../pages/PlayerPage"), 60_000)

beforeEach(() => {
  clearAnswers(); forgetLive(); forgetMyTeam()
  Object.assign(fake, { asked: [], sent: [], down: false, extraGames: [], noGames: false, ranks: [1], broken: /^$/, game: PLAYED, noScores: false, replies: {} })
  window.scrollTo = () => {}
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", async (url: string, options?: RequestInit) => {
    fake.asked.push(url)
    if (options?.method === "POST") fake.sent.push(JSON.parse(String(options.body)))
    if (url.endsWith("abc")) return new Response("{}", { status: 422 })
    const fails = fake.down || fake.broken.test(url)
    const body = fails ? undefined : answer(url)
    return new Response(JSON.stringify(body ?? {}), { status: fails ? 503 : body ? 200 : 404 })
  })
})
afterEach(cleanup)
export const label = (day: string) => new RegExp(new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }))
export const gamesBar = () => within(screen.getByRole("region", { name: "Games by day" }))
