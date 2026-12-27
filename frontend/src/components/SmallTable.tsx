import type { ReactNode } from "react"

/** A plain table: the first column is text, the rest are numbers. Every column has a hover text, which is only empty where the name says it all. */
export function SmallTable({ label, head, rows, tall = false }: {
  label: string; head: [name: string, title: string][]; tall?: boolean
  rows: { key: string | number; cells: ReactNode[] }[]
}) {
  return (
    <div className={`overflow-auto ${tall ? "max-h-[440px]" : ""}`} tabIndex={0} role="region" aria-label={label}>
      <table className="w-full border-separate border-spacing-0 whitespace-nowrap">
        <thead className={tall ? "sticky top-0 z-10 bg-surface" : ""}>
          <tr>
            {head.map(([name, title], i) => (
              <th key={i} scope="col" title={title || undefined}
                className={`border-b border-line px-2 py-1.5 caps max-sm:px-[3px] ${i ? "text-right" : "text-left"}`}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="hover:bg-raised">
              {r.cells.map((cell, i) => i === 0
                ? <th key={i} scope="row" className="border-b border-row px-2 py-1.5 text-left font-medium whitespace-normal max-sm:px-[3px]">{cell}</th>
                : <td key={i} className="border-b border-row px-2 py-1.5 text-right max-sm:px-[3px]">{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
