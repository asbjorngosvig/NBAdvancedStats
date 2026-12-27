import { Page } from "../components/Page"
import { TIERS } from "../lib/tiers"

// The same weights as in backend/nbastats/rating.py.
export const PARTS: { name: string; intro: string; parts: [number, string, string][] }[] = [
  { name: "Offense", intro: "For players. A good offensive player creates a lot, and does it efficiently.", parts: [
    [25, "Scoring", "Points per game beyond what a poor shooter would make of the same shots. Taking many shots only helps if enough of them go in, so it joins usage and true shooting in one number."],
    [25, "Role", "Points scored plus a bit more than one for each assist, per game. It rewards those who carry an offense. Turnovers follow from having the ball, so they only count in the next two parts."],
    [20, "Impact while playing", "Offensive Box Plus/Minus. It counts less for players with few minutes, whose numbers are less certain."],
    [15, "Value over the season", "Offensive Win Shares. They grow with every game, so being available counts too."],
    [15, "Team with and without", "How much more the team scores with the player on the court. It is pulled towards zero for players with few minutes."]] },
  { name: "Defense", intro: "For players. Defense leaves few traces in the box score, so almost half of this comes from other sources.", parts: [
    [35, "Impact while playing", "Defensive Box Plus/Minus, less for players with few minutes."],
    [25, "Shots defended", "How much worse opponents shoot than they usually do when this player is the closest defender, times the number of shots."],
    [20, "Value over the season", "Defensive Win Shares."],
    [20, "Team with and without", "How many fewer points the team allows with the player on the court."]] },
  { name: "Teams", intro: "Teams are compared to the rest of the league.", parts: [
    [50, "Strength", "Points better than opponents per 100 possessions, adjusted for how strong those opponents were."],
    [35, "Record", "Share of games won."],
    [15, "Form", "Average margin in the last ten games, adjusted for opponents."]] },
]

export const OFFENSE_SHARE = 75

export function RatingsPage() {
  return (
    <Page title="How the ratings work" text="No single stat tells how good a player or team is. The ratings combine several into numbers from 0 to 100, where 50 is average.">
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
          <h2>Overall rating and tiers</h2>
          <p className="mt-1 text-soft">A player's overall rating is {OFFENSE_SHARE}% offense and {100 - OFFENSE_SHARE}% defense, because offense can be measured better and differs more between players. Players are compared to everyone who plays at least 10 minutes per team game. The others get no rating.</p>
          <p className="mt-3 text-soft">In the end, every rating above 50 is moved closer to 100, so that the very best get above 90. An 80 becomes about 86, for example. This never changes the order, but it means that the overall rating can differ a little from {OFFENSE_SHARE}% of the offense and {100 - OFFENSE_SHARE}% of the defense you see.</p>
          <p className="mt-3 text-soft">The badge next to a name comes from the overall rating. S is meant to be rare, and Z is for the truly exceptional. There is no fixed number of places in a tier, so at times nobody may be Z.</p>
          <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
            {TIERS.map((t, i) => (
              <li key={t.name} className="flex items-center gap-2">
                <span aria-hidden className="size-3 rounded-[3px]" style={{ background: t.color }} /><strong>{t.name}</strong>
                <span className="text-soft">{i === 0 ? `${t.from} and up` : t.from ? `${t.from} to ${TIERS[i - 1].from - 1}` : `below ${TIERS[i - 1].from}`}</span>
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
