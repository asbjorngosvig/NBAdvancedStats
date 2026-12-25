import { useEffect, type ReactNode } from "react"
import { ApiError } from "../lib/api"

export function usePageTitle(title?: string) {
  useEffect(() => {
    document.title = title ? `${title} · NBAdvancedStats` : "NBAdvancedStats"
  }, [title])
}

export function Page({ title, children }: { title: string; children: ReactNode }) {
  usePageTitle(title)
  return (
    <>
      <h1 className="mb-4">{title}</h1>
      {children}
    </>
  )
}

export const Loading = () => <p className="py-16 text-center text-soft" role="status">Loading…</p>

/** The address leads nowhere, so trying again is useless. */
const isMissing = (error: Error) => error instanceof ApiError && [404, 422].includes(error.status)

export function Failed({ error, retry, missing }: { error: Error; retry: () => void; missing: string }) {
  if (isMissing(error)) return <p className="py-16 text-center text-soft">{missing}</p>
  return (
    <div className="py-16 text-center" role="alert">
      <p className="mb-3">The stats could not be loaded. Check your connection and try again.</p>
      <button className="control" onClick={retry}>Try again</button>
    </div>
  )
}

/** For one part of a page. Shows nothing if there simply is no data for it. */
export function PanelFailed({ title, error, retry }: { title: string; error: Error; retry: () => void }) {
  if (isMissing(error)) return null
  return (
    <Panel title={title} className="mb-6">
      <p role="alert" className="flex flex-wrap items-center gap-3 text-soft">
        This part could not be loaded. <button className="control text-ink" onClick={retry}>Try again</button>
      </p>
    </Panel>
  )
}

export function Panel({ title, note, children, className = "" }: {
  title: string; note?: ReactNode; children: ReactNode; className?: string
}) {
  return (
    <section className={`panel min-w-0 p-4 ${className}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4">
        <h2>{title}</h2>
        {note && <span className="text-[13px] text-soft">{note}</span>}
      </div>
      {children}
    </section>
  )
}
