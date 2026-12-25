import type { Kind } from "./api"

/** From which percentile, rounded as it is shown, each tier starts, best first. */
export const TIERS = [
  { name: "S+", from: 97, color: "var(--tier-sp)" }, { name: "S", from: 90, color: "var(--tier-s)" },
  { name: "A", from: 70, color: "var(--tier-a)" }, { name: "B", from: 40, color: "var(--tier-b)" },
  { name: "C", from: 15, color: "var(--tier-c)" }, { name: "D", from: 0, color: "var(--tier-d)" },
] as const
export type Tier = (typeof TIERS)[number]

export const tierOf = (percentile: number | null | undefined): Tier | undefined =>
  percentile == null ? undefined : TIERS.find((t) => Math.round(percentile) >= t.from)

/** The one stat that decides the tier of a player or team. */
export const TIER_STAT: Record<Kind, { stat: string; why: string }> = {
  players: { stat: "BPM", why: "Tiers come from Box Plus/Minus, compared to everyone who plays regularly" },
  teams: { stat: "ADJ_NETRTG", why: "Tiers come from net rating, adjusted for opponents" },
}
