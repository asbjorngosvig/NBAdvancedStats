/** share: a fraction shown as 58.3, percent: already 0-100, fraction: .583 */
export type Format = "whole" | "one" | "two" | "signed" | "share" | "percent" | "fraction"

const fixed = (n: number, digits: number) => {
  const text = n.toFixed(digits)
  return text.replace("-", Number(text) === 0 ? "" : "−") // never -0.0
}

export function format(value: unknown, as: Format): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "–"
  switch (as) {
    case "whole": return Math.round(value).toLocaleString("en-US").replace("-", "−")
    case "one": case "percent": return fixed(value, 1)
    case "two": return fixed(value, 2)
    case "share": return fixed(value * 100, 1)
    case "signed": return (Number(value.toFixed(1)) > 0 ? "+" : "") + fixed(value, 1)
    case "fraction": return fixed(value, 3).replace(/^(−?)0\./, "$1.")
  }
}

export const unit = (as: Format) => (as === "share" || as === "percent" ? "%" : "")

export function ordinal(n: number): string {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10]
  return `${n}${tail ?? "th"}`
}

/** Tint for a percentile: warm above the middle, blue below, nothing around it. */
export function tint(percentile: number | null | undefined, strength = 40): string | undefined {
  if (percentile == null) return undefined
  const away = Math.abs(percentile - 50) / 50
  const amount = Math.round(away ** 1.4 * strength)
  return amount < 2 ? undefined : `color-mix(in oklab, var(--${percentile > 50 ? "hot" : "cold"}) ${amount}%, transparent)`
}
