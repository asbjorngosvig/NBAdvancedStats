import { useApi, type Table } from "../lib/api"
import { usePeriod } from "../lib/period"
import type { GameRow } from "./Sections"
import { GameLink } from "./Names"
import { TeamMark } from "./TeamMark"

/** The last five games of a team, as short as possible: "vs LAL W 113-104". The winner's points come first. */
export function RecentGames({ rows }: { rows: GameRow[] | undefined }) {
  const { data: teams } = useApi<Table>(usePeriod().path("/teams?columns=W"))
  const played = rows?.filter((r) => r.WL && r.PTS != null && r.PLUS_MINUS != null).slice(0, 5)
  if (!played?.length) return null
  return (
    <section aria-label="Recent games" className="panel mb-4 flex flex-col overflow-hidden lg:col-start-1 lg:row-span-2 lg:row-start-1">
      <h2 className="px-4 pt-3 pb-2">Recent games</h2>
      <ul className="flex flex-1 flex-col">
        {played.map((r) => {
          const [, , where, other] = r.MATCHUP.match(/^(\S+) (vs\.|@) (\S+)$/) ?? ["", "", "", r.MATCHUP]
          const points = Number(r.PTS), theirs = points - Number(r.PLUS_MINUS), score = `${Math.max(points, theirs)}-${Math.min(points, theirs)}`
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
  )
}
