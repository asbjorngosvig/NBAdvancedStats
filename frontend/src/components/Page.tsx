import { useEffect, type ReactNode } from "react"
import { ApiError } from "../lib/api"
import { useLocation } from "react-router"
import { metadata } from "../lib/searchPages"

// Keep the server's table through both waits: the player chunk and the API request.
let initial = globalThis.document?.getElementById("profile-summary")
const firstAddress = initial && location.pathname + location.search

export function usePageTitle(title?: string) {
  const { pathname, search } = useLocation()
  useEffect(() => {
    if (initial && !title && firstAddress === pathname + search) return
    initial = null
    const { full, canonical, description } = metadata(pathname, search, title)
    document.title = full
    // The initial document may belong to a different route after in-app navigation.
    const head = document.head
    head.querySelectorAll('link[rel="canonical"],meta[name="description"],meta[property^="og:"]').forEach(el => el.remove())
    if (description) {
      const tag = document.createElement("meta")
      tag.name = "description"
      tag.content = description
      head.append(tag)
    }
    if (canonical && description) {
      const link = document.createElement("link")
      link.rel = "canonical"
      link.href = canonical
      head.append(link)
      for (const [key, content] of Object.entries({ title: full, url: canonical, description, type: "website" })) {
        const tag = document.createElement("meta")
        tag.setAttribute("property", `og:${key}`)
        tag.content = content
        head.append(tag)
      }
    }
  }, [pathname, search, title])
}

/** The panel at the top of a page: title, a short text, something to feature on the right, and tabs along the bottom. */
export function PageHead({ title, text, feature, tabs }: {
  title: ReactNode; text?: ReactNode; feature?: ReactNode; tabs?: ReactNode
}) {
  return (
    <header className="panel mb-4 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 px-5 py-5 sm:px-7">
        <div className={`min-w-0 max-w-[720px] flex-1 ${text ? "basis-[200px]" : "basis-auto"}`}><h1>{title}</h1>{text && <div className="mt-1.5 text-soft">{text}</div>}</div>
        {feature}
      </div>
      {tabs && <div className="flex gap-6 overflow-x-auto overflow-y-hidden border-t border-line px-5 sm:px-7">{tabs}</div>}
    </header>
  )
}

export function Page({ title, text, feature, children }: { title: string; text?: ReactNode; feature?: ReactNode; children: ReactNode }) {
  usePageTitle(title)
  return (
    <>
      <PageHead title={title} text={text} feature={feature} />
      {children}
    </>
  )
}

/** The stats that the server sent with this address, until the page has its own. */
export function useServerSummary() {
  const { pathname, search } = useLocation()
  return initial && firstAddress === pathname + search ? initial : null
}

export function Loading() {
  const summary = useServerSummary()
  if (summary) return <div role="status" aria-busy="true" ref={node => { node?.append(summary) }} />
  return <p className="py-16 text-center text-soft" role="status">Loading…</p>
}

/** The address leads nowhere, so trying again is useless. */
export const isMissing = (error: Error) => error instanceof ApiError && [404, 422].includes(error.status)

/** Keeps the stats from the server below the message, when there are some. */
export function Failed({ error, retry, missing }: { error: Error; retry: () => void; missing: string }) {
  const summary = useServerSummary()
  if (isMissing(error)) return <p className="py-16 text-center text-soft">{missing}</p>
  if (summary) return (
    <>
      <div className="panel mb-4 flex flex-wrap items-center gap-3 p-4" role="alert">
        <p>The rest of the page could not be loaded.</p>
        <button className="control" onClick={retry}>Try again</button>
      </div>
      <div ref={node => { node?.append(summary) }} />
    </>
  )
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
    <Panel title={title}>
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

export const MoreGames = ({ onClick }: { onClick: () => void }) => (
  <button className="mx-auto mb-4 flex h-10 items-center rounded-full bg-accent px-6 font-bold text-on-accent hover:brightness-110" onClick={onClick}>Show more games</button>
)
