import {
  flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState,
} from "@tanstack/react-table"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import type { Kind, Row } from "../lib/api"
import { explainNumbers, HOLD_HINT, onHold, showStat } from "../lib/explain"
import { format, ordinal, unit } from "../lib/format"
import { columnsOf, formatOf, statName, type Category, type Column, type Mode } from "../lib/stats"
import { RATING, tierOfStat } from "../lib/tiers"
import { NameLink } from "./Names"
import { TeamMark } from "./TeamMark"
import { Rated, TierBadge } from "./Tier"

const PAGE = 100

/** Rows from several groups, joined to one row per team or player. */
export function join(rows: Row[], extra: Row[][]): Row[] {
  const others = extra.map((group) => new Map(group.map((r) => [r.id, r])))
  return rows.map((row) => {
    const parts = others.map((m) => m.get(row.id)).filter((p) => p !== undefined)
    return { ...Object.assign({}, ...parts), ...row, percentiles: Object.assign({}, ...parts.map((p) => p.percentiles), row.percentiles) }
  })
}

const number = (row: Row, stat: string) => (typeof row[stat] === "number" ? row[stat] : undefined)

/** `empty`: what to say when nobody is left. `tiers`: whether there are ratings. */
export function StatsTable({ kind, rows, category, mode, sorting, onSort, numbers, empty, tiers = true }: {
  kind: Kind; rows: Row[]; category: Category; mode: Mode; sorting: SortingState
  onSort: (s: SortingState) => void; numbers: boolean; empty?: ReactNode; tiers?: boolean
}) {
  const [shown, setShown] = useState(PAGE)
  const columns = useMemo<ColumnDef<Row>[]>(() => columnsOf(category).map((c) => ({
    id: c.stat, header: c.label, meta: c, sortDescFirst: !c.low, sortUndefined: "last",
    accessorFn: (r) => number(r, statName(c, mode)),
  })), [category, mode])
  const table = useReactTable({
    data: rows, columns, state: { sorting }, enableSortingRemoval: false,
    onSortingChange: (next) => onSort(typeof next === "function" ? next(sorting) : next),
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(), getRowId: (r) => String(r.id),
  })
  // Those with too few minutes or shots to be ranked come after the others, whichever way the table is sorted.
  const by = columnsOf(category).find((c) => c.stat === sorting[0]?.id)
  const ranked = (r: Row) => !by || r.percentiles?.[statName(by, mode)] != null
  const all = table.getRowModel().rows
  const sorted = [...all.filter((r) => ranked(r.original)), ...all.filter((r) => !ranked(r.original))]
  // On narrow screens the sorted column may be far to the right, so bring it next to the names.
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const column = box.current?.querySelector<HTMLElement>("th[aria-sort]"), names = box.current?.querySelector<HTMLElement>("tbody th")
    if (!box.current || !column || !names) return
    const right = box.current.scrollLeft + box.current.clientWidth
    if (column.offsetLeft + column.offsetWidth > right || column.offsetLeft < box.current.scrollLeft + names.offsetWidth)
      box.current.scrollLeft = column.offsetLeft - names.offsetWidth
  }, [category, by?.stat, !rows.length])
  const starts = new Set(category.sections.map((s) => s.columns[0].stat))
  const edge = (stat: string) => (starts.has(stat) ? "border-l border-l-line" : "")
  /** A number says what it is worth when it is pressed. For the keyboard the name of the column explains the stat. */
  const press = (e: React.MouseEvent) => {
    const cell = (e.target as Element).closest<HTMLElement>("td[data-stat]"), c = columnsOf(category).find((one) => one.stat === cell?.dataset.stat)
    const row = rows.find((r) => String(r.id) === cell?.dataset.id)
    if (!cell || !c || !row || getSelection()?.isCollapsed === false) return // someone is copying numbers
    showStat(explainNumbers(kind, c, [{ id: row.id, name: row.name, value: row[statName(c, mode)] }], mode), cell)
  }
  return (
    <>
      <div ref={box} className="max-h-[calc(100vh-90px)] min-h-[320px] overflow-auto" tabIndex={0} role="region" aria-label={`${category.name} stats`} aria-description={HOLD_HINT}>
        <table className="w-full border-separate border-spacing-0">
          <thead className="sticky top-0 z-20 bg-raised">
            <tr className="caps">
              <td className="sticky left-0 z-10 bg-raised" />
              {tiers && <td />}
              {category.sections.map((s) => (
                <th key={s.name} scope="colgroup" colSpan={s.columns.length} className="border-l border-line px-2.5 pt-2.5 text-left whitespace-nowrap">{s.name}</th>
              ))}
            </tr>
            <tr>
              <th scope="col" className="sticky left-0 z-10 border-b border-line caps bg-raised px-3 py-1.5 text-left">
                {kind === "players" ? "Player" : "Team"}
              </th>
              {tiers && <th scope="col" title="Based on the overall rating" className="caps border-b border-line px-2 text-center">Tier</th>}
              {table.getFlatHeaders().map((h) => {
                const c = h.column.columnDef.meta as Column
                const direction = h.column.getIsSorted()
                return (
                  <th key={h.id} scope="col" aria-sort={direction ? (direction === "asc" ? "ascending" : "descending") : undefined}
                    className={`border-b border-line p-0 ${edge(c.stat)}`}>
                    <button title={c.title} onClick={h.column.getToggleSortingHandler()} {...onHold(() => explainNumbers(kind, c, [], mode))}
                      className={`flex select-none [-webkit-touch-callout:none] w-full items-center justify-end gap-1 px-2.5 py-2 text-[12.5px] font-semibold whitespace-nowrap hover:text-ink ${direction ? "text-accent" : "text-soft"}`}>
                      {flexRender(h.column.columnDef.header, h.getContext())}
                      <span aria-hidden className="w-2 text-[10px]">{direction ? (direction === "asc" ? "▲" : "▼") : ""}</span>
                    </button>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody onClick={press}>
            {sorted.slice(0, shown).map((row, i) => (
              <tr key={row.id} className="group">
                <th scope="row" className="sticky left-0 z-10 border-b border-b-row bg-surface px-2 py-2 text-left font-normal sm:px-3 whitespace-nowrap group-hover:bg-raised">
                  <span className="flex items-center gap-2.5">
                    <span className="w-6 text-right text-soft tabular-nums max-sm:hidden" title={ranked(row.original) ? undefined : "Not ranked: too few minutes or shots"}>{ranked(row.original) ? i + 1 : "–"}</span>
                    <TeamMark letters={kind === "players"} team={row.original.team} id={kind === "teams" ? row.original.id : row.original.team_id} />
                    <NameLink kind={kind} id={row.original.id} className="max-w-[112px] truncate font-bold sm:max-w-[210px]">{row.original.name}</NameLink>
                    {kind === "players" && <span className="ml-auto pl-2 text-[12px] text-soft max-sm:hidden">{row.original.position}</span>}
                  </span>
                </th>
                {tiers && <td className="border-b border-b-row px-2 text-center group-hover:bg-raised">
                  <TierBadge rating={number(row.original, RATING)} />
                </td>}
                {row.getVisibleCells().map((cell) => {
                  const c = cell.column.columnDef.meta as Column
                  const p = row.original.percentiles?.[statName(c, mode)]
                  const text = format(cell.getValue(), formatOf(c, mode))
                  return (
                    <td key={cell.id} data-stat={c.stat} data-id={row.id} className={`cursor-pointer border-b border-b-row px-2.5 py-2 text-right group-hover:bg-raised ${edge(c.stat)}`}
                      title={`${c.label} ${text}${text === "–" ? "" : unit(c.format)}${p == null ? (text === "–" ? "" : ", not ranked: too few minutes or shots") : `, ${ordinal(Math.round(p))} percentile`}\n${c.title}`}>
                      {p == null ? <span className="text-soft">{text}</span> : <Rated tier={c.plain ? undefined : tierOfStat(c.stat, cell.getValue(), p)}>{text}</Rated>}
                      {numbers && <span className="block text-[11px] leading-tight text-soft">{p == null ? "–" : Math.round(p)}</span>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <div className="px-4 py-16 text-center text-soft">{empty ?? `No ${kind} match these filters.`}</div>}
      </div>
      {sorted.length > shown && (
        <button className="control mx-auto my-3 block" onClick={() => setShown(sorted.length)}>Show all {sorted.length}</button>
      )}
    </>
  )
}
