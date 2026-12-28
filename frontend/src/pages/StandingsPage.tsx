import { Fragment } from "react"
import { Choices } from "../components/Choices"
import { Failed, Loading, Page } from "../components/Page"
import { NameLink } from "../components/Names"
import { TeamMark } from "../components/TeamMark"
import { useAddress } from "../lib/address"
import { useApi, type StandingRow, type Table } from "../lib/api"
import { EXPECTED_COLUMNS, expectedRecords, type ExpectedRecord } from "../lib/expected"
import { format } from "../lib/format"
import { useMyTeam } from "../lib/myteam"
import { teamName } from "../lib/teams"

const HEAD = [["W", "Games won"], ["L", "Games lost"], ["W%", "Share of games won"], ["GB", "Games behind the conference leader"], ["Home", "Home record"],
  ["Road", "Road record"], ["Last 10", "Record in the last ten games"], ["Streak", "Current winning or losing streak"],
  ["NET", "Point differential per 100 possessions"]]

/** What the lines in the table say, by the first place below them. The top six are in the playoffs. */
const BELOW: Record<number, string> = { 7: "Play-in", 11: "Out of the playoffs" }

/** Only the nickname where the two tables are beside each other, because there is no room for the city. */
function TeamTitle({ name }: { name: string }) {
  const [city, nickname] = teamName(name)
  return <>{city && <span className="xl:hidden">{city} </span>}{nickname}</>
}

/** The team of the visitor has a soft colour and a line at the edge. */
const rowOf = (own: boolean) => `text-right whitespace-nowrap hover:bg-raised [&>*]:border-t [&>*]:border-row ${own ? "bg-accent/5 [&>th]:shadow-[inset_3px_0_var(--accent)]" : ""}`

function Conferences() {
  const own = useMyTeam()
  const { data, error, retry } = useApi<{ rows: StandingRow[] }>("/standings")
  const strength = useApi<Table>("/teams?columns=NETRTG")
  const ratings = new Map(strength.data?.rows.map((r) => [r.id, r]))
  return error ? <Failed error={error} retry={retry} missing="There are no standings yet." /> : !data ? <Loading /> : (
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
                    <tr className={rowOf(r.id === own)}>
                      <th scope="row" className="px-2 py-2 text-left font-normal">
                        <span className="flex items-center gap-2">
                          <span className="w-5 text-right text-soft">{r.conference_rank}</span>
                          <TeamMark team={r.team} id={r.id} /><NameLink kind="teams" id={r.id} className="font-semibold max-sm:hidden"><TeamTitle name={r.name} /></NameLink>{r.id === own && <span className="sr-only">, my team</span>}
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
  )
}

/** Teams on one side of their expected record, the furthest from it first. */
function Expected({ title, teams }: { title: string; teams: ExpectedRecord[] }) {
  const own = useMyTeam()
  if (!teams.length) return null
  return (
    <section className="min-w-0">
      <h2 className="mb-2">{title}</h2>
      <div className="panel overflow-hidden">
        <table className="w-full" aria-label={title}>
          <thead className="text-right [&_th]:caps">
            <tr>
              <th scope="col" className="px-3 py-2 text-left sm:px-4">Team</th>
              <th scope="col" title="Games won and lost" className="px-1">Record</th>
              <th scope="col" title="The record expected from points scored and allowed" className="px-1">Expected</th>
              <th scope="col" title="Games won beyond what was expected" className="px-3 sm:px-4">Difference</th>
            </tr>
          </thead>
          <tbody>
            {teams.map((t) => {
              const difference = format(t.difference, "signed")
              return (
                <tr key={t.id} className={rowOf(t.id === own)}>
                  <th scope="row" className="px-3 py-2 text-left font-normal sm:px-4">
                    <span className="flex items-center gap-2">
                      <TeamMark team={t.team} id={t.id} /><NameLink kind="teams" id={t.id} className="font-semibold max-sm:hidden"><TeamTitle name={t.name} /></NameLink>{t.id === own && <span className="sr-only">, my team</span>}
                    </span>
                  </th>
                  <td className="px-1 text-[16px] font-semibold">{t.wins}-{t.losses}</td>
                  <td className="px-1 text-[16px] text-soft">{t.expectedWins}-{t.expectedLosses}</td>
                  <td className={`w-24 px-3 text-[18px] font-bold sm:w-32 sm:px-4 ${difference === "0.0" ? "" : t.difference > 0 ? "text-good" : "text-bad"}`}>{difference}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function ExpectedRecords() {
  const { data, error, retry } = useApi<Table>(`/teams?columns=${EXPECTED_COLUMNS}`)
  if (error) return <Failed error={error} retry={retry} missing="There are no standings yet." />
  if (!data) return <Loading />
  const teams = expectedRecords(data.rows)
  if (!teams.length) return <p className="py-16 text-center text-soft">No games have been played yet.</p>
  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
      <Expected title="More wins than their points suggest" teams={teams.filter((t) => t.difference >= 0)} />
      <Expected title="Fewer wins than their points suggest" teams={teams.filter((t) => t.difference < 0).toReversed()} />
    </div>
  )
}

export function StandingsPage() {
  const [params, set] = useAddress(), expected = params.get("view") === "expected"
  return (
    <Page title="Standings" feature={<Choices label="Show" options={[["", "Record"], ["expected", "Expected"]]} value={expected ? "expected" : ""} onChange={(view) => set({ view }, true)} />}>
      {expected ? <ExpectedRecords /> : <Conferences />}
    </Page>
  )
}
