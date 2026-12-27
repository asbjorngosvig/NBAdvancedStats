import { Link } from "react-router"
import { useAddress } from "../lib/address"
import { AwardsToggle } from "../components/AwardsToggle"
import { Choices } from "../components/Choices"
import { Failed, Loading, PageHead, usePageTitle } from "../components/Page"
import { NameLink } from "../components/Names"
import { TeamMark } from "../components/TeamMark"
import { useApi, type Kind, type Row, type Table } from "../lib/api"
import { format, unit } from "../lib/format"
import { boardsFor, leaders, type Board } from "../lib/leaders"
import { formatOf, MODES, MODES_FOR, statName, type Mode } from "../lib/stats"
import { teamColor } from "../lib/teams"

function BoardCard({ kind, board, rows, mode, position, awards }: { kind: Kind; board: Board; rows: Row[]; mode: Mode; position: string; awards: boolean }) {
  const { column } = board
  const top = leaders(rows, column, mode, 5)
  const show = (value: number) => format(value, formatOf(column, mode)) + unit(column.format)
  const all = new URLSearchParams({ view: board.category, sort: column.stat, ...(mode === "game" ? {} : { mode }), ...(position && { position }), ...(awards && { awards: "1" }) })
  return (
    <section className="panel flex min-w-0 flex-col overflow-hidden" aria-label={board.title}>
      {top.slice(0, 1).map(({ row, value }) => (
        <div key={row.id} className="relative flex items-end justify-between gap-3 px-4 pt-3.5 pb-3"
          style={{ backgroundImage: `linear-gradient(100deg, color-mix(in oklab, ${teamColor(row.team)} 34%, transparent), transparent 80%)` }}>
          <div className="min-w-0">
            <h2 className="caps relative z-1 w-fit" title={column.title}>{board.title}</h2>
            <p className="mt-2 flex items-center gap-2.5">
              <TeamMark team={row.team} id={kind === "teams" ? row.id : row.team_id} /><NameLink row kind={kind} id={row.id} className="truncate text-[16px] font-bold">{row.name}</NameLink>
            </p>
          </div>
          <strong className="text-[30px] leading-none font-extrabold tabular-nums">{show(value)}</strong>
        </div>
      ))}
      {!top.length && <div className="px-4 pt-3.5 pb-6"><h2 className="caps">{board.title}</h2><p className="mt-3 text-soft">Nobody has played enough yet.</p></div>}
      <ol>
        {top.slice(1).map(({ row, rank, value }) => (
          <li key={row.id} className="relative flex items-center gap-2.5 border-t border-line px-4 py-2 hover:bg-raised">
            <span className="w-3 text-right text-soft tabular-nums">{rank}</span>
            <TeamMark team={row.team} id={kind === "teams" ? row.id : row.team_id} />
            <NameLink row kind={kind} id={row.id} className="truncate font-semibold">{row.name}</NameLink>
            <span className="ml-auto font-semibold tabular-nums">{show(value)}</span>
          </li>
        ))}
      </ol>
      <Link to={`/${kind}?${all}`} className="mt-auto border-t border-line px-4 py-2 text-center text-[13px] text-soft hover:text-ink">
        Full list<span className="sr-only"> for {board.title}</span> ›
      </Link>
    </section>
  )
}

export function LeadersPage({ kind }: { kind: Kind }) {
  usePageTitle(kind === "players" ? "Player leaders" : "Team leaders")
  const [params, set] = useAddress()
  const mode = MODES_FOR[kind].find((m) => m === params.get("mode")) ?? "game"
  const position = /^[GFC]$/.test(params.get("position") ?? "") ? params.get("position")! : ""
  const awards = kind === "players" && params.get("awards") === "1"
  const boards = boardsFor(kind)
  const columns = [...new Set(boards.map((b) => statName(b.column, mode)))].join(",")
  const { data, error, retry } = useApi<Table>(`/${kind}?columns=${columns}&percentiles=true${kind === "players" ? "&qualified=true" : ""}${kind === "players" && position ? `&position=${position}` : ""}${awards ? "&award_eligible_only=true" : ""}`)
  return (
    <>
      <PageHead title="Leaders"
        text={kind === "players" ? "Players need 10 minutes per team game, and enough made shots to lead a percentage." : "The five best teams in twelve stats."}
        tabs={<nav aria-label="Leaders of" className="flex gap-6">
          <Link to="/leaders/players" className="tab" aria-current={kind === "players" ? "page" : undefined}>Players</Link>
          <Link to="/leaders/teams" className="tab" aria-current={kind === "teams" ? "page" : undefined}>Teams</Link>
        </nav>} />
      <div className="mb-4 flex flex-wrap gap-2">
        <Choices<Mode> label="Box score numbers" options={MODES_FOR[kind].map((m) => [m, MODES[m].label])} value={mode} onChange={(m) => set({ mode: m === "game" ? null : m })} />
        {kind === "players" && <Choices label="Position" options={[["", "All"], ["G", "Guards"], ["F", "Forwards"], ["C", "Centers"]]} value={position} onChange={(p) => set({ position: p || null })} />}
        {kind === "players" && <AwardsToggle on={awards} change={(value) => set({ awards: value })} />}
      </div>
      {error ? <Failed error={error} retry={retry} missing="There are no stats for this part of the season yet." /> : !data ? <Loading /> : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {boards.map((b) => <BoardCard key={b.title} kind={kind} board={b} rows={data.rows} mode={mode} position={kind === "players" ? position : ""} awards={awards} />)}
        </div>
      )}
    </>
  )
}
