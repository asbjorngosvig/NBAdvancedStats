import { Page } from "../components/Page"
import { TIERS } from "../lib/tiers"

// The same weights as in backend/nbastats/rating.py.
export const PARTS: { name: string; intro: string; parts: [number, string, string][] }[] = [
  { name: "Players", intro: "Players are compared to everyone who plays at least 10 minutes per team game. The others get no rating.", parts: [
    [25, "Impact while playing", "Box Plus/Minus. It counts less for players with few minutes, whose numbers are less certain."],
    [25, "Value over the season", "Half VORP and half Win Shares. These grow with every game, so being available counts too."],
    [25, "Role on offense", "Points scored plus half the points from assists, minus turnovers, per game. It rewards those who carry an offense."],
    [15, "Box score", "PER, which sums up everything in the box score per minute."],
    [10, "Team with and without", "How much better the team is with the player on the court. It sees what the box score misses, but depends on teammates, so it counts the least. It is pulled towards zero for players with few minutes."]] },
  { name: "Teams", intro: "Teams are compared to the rest of the league.", parts: [
    [50, "Strength", "Points better than opponents per 100 possessions, adjusted for how strong those opponents were."],
    [35, "Record", "Share of games won."],
    [15, "Form", "Average margin in the last ten games, adjusted for opponents."]] },
]

export function RatingsPage() {
  return (
    <Page title="How the ratings work" text="No single stat tells how good a player or team is. The rating combines several into one number from 0 to 100, where 50 is average.">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {PARTS.map(({ name, intro, parts }) => (
          <section key={name} className="panel p-5">
            <h2>{name}</h2>
            <p className="mt-1 text-soft">{intro}</p>
            <ul className="mt-4 flex flex-col gap-4">
              {parts.map(([weight, part, text]) => (
                <li key={part} className="grid grid-cols-[52px_1fr] gap-x-3">
                  <strong className="text-[20px] leading-tight tabular-nums">{weight}%</strong>
                  <div><h3 className="font-bold">{part}</h3><p className="text-soft">{text}</p></div>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <section className="panel p-5">
          <h2>Tiers</h2>
          <p className="mt-1 text-soft">The badge next to a name comes from the rating. There is no fixed number of places in a tier, so three teams can be S+ in one month and none in the next.</p>
          <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
            {TIERS.map((t, i) => (
              <li key={t.name} className="flex items-center gap-2">
                <span aria-hidden className="size-3 rounded-[3px]" style={{ background: t.color }} /><strong>{t.name}</strong>
                <span className="text-soft">{i === 0 ? `${t.rating} and up` : `${t.rating} to ${TIERS[i - 1].rating - 1}`}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="panel p-5">
          <h2>Good to know</h2>
          <p className="mt-1 text-soft">The weights are our own judgement, so players a point or two apart are equally good for all practical purposes. In the first 15 games of a season the ratings stay closer to 50, because little is known yet. The rating only knows this season, and defense is harder to measure than offense.</p>
          <p className="mt-3 text-soft">Colours on single stats, such as points or rebounds, are something else: they show the percentile in that stat alone.</p>
        </section>
      </div>
    </Page>
  )
}
