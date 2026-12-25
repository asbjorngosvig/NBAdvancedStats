/** Where each tier starts, best first. The badge of a player or team follows `rating`, their overall rating from 0 to 100.
 *  The colour of a single stat follows `from`, the percentile in that stat. Both are rounded as they are shown. */
export const TIERS = [
  { name: "S+", from: 97, rating: 85, color: "var(--tier-sp)" }, { name: "S", from: 90, rating: 75, color: "var(--tier-s)" },
  { name: "A", from: 70, rating: 60, color: "var(--tier-a)" }, { name: "B", from: 40, rating: 40, color: "var(--tier-b)" },
  { name: "C", from: 15, rating: 20, color: "var(--tier-c)" }, { name: "D", from: 0, rating: 0, color: "var(--tier-d)" },
] as const
export type Tier = (typeof TIERS)[number]

export const tierOf = (percentile: number | null | undefined): Tier | undefined =>
  percentile == null ? undefined : TIERS.find((t) => Math.round(percentile) >= t.from)

export const tierOfRating = (rating: number | null | undefined): Tier | undefined =>
  rating == null ? undefined : TIERS.find((t) => Math.round(rating) >= t.rating)

/** The stat behind the badge of a player or team. */
export const RATING = "RATING"

/** The tier that colours a stat. The rating has its own limits, so that it always matches the badge. */
export const tierOfStat = (stat: string, value: unknown, percentile: number | null | undefined): Tier | undefined =>
  stat === RATING && typeof value === "number" ? tierOfRating(value) : tierOf(percentile)
