import { Link } from "react-router"
import { cardAddress } from "../lib/card-address"

/** The small button beside a game of a player, which leads to a card with that game. */
export const GameCardLink = ({ id, game, label }: { id: number | string; game: string; label: string }) => (
  <Link to={cardAddress(id, game)} aria-label={label} title="Make a card" className="relative z-1 inline-flex size-6 shrink-0 items-center justify-center rounded text-soft hover:bg-raised hover:text-accent">
    <CardIcon />
  </Link>
)

/** A picture with a person. */
export const CardIcon = () => (
  <svg aria-hidden viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
    <rect x="2.25" y="1.25" width="11.5" height="13.5" rx="2" /><circle cx="8" cy="5.6" r="1.7" /><path d="M5 11.5c.3-3.4 5.7-3.4 6 0" />
  </svg>
)
