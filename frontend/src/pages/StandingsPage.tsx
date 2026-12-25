import { Link } from "react-router"
import { Failed, Loading, Page } from "../components/Page"
import { TeamMark } from "../components/TeamMark"
import { useApi, type StandingRow, type Table } from "../lib/api"
import { format } from "../lib/format"

const HEAD = [["W", "Games won"], ["L", "Games lost"], ["W%", "Share of games won"], ["GB", "Games behind the first in the conference"], ["Home", "Wins and losses at home"],
  ["Road", "Wins and losses away"], ["Last 10", "Wins and losses in the last ten games"], ["Streak", "Games won (W) or lost (L) in a row"],
  ["NET", "Points better than opponents per 100 possessions"]]

export function StandingsPage() {
  const { data, error, retry } = useApi<{ rows: StandingRow[] }>("/standings")
  const strength = useApi<Table>("/teams?columns=NETRTG")
  const ratings = new Map(strength.data?.rows.map((r) => [r.id, r]))
  return (
    <Page title="Standings" text="The top six in each conference go to the playoffs, and the next four to the play-in.">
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
                      // The top six go to the playoffs, the next four to the play-in.
                      <tr key={r.id} className={`text-right whitespace-nowrap hover:bg-raised ${[7, 11].includes(r.conference_rank) ? "[&>*]:border-t-2 [&>*]:border-(--bar)" : "[&>*]:border-t [&>*]:border-line"}`}>
                        <th scope="row" className="px-2 py-2 text-left font-normal">
                          <span className="flex items-center gap-2">
                            <span className="w-5 text-right text-soft">{r.conference_rank}</span>
                            <Link to={`/teams/${r.id}`} className="group flex items-center gap-2 font-semibold">
                              <TeamMark team={r.team} /><span className="group-hover:underline max-sm:hidden">{r.name}</span>
                            </Link>
                          </span>
                        </th>
                        <td className="px-1 font-semibold">{r.wins}</td><td className="px-1 font-semibold">{r.losses}</td>
                        <td className="px-1">{r.wins + r.losses ? format(r.wins / (r.wins + r.losses), "fraction") : "–"}</td>
                        <td className="px-1">{r.games_back ? r.games_back.toFixed(1) : "–"}</td>
                        {[r.home, r.road, r.last_10, r.streak].map((v, i) => <td key={i} className="px-1 text-soft">{v}</td>)}
                        <td className="px-1">{format(ratings.get(r.id)?.NETRTG, "signed")}</td>
                      </tr>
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
