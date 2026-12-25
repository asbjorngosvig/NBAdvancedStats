import { Link } from "react-router"
import { Failed, Loading, Page } from "../components/Page"
import { TeamMark } from "../components/TeamMark"
import { useApi, type StandingRow, type Table } from "../lib/api"
import { format } from "../lib/format"

export function StandingsPage() {
  const { data, error, retry } = useApi<{ rows: StandingRow[] }>("/standings")
  const strength = useApi<Table>("/teams?columns=NETRTG")
  const ratings = new Map(strength.data?.rows.map((r) => [r.id, r]))
  return (
    <Page title="Standings">
      {error ? <Failed error={error} retry={retry} missing="There are no standings yet." /> : !data ? <Loading /> : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          {["East", "West"].map((conference) => (
            <section key={conference} className="min-w-0">
              <h2 className="mb-2">{conference}ern Conference</h2>
              <div className="panel overflow-x-auto" tabIndex={0} role="region" aria-label={`${conference}ern Conference standings`}>
                <table className="w-full">
                  <thead className="bg-raised text-right font-semibold narrow">
                    <tr>
                      <th scope="col" className="px-3 py-2 text-left">Team</th>
                      {["W", "L", "GB", "Home", "Road", "Last 10", "Streak"].map((h) => <th key={h} scope="col" className="px-2.5 whitespace-nowrap">{h}</th>)}
                      <th scope="col" className="px-2.5" title="Points better than opponents per 100 possessions">NET</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.filter((r) => r.conference === conference).map((r) => (
                      // The top six go to the playoffs, the next four to the play-in.
                      <tr key={r.id} className={`text-right whitespace-nowrap hover:bg-raised ${[7, 11].includes(r.conference_rank) ? "[&>*]:border-t-2 [&>*]:border-mid" : "[&>*]:border-t [&>*]:border-line"}`}>
                        <th scope="row" className="px-3 py-2 text-left font-normal">
                          <span className="flex items-center gap-2.5">
                            <span className="w-5 text-right text-soft">{r.conference_rank}</span>
                            <TeamMark team={r.team} />
                            <Link to={`/teams/${r.id}`} className="font-semibold hover:underline max-sm:hidden">{r.name}</Link>
                          </span>
                        </th>
                        <td className="px-2.5 font-semibold">{r.wins}</td><td className="px-2.5 font-semibold">{r.losses}</td>
                        <td className="px-2.5">{r.games_back ? r.games_back.toFixed(1) : "–"}</td>
                        {[r.home, r.road, r.last_10, r.streak].map((v, i) => <td key={i} className="px-2.5 text-soft">{v}</td>)}
                        <td className="px-2.5">{format(ratings.get(r.id)?.NETRTG, "signed")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
          <p className="text-soft xl:col-span-2">Lines mark the playoff places (1–6) and the play-in places (7–10).</p>
        </div>
      )}
    </Page>
  )
}
