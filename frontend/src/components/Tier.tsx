import type { ReactNode } from "react"
import { Link } from "react-router"
import type { Stat } from "../lib/api"
import { format, ordinal } from "../lib/format"
import { tierOf, type Tier } from "../lib/tiers"

const SIZES = { small: "h-6 w-7 text-[12px]", big: "h-14 w-14 text-[24px]" }

/** The badge with the letter, from the overall rating. Its bottom is pointed, like a pennant. */
export function TierBadge({ rating, size = "small" }: { rating: number | null | undefined; size?: keyof typeof SIZES }) {
  const tier = tierOf(rating)
  if (!tier) return <span className="text-soft" title="Not enough minutes for a rating">–</span>
  return (
    <span title={`${tier.name} tier, overall rating ${Math.round(rating!)} of 100`}
      style={{ background: tier.name === "S+" ? "var(--badge-top)" : tier.color, color: tier.from >= 40 ? "#14121f" : "var(--on-tier-d)", clipPath: "polygon(0 0, 100% 0, 100% 78%, 50% 100%, 0 78%)" }}
      className={`inline-flex shrink-0 items-center justify-center rounded-t-[4px] pb-0.5 leading-none font-extrabold ${SIZES[size]}`}>
      {tier.name}
    </span>
  )
}

/** The badge and the number behind it, for the top of a page. */
export function OverallRating({ stat }: { stat: Stat | undefined }) {
  if (stat?.value == null) return null
  return (
    <Link to="/ratings" className="group flex items-center gap-3" title="See how the ratings work">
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

/** A number in the colour of its tier. The middle tiers are plain, so that good and bad ones stand out.
 *  The `better` of two is the heaviest. */
export function Rated({ percentile, tier = tierOf(percentile), better = false, children }: { percentile?: number | null; tier?: Tier; better?: boolean; children: ReactNode }) {
  if (!tier) return <>{children}</>
  const fontWeight = better ? 800 : tier.name === "S+" ? "var(--weight-top)" : tier.from >= 70 ? undefined : tier.name === "F" ? "var(--weight-low)" : "var(--weight-middle)"
  return <span className={tier.from >= 70 ? "font-bold" : ""} style={{ color: tier.text, fontWeight }}>{children}</span>
}

const signColor = (sign: string) => (/^[+W]/.test(sign) ? "text-good" : /^[−L]/.test(sign) ? "text-bad" : "")

/** A difference: green above zero and red below it, judged by what is shown, so 0.0 is neither. `whole` is for points in a game. */
export function Signed({ value, whole = false }: { value: unknown; whole?: boolean }) {
  const text = format(value, "signed")
  return <span className={`font-bold ${signColor(text)}`}>{whole ? text.replace(".0", "") : text}</span>
}

/** Wins or losses in a row, such as "W 4", in the colours of a win and a loss. */
export const Streak = ({ text }: { text: string }) => <span className={`font-bold ${signColor(text)}`}>{text}</span>
