import { Fragment } from "react"
import { Failed, Loading, Page } from "../components/Page"
import { NameLink } from "../components/Names"
import { TeamMark } from "../components/TeamMark"
import { useApi, type StandingRow, type Table } from "../lib/api"
import { format } from "../lib/format"
import { teamName } from "../lib/teams"

const HEAD = [["W", "Games won"], ["L", "Games lost"], ["W%", "Share of games won"], ["GB", "Games behind the first in the conference"], ["Home", "Wins and losses at home"],
  ["Road", "Wins and losses away"], ["Last 10", "Wins and losses in the last ten games"], ["Streak", "Games won (W) or lost (L) in a row"],
  ["NET", "Points better than opponents per 100 possessions"]]

/** What the lines in the table say, by the first place below them. The top six are in the playoffs. */
const BELOW: Record<number, string> = { 7: "Play-in", 11: "Out of the playoffs" }

/** Only the nickname where the two tables are beside each other, because there is no room for the city. */
function TeamTitle({ name }: { name: string }) {
  const [city, nickname] = teamName(name)
  return <>{city && <span className="xl:hidden">{city} </span>}{nickname}</>
}

export function StandingsPage() {
  const { data, error, retry } = useApi<{ rows: StandingRow[] }>("/standings")
  const strength = useApi<Table>("/teams?columns=NETRTG")
  const ratings = new Map(strength.data?.rows.map((r) => [r.id, r]))
  return (
    <Page title="Standings">
      {error ? <Failed error={error} retry={retry} missing="There are no standings yet." /> : !data ? <Loading /> : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {["East", "West"].map((conference) => (
            <section key={conference} className="min-w-0">
              <h2 className="mb-2">{conference}ern Conference</h2>
              <div className="panel overflow-x-auto" tabIndex={0} role="region" aria-label={`${conference}ern Conference standings`}>
                <table className="w-full">
                  <thead className="text-right [&_th]:caps">
                    <tr>
                      <th scope="col" className="px-2 py-2 text-left">Team</th>
                      {HEAD.map(([name, title]) => <th key={name} scope="col" title={title} className="px-1 whitespace-nowrap">{name}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.filter((r) => r.conference === conference).map((r) => (
                      <Fragment key={r.id}>
                        {BELOW[r.conference_rank] && (
                          <tr>
                            <td colSpan={HEAD.length + 1} className="border-t-2 border-(--bar) bg-raised p-0">
                              <span className="caps sticky left-0 inline-block px-3 py-1">{BELOW[r.conference_rank]}</span>
                            </td>
                          </tr>
                        )}
                        <tr className="text-right whitespace-nowrap hover:bg-raised [&>*]:border-t [&>*]:border-row">
                          <th scope="row" className="px-2 py-2 text-left font-normal">
                            <span className="flex items-center gap-2">
                              <span className="w-5 text-right text-soft">{r.conference_rank}</span>
                              <TeamMark team={r.team} id={r.id} /><NameLink kind="teams" id={r.id} className="font-semibold max-sm:hidden"><TeamTitle name={r.name} /></NameLink>
                            </span>
                          </th>
                          <td className="px-1 font-semibold">{r.wins}</td><td className="px-1 font-semibold">{r.losses}</td>
                          <td className="px-1">{r.wins + r.losses ? format(r.wins / (r.wins + r.losses), "fraction") : "–"}</td>
                          <td className="px-1">{r.games_back ? r.games_back.toFixed(1) : "–"}</td>
                          {[r.home, r.road, r.last_10, r.streak].map((v, i) => <td key={i} className="px-1 text-soft">{v}</td>)}
                          <td className="px-1">{format(ratings.get(r.id)?.NETRTG, "signed")}</td>
                        </tr>
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}
    </Page>
  )
}
