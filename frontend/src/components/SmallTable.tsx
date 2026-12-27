import type { ReactNode } from "react"

/** A plain table: the first column is text, the rest are numbers. Every column has a hover text, which is only empty where the name says it all.
 *  With `pin` the first column stays when a wide table is scrolled sideways. With `sort` the columns
 *  after the first can be pressed, and whoever uses the table puts the rows in order. */
export function SmallTable({ label, head, rows, tall = false, pin = false, sort }: {
  label: string; head: [name: string, title: string][]; tall?: boolean; pin?: boolean
  sort?: { by: string; up: boolean; press: (name: string) => void }
  rows: { key: string | number; cells: ReactNode[] }[]
}) {
  return (
    <div className={`overflow-auto ${tall ? "max-h-[440px]" : ""}`} tabIndex={0} role="region" aria-label={label}>
      <table className="w-full border-separate border-spacing-0 whitespace-nowrap">
        <thead className={tall ? "sticky top-0 z-10 bg-surface" : ""}>
          <tr>
            {head.map(([name, title], i) => (
              <th key={i} scope="col" title={sort && i ? undefined : title || undefined} aria-sort={sort?.by === name ? (sort.up ? "ascending" : "descending") : undefined}
                className={`border-b border-line px-2 py-1.5 caps max-sm:px-[3px] ${i ? "text-right" : `text-left ${pin ? "sticky left-0 z-2 bg-surface" : ""}`}`}>
                {!sort || !i ? name : (
                  <button title={title} onClick={() => sort.press(name)} className={`relative uppercase hover:text-ink ${sort.by === name ? "text-accent" : ""}`}>
                    {name}{sort.by === name && <span aria-hidden className="absolute top-1/2 right-full max-sm:hidden -translate-y-1/2 pr-px text-[8px]">{sort.up ? "▲" : "▼"}</span>}
                  </button>)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="group/row relative hover:bg-raised">
              {r.cells.map((cell, i) => i === 0
                ? <th key={i} scope="row" className={`border-b border-row px-2 py-1.5 text-left font-medium whitespace-normal max-sm:px-[3px] ${pin ? "sticky left-0 z-2 bg-surface group-hover/row:bg-raised max-sm:min-w-[104px]" : ""}`}>{cell}</th>
                : <td key={i} className="border-b border-row px-2 py-1.5 text-right max-sm:px-[3px]">{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
