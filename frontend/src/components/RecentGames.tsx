import type { ReactNode } from "react"
import { useApi, type Table } from "../lib/api"
import { usePeriod } from "../lib/period"
import type { GameRow } from "./Sections"
import { GameLink } from "./Names"
import { TeamMark } from "./TeamMark"

/** The last five games of a team or a player, as short as possible: "vs LAL W 113-104". The winner's points come first.
 *  On wide screens it is to the left of the two `children`, which have the whole width when there is no game to show. */
export function RecentGames({ rows, children }: { rows: GameRow[] | undefined; children: ReactNode }) {
  const { data: teams } = useApi<Table>(usePeriod().path("/teams?columns=W"))
  const played = rows?.filter((r) => r.WL && r.TEAM_SCORE != null && r.OPP_SCORE != null).slice(0, 5)
  return (
    <div className={played?.length ? "lg:grid lg:grid-cols-[232px_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-4" : ""}>
      {children}
      {!!played?.length && (
        <section aria-label="Recent games" className="panel mb-4 flex flex-col overflow-hidden lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <h2 className="px-4 pt-3 pb-2">Recent games</h2>
          <ul className="flex flex-1 flex-col">
            {played.map((r) => {
              const [, , where, other] = r.MATCHUP.match(/^(\S+) (vs\.|@) (\S+)$/) ?? ["", "", "", r.MATCHUP]
              const points = Number(r.TEAM_SCORE), theirs = Number(r.OPP_SCORE), score = `${Math.max(points, theirs)}-${Math.min(points, theirs)}`
              return (
                <li key={r.GAME_ID} className="relative flex flex-1 items-center gap-2 border-t border-row px-4 py-2 tabular-nums hover:bg-raised">
                  <span className="w-5 text-soft">{where.replace(".", "")}</span>
                  <TeamMark team={other} id={teams?.rows.find((t) => t.team === other)?.id} />
                  <strong className={`ml-auto w-4 text-center ${r.WL === "W" ? "text-good" : "text-bad"}`}>{r.WL}</strong>
                  <GameLink id={r.GAME_ID} label={`${where.replace(".", "")} ${other} ${r.WL} ${score}`} className="w-[66px] text-right font-semibold">{score}</GameLink>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
