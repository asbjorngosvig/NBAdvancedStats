import type { ReactNode } from "react"
import { Link } from "react-router"
import type { Stat } from "../lib/api"
import { ordinal } from "../lib/format"
import { tierOf, TIERS, type Tier } from "../lib/tiers"

const SIZES = { small: "h-6 w-7 text-[12px]", big: "h-14 w-14 text-[24px]" }

/** The badge with the letter, from the overall rating. Its bottom is pointed, like a pennant. */
export function TierBadge({ rating, size = "small" }: { rating: number | null | undefined; size?: keyof typeof SIZES }) {
  const tier = tierOf(rating)
  if (!tier) return <span className="text-soft" title="No rating: too few minutes">–</span>
  return (
    <span title={`${tier.name} tier, overall rating ${Math.round(rating!)} of 100`}
      style={{ background: tier.name === "Z" ? "var(--badge-z)" : tier.color, color: tier.from >= 40 ? "#14121f" : "var(--on-tier-d)", clipPath: "polygon(0 0, 100% 0, 100% 78%, 50% 100%, 0 78%)" }}
      className={`inline-flex shrink-0 items-center justify-center rounded-t-[4px] pb-0.5 leading-none font-extrabold ${SIZES[size]}`}>
      {tier.name}
    </span>
  )
}

/** The badge and the number behind it, for the top of a page. */
export function OverallRating({ stat }: { stat: Stat | undefined }) {
  if (stat?.value == null) return null
  return (
    <Link to="/ratings" className="group flex items-center gap-3" title="Several stats combined into one number from 0 to 100, where 50 is average">
      <TierBadge size="big" rating={stat.value} />
      <span className="leading-tight">
        <strong className="block text-[26px] leading-none tabular-nums">{Math.round(stat.value)}</strong>
        <span className="text-[12px] whitespace-nowrap text-soft group-hover:underline">{stat.rank ? `Rating, ${ordinal(stat.rank)} of ${stat.of}` : "Rating"}</span>
      </span>
    </Link>
  )
}

/** The two halves of a player's overall rating. */
export function RatingParts({ offense, defense }: { offense: Stat | undefined; defense: Stat | undefined }) {
  if (offense?.value == null || defense?.value == null) return null
  return (
    <dl className="grid grid-cols-[auto_auto] items-baseline gap-x-3 text-[14px]">
      {([["Offense", offense.value], ["Defense", defense.value]] as const).map(([name, value]) => [
        <dt key={name} className="text-soft">{name}</dt>,
        <dd key={`${name} value`} className="text-right font-bold tabular-nums">
          <span aria-hidden className="mr-1.5 inline-block size-2 rounded-full" style={{ background: tierOf(value)!.color }} />{Math.round(value)}
        </dd>,
      ])}
    </dl>
  )
}

/** A number in the colour of its tier. The middle tiers are plain, so that good and bad ones stand out. */
export function Rated({ percentile, tier = tierOf(percentile), children }: { percentile?: number | null; tier?: Tier; children: ReactNode }) {
  if (!tier) return <>{children}</>
  // The shadow makes the mark wider than the number without moving it.
  const mark = tier.name === "Z" ? { background: "var(--mark-z)", boxShadow: "0 0 0 3px var(--mark-z)", borderRadius: 2 } : {}
  return <span className={tier.from >= 70 ? "font-bold" : "font-medium"} style={{ color: tier.text, ...mark }}>{children}</span>
}

/** What the colours of single stats mean. Numbers have other shades than bars, because they must be easy to read. */
export function TierLegend({ of = "bars" }: { of?: "bars" | "numbers" }) {
  return (
    <ul aria-label="Colours of the stats" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-soft">
      {TIERS.map((t, i) => (
        <li key={t.name} className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: of !== "numbers" ? t.color : t.name === "Z" ? "var(--swatch-z)" : t.text }} />
          <strong className="text-ink">{t.name}</strong> {t.from ? `top ${100 - t.from}%` : `bottom ${TIERS[i - 1].from}%`}
        </li>
      ))}
      <li className="ml-auto flex gap-4"><Link to="/glossary" className="underline hover:text-ink">What the stats mean</Link><Link to="/ratings" className="underline hover:text-ink">How badges and ratings work</Link></li>
    </ul>
  )
}
