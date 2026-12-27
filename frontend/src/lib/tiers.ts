/** Where each tier starts, best first. The badge of a player or team follows their overall rating from 0 to 100.
 *  The colour of a single stat follows the percentile in that stat. Both are rounded as they are shown.
 *  `color` is for badges and bars, `text` for numbers. */
export const TIERS = [
  { name: "S+", from: 97, color: "var(--tier-top)", text: "var(--text-top)" }, { name: "S", from: 90, color: "var(--tier-s)", text: "var(--text-s)" },
  { name: "A", from: 70, color: "var(--tier-a)", text: "var(--text-a)" }, { name: "B", from: 50, color: "var(--tier-b)", text: "var(--text-b)" },
  { name: "C", from: 40, color: "var(--tier-c)", text: "var(--text-c)" }, { name: "D", from: 30, color: "var(--tier-d)", text: "var(--text-d)" },
  { name: "F", from: 0, color: "var(--tier-f)", text: "var(--text-f)" },
] as const
export type Tier = (typeof TIERS)[number]

/** The tier of an overall rating or a percentile. */
export const tierOf = (value: number | null | undefined): Tier | undefined =>
  value == null ? undefined : TIERS.find((t) => Math.round(value) >= t.from)

/** The stat behind the badge of a player or team. */
export const RATING = "RATING"
export const RATINGS = [RATING, "OFFENSE_RATING", "DEFENSE_RATING"]

/** The tier that colours a stat. Ratings follow their value, so that they match the badge. */
export const tierOfStat = (stat: string, value: unknown, percentile: number | null | undefined): Tier | undefined =>
  tierOf(RATINGS.includes(stat) && typeof value === "number" ? value : percentile)
