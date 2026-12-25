import type { ReactNode } from "react"

/** A plain table: the first column is text, the rest are numbers. */
export function SmallTable({ label, head, rows, tall = false }: {
  label: string; head: (string | { name: string; title: string })[]; tall?: boolean
  rows: { key: string | number; cells: ReactNode[]; tints?: (string | undefined)[] }[]
}) {
  return (
    <div className={`overflow-auto ${tall ? "max-h-[440px]" : ""}`} tabIndex={0} role="region" aria-label={label}>
      <table className="w-full border-separate border-spacing-0 whitespace-nowrap">
        <thead className={tall ? "sticky top-0 z-10 bg-surface" : ""}>
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col" title={typeof h === "string" ? undefined : h.title}
                className={`border-b border-line px-2 py-1.5 text-[13px] font-medium text-soft ${i ? "text-right" : "text-left"}`}>
                {typeof h === "string" ? h : h.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="hover:bg-raised">
              {r.cells.map((cell, i) => i === 0
                ? <th key={i} scope="row" className="border-b border-line px-2 py-1.5 text-left font-medium">{cell}</th>
                : <td key={i} className="border-b border-line px-2 py-1.5 text-right" style={{ backgroundColor: r.tints?.[i] }}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
