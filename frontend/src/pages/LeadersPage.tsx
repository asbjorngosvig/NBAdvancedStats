import { Link } from "react-router"
import { useAddress } from "../lib/address"
import { AwardsToggle } from "../components/AwardsToggle"
import { Choices } from "../components/Choices"
import { LeaderLinks } from "../components/LeaderLinks"
import { PeriodChoice } from "../components/PeriodChoice"
import { Failed, Loading, PageHead, usePageTitle } from "../components/Page"
import { NameLink } from "../components/Names"
import { Tabs } from "../components/Tabs"
import { TeamMark } from "../components/TeamMark"
import { join } from "../components/StatsTable"
import { useApiAll, type Kind, type Row, type Table } from "../lib/api"
import { format, unit } from "../lib/format"
import { leaderPageOf, leaderPath } from "../lib/leaderPages"
import { boardsFor, leaders, sectionsFor, type Board } from "../lib/leaders"
import { usePeriod, usePeriodLink, withColumns } from "../lib/period"
import { CATEGORIES, formatOf, groupsNeeded, MODES, MODES_FOR, type Column, type Mode } from "../lib/stats"
import { teamColor } from "../lib/teams"

/** `page` is the address of the page about this stat, for a card with the same numbers as that page. */
function BoardCard({ kind, board, section, rows, mode, position, awards, page }: { kind: Kind; section: string; board: Board; rows: Row[]; mode: Mode; position: string; awards: boolean; page?: string }) {
  const { column } = board, link = usePeriodLink()
  const top = leaders(rows, column, mode, 5), Title = section ? "h3" : "h2"
  const show = (value: number) => format(value, formatOf(column, mode)) + unit(column.format)
  const all = new URLSearchParams({ view: board.category, sort: column.stat, ...(mode === "game" ? {} : { mode }), ...(position && { position }), ...(awards && { awards: "1" }) })
  const title = page ? <Link to={page} className="hover:text-ink hover:underline">{board.title}<span className="sr-only"> leaders</span> <span aria-hidden>›</span></Link> : board.title
  return (
    <section className="panel flex min-w-0 flex-col overflow-hidden" aria-label={board.title}>
      {top.slice(0, 1).map(({ row, value }) => (
        <div key={row.id} className="relative flex items-end justify-between gap-3 px-4 pt-3.5 pb-3"
          style={{ backgroundImage: `linear-gradient(100deg, color-mix(in oklab, ${teamColor(row.team)} 34%, transparent), transparent 80%)` }}>
          <div className="min-w-0">
            <Title className="caps relative z-1 w-fit" title={column.title}>{title}</Title>
            <p className="mt-2 flex items-center gap-2.5">
              <TeamMark letters={kind === "players"} team={row.team} id={kind === "teams" ? row.id : row.team_id} /><NameLink row kind={kind} id={row.id} className="truncate text-[16px] font-bold">{row.name}</NameLink>
            </p>
          </div>
          <strong className="text-[30px] leading-none font-extrabold tabular-nums">{show(value)}</strong>
        </div>
      ))}
      {!top.length && <div className="px-4 pt-3.5 pb-6"><Title className="caps w-fit" title={column.title}>{title}</Title><p className="mt-3 text-soft">Nobody has played enough yet.</p></div>}
      <ol>
        {top.slice(1).map(({ row, rank, value }) => (
          <li key={row.id} className="relative flex items-center gap-2.5 border-t border-row px-4 py-2 hover:bg-raised">
            <span className="w-3 text-right text-soft tabular-nums">{rank}</span>
            <TeamMark letters={kind === "players"} team={row.team} id={kind === "teams" ? row.id : row.team_id} />
            <NameLink row kind={kind} id={row.id} className="truncate font-bold">{row.name}</NameLink>
            <span className="ml-auto font-semibold tabular-nums">{show(value)}</span>
          </li>
        ))}
      </ol>
      <Link to={link(`/${kind}?${all}`)} className="mt-auto border-t border-line px-4 py-2 text-center text-[13px] text-soft hover:text-ink">
        Full list<span className="sr-only"> for {board.title}</span> ›
      </Link>
    </section>
  )
}

