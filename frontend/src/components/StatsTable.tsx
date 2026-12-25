import {
  flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState,
} from "@tanstack/react-table"
import { useMemo, useState } from "react"
import { Link } from "react-router"
import type { Kind, Row } from "../lib/api"
import { format, ordinal, tint, unit } from "../lib/format"
import { columnsOf, statName, type Category, type Column, type Mode } from "../lib/stats"
import { TeamMark } from "./TeamMark"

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

export function StatsTable({ kind, rows, category, mode, sorting, onSort, colors, numbers }: {
  kind: Kind; rows: Row[]; category: Category; mode: Mode; sorting: SortingState
  onSort: (s: SortingState) => void; colors: boolean; numbers: boolean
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
  const sorted = table.getRowModel().rows
  const starts = new Set(category.sections.map((s) => s.columns[0].stat))
  const edge = (stat: string) => (starts.has(stat) ? "border-l border-line" : "")
  return (
    <>
      <div className="panel max-h-[calc(100vh-120px)] min-h-[320px] overflow-auto" tabIndex={0} role="region" aria-label={`${category.name} stats`}>
        <table className="w-full border-separate border-spacing-0">
          <thead className="sticky top-0 z-20 bg-raised">
            <tr className="text-[12px] text-soft">
              <td colSpan={1} className="sticky left-0 z-10 bg-raised" />
              {category.sections.map((s) => (
                <th key={s.name} scope="colgroup" colSpan={s.columns.length} className="border-l border-line px-2.5 pt-2 text-left font-medium whitespace-nowrap">{s.name}</th>
              ))}
            </tr>
            <tr>
              <th scope="col" className="sticky left-0 z-10 border-b border-line bg-raised px-3 py-1.5 text-left font-semibold">
                {kind === "players" ? "Player" : "Team"}
              </th>
              {table.getFlatHeaders().map((h) => {
                const c = h.column.columnDef.meta as Column
                const direction = h.column.getIsSorted()
                return (
                  <th key={h.id} scope="col" aria-sort={direction ? (direction === "asc" ? "ascending" : "descending") : undefined}
                    className={`border-b border-line p-0 ${edge(c.stat)}`}>
                    <button title={c.title} onClick={h.column.getToggleSortingHandler()}
                      className={`flex w-full items-center justify-end gap-1 px-2.5 py-1.5 font-semibold whitespace-nowrap narrow hover:text-hot ${direction ? "text-hot" : ""}`}>
                      {flexRender(h.column.columnDef.header, h.getContext())}
                      <span aria-hidden className="w-2 text-[10px]">{direction ? (direction === "asc" ? "▲" : "▼") : ""}</span>
                    </button>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.slice(0, shown).map((row, i) => (
              <tr key={row.id} className="group">
                <th scope="row" className="sticky left-0 z-10 border-b border-line bg-surface px-2 py-1.5 text-left font-normal sm:px-3 whitespace-nowrap group-hover:bg-raised">
                  <span className="flex items-center gap-2.5">
                    <span className="w-6 text-right text-[12px] text-soft max-sm:hidden">{i + 1}</span>
                    <Link to={`/${kind}/${row.original.id}`} className="max-w-[112px] truncate font-semibold hover:underline sm:max-w-[210px]">{row.original.name}</Link>
                    <span className="ml-auto flex items-center gap-2 pl-2 text-[12px]">
                      {kind === "players" && <span className="text-soft max-sm:hidden">{row.original.position}</span>}
                      <TeamMark team={row.original.team} />
                    </span>
                  </span>
                </th>
                {row.getVisibleCells().map((cell) => {
                  const c = cell.column.columnDef.meta as Column
                  const p = row.original.percentiles?.[statName(c, mode)]
                  const text = format(cell.getValue(), c.format)
                  return (
                    <td key={cell.id} className={`border-b border-line px-2.5 py-1.5 text-right group-hover:bg-raised ${edge(c.stat)}`}
                      style={{ backgroundColor: colors && !c.plain ? tint(p) : undefined }}
                      title={`${c.title}: ${text}${text === "–" ? "" : unit(c.format)}${p == null ? "" : `, ${ordinal(Math.round(p))} percentile`}`}>
                      {text}
                      {numbers && <span className="block text-[11px] leading-tight text-soft">{p == null ? "–" : Math.round(p)}</span>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="px-4 py-16 text-center text-soft">Nobody matches these filters.{kind === "players" && " Players with few minutes only show when “Regulars only” is off."}</p>}
      </div>
      {sorted.length > shown && (
        <button className="control mx-auto mt-4 block" onClick={() => setShown(sorted.length)}>Show all {sorted.length}</button>
      )}
    </>
  )
}
