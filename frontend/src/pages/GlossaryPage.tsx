import { useEffect, useState } from "react"
import { Link, useLocation } from "react-router"
import { Page } from "../components/Page"
import type { Kind } from "../lib/api"
import { entryOf, otherEntry } from "../lib/explain"
import { leaderPageOf, leaderPath } from "../lib/leaderPages"
import { FULL_NAMES, OTHER_STATS } from "../lib/names"
import { CATEGORIES, type Column } from "../lib/stats"

const words = (text: string) => text.toLowerCase().split(/[\s,.()/-]+/).filter(Boolean)
/** Every word has to start a word of the stat. "Steals" also finds "steal". */
export function describes(text: string, ...stat: (string | undefined)[]): boolean {
  const known = words(stat.join(" "))
  return words(text).every((w) => known.some((k) => k.startsWith(w) || (w.length > 3 && w.endsWith("s") && k.startsWith(w.slice(0, -1)))))
}

/** Every stat of the tables with its meaning, for those who cannot hover, such as on a phone. */
export function glossary(kind: Kind) {
  const seen = new Set<string>()
  return CATEGORIES[kind].map((c) => ({
    id: c.id, name: c.name,
    stats: c.sections.flatMap((s) => s.columns).filter((s) => !seen.has(s.stat) && seen.add(s.stat)),
  })).filter((c) => c.stats.length)
}

/** The entry that an address asks for. None if the address is damaged, such as a link that was cut off. */
function entryIn(hash: string) {
  try { return decodeURIComponent(hash.slice(1)) } catch { return "" }
}

export function GlossaryPage() {
  const [text, setText] = useState(""), asked = entryIn(useLocation().hash)
  useEffect(() => {
    const entry = document.getElementById(asked)
    entry?.scrollIntoView({ block: "center" })
    entry?.focus({ preventScroll: true })
  }, [asked])
  const parts = (["players", "teams"] as const).map((kind) => ({
    kind, categories: glossary(kind).map((c) => ({
      ...c, stats: c.stats.filter((s) => describes(text, s.label, FULL_NAMES[s.stat], s.title)),
    })).filter((c) => c.stats.length),
  }))
  const others = OTHER_STATS.filter((s) => describes(text, s.label, s.name, s.title))
  return (
    <Page title="What the stats mean">
      <input className="control mb-4 w-full max-w-[340px] placeholder:text-soft" type="search" value={text} onChange={(e) => setText(e.target.value)}
        placeholder="Find a stat, such as VORP or steals" aria-label="Find a stat" />
      {!others.length && parts.every((p) => !p.categories.length) && <p className="py-10 text-center text-soft">No stat matches “{text}”.</p>}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {parts.filter((p) => p.categories.length).map(({ kind, categories }) => (
          <section key={kind} className="panel p-5">
            <h2>{kind === "players" ? "Players" : "Teams"}</h2>
            {categories.map((c) => (
              <section key={c.id} aria-label={`${c.name}, ${kind}`}>
                <h3 className="caps pt-5 pb-1">{c.name}</h3>
                <dl>
                  {c.stats.map((s) => (
                    <Entry key={s.stat} id={entryOf(kind, s.stat)} asked={asked} label={s.label} name={FULL_NAMES[s.stat]} title={`${s.title}${s.low ? ". Lower is better" : ""}`} leaders={leadersOf(kind, s)} />
                  ))}
                </dl>
              </section>
            ))}
          </section>
        ))}
        {others.length > 0 && (
          <section className="panel p-5">
            <h2>Other tables</h2>
            <dl className="mt-3">{others.map((s) => <Entry key={s.label} id={otherEntry(s.label)} asked={asked} {...s} />)}</dl>
          </section>
        )}
      </div>
    </Page>
  )
}

/** The page with the leaders in a stat, if it has one. */
function leadersOf(kind: Kind, column: Column) {
  const page = leaderPageOf(kind, column)
  return page && { to: leaderPath(kind, page.metric), about: `${page.label}, ${kind}` }
}

const Entry = ({ id, asked, label, name, title, leaders }: { id: string; asked: string; label: string; name?: string; title: string; leaders?: { to: string; about: string } }) => (
  <div id={id} tabIndex={id === asked ? -1 : undefined} className={`grid grid-cols-[96px_1fr] gap-3 border-t border-line py-2 outline-none ${id === asked ? "-mx-2 rounded-md bg-raised px-2" : ""}`}>
    <dt className="font-semibold">{label}</dt>
    <dd className="text-soft">{name && name !== title && <span className="block text-ink">{name}</span>}{title}
      {leaders && <Link to={leaders.to} className="block w-fit text-accent hover:underline">Leaders<span className="sr-only"> in {leaders.about}</span> ›</Link>}
    </dd>
  </div>
)
