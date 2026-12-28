import type { Trophy } from "../lib/api"
import { StatName } from "./StatName"

const GREAT = ["NBA champion", "MVP", "Finals MVP"]

/** Keeps a season like 2008-09 on one line. */
const together = (text: string) => text.replaceAll("-", "-\u2060")

const Cup = () => (
  <svg aria-hidden viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="var(--tier-top)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H3.5c0 3 1.2 4.6 3.8 5M17 6h3.5c0 3-1.2 4.6-3.8 5M12 14v5M8 20h8" />
  </svg>
)

/** The trophies of a player's whole career at the bottom of the card. Pressing one tells the seasons. */
export function Trophies({ trophies }: { trophies: Trophy[] }) {
  if (!trophies.length) return null
  return (
    <ul aria-label="Trophies" className="col-span-full flex flex-wrap gap-2 border-t border-line px-4 py-3.5">
      {trophies.map(({ name, seasons }) => (
        <li key={name} className="relative flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-[13.5px] font-bold hover:bg-raised">
          {GREAT.includes(name) && <Cup />}
          <StatName cover label={seasons.length > 1 ? `${seasons.length}× ${name}` : name} about={{ name: seasons.length > 1 ? `${seasons.length}× ${name}` : name, text: together(seasons.toReversed().join(", ")) }} />
        </li>
      ))}
    </ul>
  )
}
