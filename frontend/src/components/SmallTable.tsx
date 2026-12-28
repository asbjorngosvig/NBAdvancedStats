import { useState, type ReactNode } from "react"
import { explainHead, HOLD_HINT, onHold } from "../lib/explain"
import { StatName, useStatGroup } from "./StatName"

export type SmallRow = { key: string | number; cells: ReactNode[]; values?: (number | null | undefined)[]; last?: boolean; marked?: boolean }

/** A plain table: the first column is text, the rest are numbers. Every column has a hover text, which is only empty where the name says it all.
 *  With `left` they are text too. With `pin` the first column stays when a wide table is scrolled sideways.
 *
 *  Rows with `values`, one for each cell, can be sorted by pressing the name of a column. A column without any values can't be pressed.
 *  The highest comes first, or the lowest in a column in `low`, and pressing again turns it around. Rows without a number come after the
 *  others, and a row with `last` after them all. A `marked` row has another background. `sorted` is the column that the rows are in the order of to begin with.
 *
 *  The name of a column is explained by holding it, or by pressing it where there is nothing to sort. */
export function SmallTable({ label, head, rows, tall = false, pin = false, left = false, sorted, low = [] }: {
  label: string; head: [name: string, title: string][]; tall?: boolean; pin?: boolean; left?: boolean
  sorted?: string; low?: string[]; rows: SmallRow[]
}) {
  const [sort, setSort] = useState(sorted ? { by: sorted, up: low.includes(sorted) } : null)
  const at = head.findIndex(([name]) => name === sort?.by)
  const press = (name: string) => setSort({ by: name, up: sort?.by === name ? !sort.up : low.includes(name) })
  const group = useStatGroup<HTMLTableRowElement>(), sortable = rows.length > 1 && rows.some((r) => r.values)
  const ordered = !sort || at < 0 ? rows : rows.toSorted((a, b) => {
    if (a.last || b.last) return Number(!!a.last) - Number(!!b.last)
    const x = a.values?.[at], y = b.values?.[at]
    if (x == null || y == null) return Number(x == null) - Number(y == null)
    return sort.up ? x - y : y - x
  })
  return (
    <div className={`overflow-auto ${tall ? "max-h-[440px]" : ""}`} tabIndex={0} role="region" aria-label={label} aria-description={sortable ? HOLD_HINT : undefined}>
      <table className="w-full border-separate border-spacing-0 whitespace-nowrap">
        <thead className={tall ? "sticky top-0 z-10 bg-surface" : ""}>
          <tr {...group}>
            {head.map(([name, title], i) => {
              const can = rows.length > 1 && rows.some((r) => r.values?.[i] != null), about = title ? explainHead(name, title) : undefined
              return <th key={i} scope="col" title={can ? undefined : title || undefined} aria-sort={sort?.by === name ? (sort.up ? "ascending" : "descending") : undefined}
                className={`border-b border-line px-2 py-1.5 caps max-sm:px-[3px] ${i ? (left ? "text-left" : "text-right") : `text-left ${pin ? "sticky left-0 z-2 bg-surface" : ""}`}`}>
                {!can ? (about?.known && !left ? <StatName label={name} about={about} /> : name) : (
                  <button title={title} onClick={() => press(name)} {...(about && onHold(() => about))} className={`relative uppercase select-none [-webkit-touch-callout:none] hover:text-ink ${sort?.by === name ? "text-accent" : ""}`}>
                    {name}{sort?.by === name && <span aria-hidden className={`absolute top-1/2 max-sm:hidden -translate-y-1/2 text-[8px] ${i ? "right-full pr-px" : "left-full pl-px"}`}>{sort.up ? "▲" : "▼"}</span>}
                  </button>)}
              </th>
            })}
          </tr>
        </thead>
        <tbody>
          {ordered.map((r) => (
            <tr key={r.key} className={`group/row relative hover:bg-raised ${r.marked ? "bg-raised" : ""}`}>
              {r.cells.map((cell, i) => i === 0
                ? <th key={i} scope="row" className={`border-b border-row px-2 py-1.5 text-left font-medium whitespace-normal max-sm:px-[3px] ${pin ? `sticky left-0 z-2 ${r.marked ? "bg-raised" : "bg-surface"} group-hover/row:bg-raised ${left ? "" : "max-sm:min-w-[104px]"}` : ""}`}>{cell}</th>
                : <td key={i} className={`border-b border-row px-2 py-1.5 max-sm:px-[3px] ${left ? "text-left" : "text-right"}`}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
