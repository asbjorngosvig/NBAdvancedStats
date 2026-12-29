import catalog from "./leaderboards.json"

export const origin = "https://thestatsmerchant.com"

// One entry per public destination. Filters, shared diagrams and particular matchups stay out.
export const pages = new Map<string, [string, string]>([
  ["/", ["NBA Stats, Leaders and Advanced Analytics", "Explore NBA player and team stats, game scores, standings and ratings. Compare players across regular seasons."]],
  ["/players", ["NBA Player Stats and Advanced Statistics", "Sort NBA players by scoring, shooting, playmaking and advanced stats. Compare totals, per-game numbers and rates per 36 minutes or 100 possessions."]],
  ["/teams", ["NBA Team Stats and Ratings", "Compare NBA teams by scoring, shooting, defense and pace. Browse team totals and per-game stats by season."]],
  ["/leaders/players", ["NBA Player Stat Leaders", "See who leads the NBA in points, rebounds, assists and advanced stats. Explore leaders by season and position."]],
  ["/leaders/teams", ["NBA Team Stat Leaders", "Find the top NBA teams by scoring, shooting and other team stats for this season or an earlier regular season."]],
  ["/compare/players", ["NBA Player Comparison", "Compare NBA players side by side by season, from points and shooting percentages to advanced stats and league rankings."]],
  ["/compare/teams", ["NBA Team Comparison", "Compare NBA teams side by side by season, including scoring, efficiency and league rankings."]],
  ["/standings", ["NBA Standings and Expected Wins", "See NBA standings by conference and compare each team's record with its expected wins and losses."]],
  ["/schedule", ["NBA Schedule and Scores", "Browse NBA games by day, see local start times and scores, and open individual matchups and box scores."]],
  ["/glossary", ["NBA Stats Glossary", "Look up NBA player and team stats, including true shooting percentage, usage rate, PER, BPM and VORP."]],
  ["/ratings", ["How NBA Player and Team Ratings Work", "Learn how TheStatsMerchant rates NBA players and teams on a scale from 0 to 100 and assigns tiers from F to S+."]],
  ["/diagrams", ["NBA Stats Charts", "Chart NBA stats with scatter plots, bars and radar charts, or follow player careers season by season."]],
  ["/pick-a-player", ["Pick a Player: NBA Stats Game", "Choose between two NBA players by their stats, then reveal their names and see how others voted."]],
])

/** The backend writes the HTML of this page and lists it in profiles.xml, so it is not one of the pages above. */
export const DIRECTORY = "/players/directory"
const directory = ["NBA Player Directory", "Browse current and former NBA players by last name and see the regular seasons available for each player."]

export function metadata(path: string, search = "", fallback?: string) {
  const clean = path.replace(/\/+$/, "") || "/"
  const page = clean === DIRECTORY ? directory : pages.get(clean)
  const custom = clean !== DIRECTORY && [...new URLSearchParams(search).keys()].some(key => !/^(utm_.*|gclid|fbclid)$/i.test(key))
  const board = clean.match(/^\/leaders\/(players|teams)\/([a-z0-9-]+)(?:\/\d{4}-\d{2})?$/)
  if (board && fallback?.startsWith("NBA ")) {
    const entry = catalog.find(item => item.kind === board[1] && item.metric === board[2])
    if (entry) return { full: `${fallback} · TheStatsMerchant`, canonical: origin + clean,
      description: `${fallback}. ${entry.definition}` }
  }
  if (!custom && fallback && /^\/(players|teams)\/[1-9]\d*$/.test(clean)) {
    const detail = clean.startsWith("/players/") ? "points, assists, rebounds and shooting efficiency" : "record, scoring and team efficiency"
    return { full: `${fallback} NBA Stats · TheStatsMerchant`, canonical: origin + clean,
      description: `${fallback} NBA regular season stats: ${detail}.` }
  }
  const title = (!custom && page ? page[0] : fallback)
  const full = title ? `${title} · TheStatsMerchant` : "TheStatsMerchant"
  const canonical = page && !custom ? origin + clean : undefined
  const description = canonical && page ? page[1] : fallback ? `${fallback} on TheStatsMerchant.` : undefined
  return { full, canonical, description }
}