export function LeadersPage({ kind }: { kind: Kind }) {
  const period = usePeriod(), link = usePeriodLink()
  usePageTitle(period.title(kind === "players" ? "Player leaders" : "Team leaders"))
  const [params, set] = useAddress()
  const mode = MODES_FOR[kind].find((m) => m === params.get("mode")) ?? "game"
  const position = /^[GFC]$/.test(params.get("position") ?? "") ? params.get("position")! : ""
  const canAward = kind === "players" && (period.complete || period.last10), awards = canAward && params.get("awards") === "1"
  // The page opens with a few stats that most people look for. A category has a board for each of its stats.
  const category = CATEGORIES[kind].find((c) => c.id === params.get("view"))
  const sections = category ? sectionsFor(withColumns(category, (c) => period.has(kind, c)))
    : [{ name: "", boards: boardsFor(kind).filter((b) => period.has(kind, b.column)) }]
  const filters = `&percentiles=true${kind === "players" ? "&qualified=true" : ""}${kind === "players" && position ? `&position=${position}` : ""}${awards ? "&award_eligible_only=true" : ""}`
  // "calculated" comes first, because it knows everyone's team.
  const needed: Record<string, string[]> = { calculated: [], ...groupsNeeded(sections.flatMap((s) => s.boards.map((b) => b.column)), mode) }
  const { data, error, loading, retry } = useApiAll<Table>(Object.entries(needed).map(([group, columns]) =>
    period.path(`/${kind}?group=${group}&columns=${[...new Set(columns)].join(",")}${filters}`)))
  const rows = data && !loading ? join(data[0].rows, data.slice(1).map((t) => t.rows)) : []
  const past = period.earlier && /^\d{4}-\d{2}$/.test(period.value) ? period.value : undefined
  /** The page about one stat has everyone in a whole season, and box score stats per game. */
  const pageOf = (column: Column) => {
    const page = period.last10 || awards || (kind === "players" && position) || (column.scaled && mode !== "game") ? undefined : leaderPageOf(kind, column)
    return page && leaderPath(kind, page.metric, past)
  }
  /** Players and teams share most categories, so the open one stays when it can. */
  const other = (to: Kind) => link(`/leaders/${to}${category && CATEGORIES[to].some((c) => c.id === category.id) ? `?view=${category.id}` : ""}`)
  return (
    <>
      <PageHead title="Leaders"
        feature={<nav aria-label="Leaders of" className="flex h-[34px] rounded-md bg-raised p-0.5">
          {(["players", "teams"] as const).map((k) => (
            <Link key={k} to={other(k)} aria-current={kind === k ? "page" : undefined}
              className={`flex items-center rounded px-3 font-semibold -outline-offset-2 ${kind === k ? "bg-accent text-on-accent" : "text-soft hover:text-ink"}`}>{k === "players" ? "Players" : "Teams"}</Link>
          ))}
        </nav>}
        tabs={<Tabs label="Category" options={[["", "Highlights"], ...CATEGORIES[kind].map((c) => [c.id, c.name] as const)]} value={category?.id ?? ""}
          onChange={(id) => set({ view: id || null }, id !== (category?.id ?? ""))} />} />
      <div className="mb-4 flex flex-wrap gap-2">
        <PeriodChoice set={set} />
        <Choices<Mode> label="Box score numbers" options={MODES_FOR[kind].map((m) => [m, MODES[m].label])} value={mode} onChange={(m) => set({ mode: m === "game" ? null : m })} />
        {kind === "players" && <Choices label="Position" options={[["", "All"], ["G", "Guards"], ["F", "Forwards"], ["C", "Centers"]]} value={position} onChange={(p) => set({ position: p || null })} />}
        {canAward && <AwardsToggle on={awards} change={(value) => set({ awards: value })} />}
      </div>
      {error ? <Failed error={error} retry={retry} missing={period.missing("There are no stats for this part of the season yet.")} /> : loading || !data ? <Loading /> : sections.map(({ name, boards }) => (
        <section key={name} aria-label={name || undefined} className={name ? "mb-6" : ""}>
          {name && <h2 className="mb-2.5">{name}</h2>}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {boards.map((b) => <BoardCard key={b.title} section={name} kind={kind} board={b} rows={rows} mode={mode} position={kind === "players" ? position : ""} awards={awards} page={pageOf(b.column)} />)}
          </div>
        </section>
      ))}
      {!error && !period.last10 && <LeaderLinks kind={kind} season={past} className="mt-6" />}
    </>
  )
}
