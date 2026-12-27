import { NameLink } from "../components/Names"
import { Page } from "../components/Page"
import { TierBadge } from "../components/Tier"
import { useApi, type Table } from "../lib/api"
import { RATING, RATINGS, TIERS, tierOf } from "../lib/tiers"

// The same weights as in backend/nbastats/rating.py.
export const PARTS: { name: string; parts: [number, string, string][] }[] = [
  { name: "Offense", parts: [
    [30, "Creation", "Points and assists per game."],
    [15, "Scoring", "Points per game beyond what a poor shooter would get from the same shots."],
    [20, "Impact while playing", "How much the player's box score is worth per possession."],
    [15, "Value over the season", "Wins added on offense. Every game played counts."],
    [20, "Team with and without", "How much more the team scores with the player on the court."]] },
  { name: "Defense", parts: [
    [35, "Impact while playing", "How much the player's defensive box score is worth per possession."],
    [25, "Shots defended", "How much worse opponents shoot against the player."],
    [20, "Value over the season", "Wins added on defense."],
    [20, "Team with and without", "How much less opponents score with the player on the court."]] },
  { name: "Teams", parts: [
    [50, "Strength", "Points better than opponents per 100 possessions. Adjusted for how good they were."],
    [35, "Record", "Share of games won."],
    [15, "Form", "Average margin in the last ten games."]] },
]

const WORDS = ["Exceptional", "Elite", "Great", "Good", "Below average", "Weak", "Poor"]

function Scale() {
  return (
    <section className="panel mb-4 p-5" aria-label="The scale">
      <ul className="grid grid-cols-1 gap-x-2 gap-y-2.5 sm:grid-cols-7">
        {TIERS.map((t, i) => (
          <li key={t.name} className="flex items-center gap-3 sm:flex-col sm:gap-1.5 sm:text-center">
            <TierBadge rating={Math.max(t.from, 1)} size="big" />
            <strong className="tabular-nums max-sm:w-16">{i === 0 ? `${t.from}+` : t.from ? `${t.from}–${TIERS[i - 1].from - 1}` : `0–${TIERS[i - 1].from - 1}`}</strong>
            <span className="text-soft">{WORDS[i]}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The best player right now, to show how the two halves become one number. */
function Example() {
  const best = useApi<Table>(`/players?columns=${RATINGS}&sort=${RATING}&limit=1`).data?.rows[0]
  const [overall, offense, defense] = RATINGS.map((r) => best?.[r])
  const known = typeof overall === "number" && typeof offense === "number" && typeof defense === "number"
  const number = (label: string, value: number, big = false) => (
    <div className="text-center"><dd className={`leading-none font-bold tabular-nums ${big ? "text-[40px]" : "text-[30px]"}`} style={{ color: tierOf(value)!.text }}>{Math.round(value)}</dd><dt className="mt-1 caps">{label}</dt></div>
  )
  return (
    <section className="panel mb-4 flex flex-wrap items-center justify-between gap-x-10 gap-y-5 p-5">
      <div className="max-w-[460px]">
        <h2>Players have an offensive and a defensive rating</h2>
        <p className="mt-1 text-soft">Together they make the overall rating, where offense counts a bit more.</p>
      </div>
      {best && known && (
        <div className="max-sm:w-full">
          <p className="mb-3 text-center text-[13px] text-soft">The best right now: <NameLink kind="players" id={best.id} className="text-ink">{best.name}</NameLink></p>
          <dl className="flex items-center justify-center gap-5 max-sm:gap-3">
            {number("Offense", offense)}<span aria-hidden className="text-[22px] text-soft">+</span>{number("Defense", defense)}<span aria-hidden className="text-[22px] text-soft">=</span>{number("Overall", overall, true)}
          </dl>
        </div>
      )}
    </section>
  )
}

export function RatingsPage() {
  return (
    <Page title="How the ratings work" text="Players and teams get a number from 0 to 100. The higher the better, and 50 is average.">
      <Scale />
      <Example />
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        {PARTS.map(({ name, parts }) => (
          <section key={name} className="panel p-5">
            <h2>{name === "Teams" ? "What counts for teams" : `What counts on ${name.toLowerCase()}`}</h2>
            <ul className="mt-4 flex flex-col gap-4">
              {parts.toSorted(([a], [b]) => b - a).map(([weight, part, text]) => (
                <li key={part}>
                  <div className="flex items-baseline justify-between gap-3"><h3 className="font-bold">{part}</h3><span className="font-bold tabular-nums">{weight}%</span></div>
                  <div aria-hidden className="my-1.5 h-1.5 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-accent" style={{ width: `${weight}%` }} /></div>
                  <p className="text-[14px] text-soft">{text}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <section className="panel p-5">
        <h2>Good to know</h2>
        <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-soft">
          <li>Players need at least 10 minutes per team game to get a rating.</li>
          <li>Ratings stay close to 50 in the first 15 games of a season.</li>
          <li>A point or two makes no real difference.</li>
          <li>Colors on other stats, such as points, show how good that one number is compared to the league.</li>
        </ul>
      </section>
    </Page>
  )
}
