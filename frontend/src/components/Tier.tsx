import type { ReactNode } from "react"
import { tierOf, TIERS } from "../lib/tiers"

const SIZES = { small: "h-6 w-7 text-[12px]", big: "h-14 w-14 text-[24px]" }

/** The badge with the letter. Its bottom is pointed, like a pennant. */
export function TierBadge({ percentile, why, size = "small" }: { percentile: number | null | undefined; why: string; size?: keyof typeof SIZES }) {
  const tier = tierOf(percentile)
  if (!tier) return <span className="text-soft" title="No tier: too few minutes">–</span>
  return (
    <span title={`${tier.name} tier. ${why}`} style={{ background: tier.color, color: tier.from ? "#14121f" : "var(--on-tier-d)", clipPath: "polygon(0 0, 100% 0, 100% 78%, 50% 100%, 0 78%)" }}
      className={`inline-flex shrink-0 items-center justify-center rounded-t-[4px] pb-0.5 leading-none font-extrabold ${SIZES[size]}`}>
      {tier.name}
    </span>
  )
}

/** A number that stands out only if it is exceptional. With `always` it shows its tier in any case. */
export function Rated({ percentile, always = false, children }: { percentile: number | null | undefined; always?: boolean; children: ReactNode }) {
  const tier = tierOf(percentile)
  if (!tier) return <>{children}</>
  if (always || tier.from >= 90) {
    return <span className="-mr-1.5 inline-block rounded px-1.5 py-0.5 font-semibold" style={{ background: `color-mix(in oklab, ${tier.color} 30%, transparent)` }}>{children}</span>
  }
  return tier.from === 0 ? <span className="text-soft">{children}</span> : <>{children}</>
}

export function TierLegend() {
  return (
    <ul aria-label="Tiers" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-soft">
      {TIERS.map((t, i) => (
        <li key={t.name} className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: t.color }} />
          <strong className="text-ink">{t.name}</strong> {t.from ? `top ${100 - t.from}%` : `bottom ${TIERS[i - 1].from}%`}
        </li>
      ))}
    </ul>
  )
}
