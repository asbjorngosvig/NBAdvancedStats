import { useState } from "react"
import { Link } from "react-router"
import { Page } from "../components/Page"
import type { Kind } from "../lib/api"
import { CATEGORIES } from "../lib/stats"

const normal = (text: string) => text.toLowerCase().trim()

/** Every stat of the tables with its meaning, for those who cannot hover, such as on a phone. */
export function glossary(kind: Kind) {
  const seen = new Set<string>()
  return CATEGORIES[kind].map((c) => ({
    id: c.id, name: c.name,
    stats: c.sections.flatMap((s) => s.columns).filter((s) => !seen.has(s.stat) && seen.add(s.stat)),
  })).filter((c) => c.stats.length)
}

export function GlossaryPage() {
  const [text, setText] = useState("")
  const parts = (["players", "teams"] as const).map((kind) => ({
    kind, categories: glossary(kind).map((c) => ({
      ...c, stats: c.stats.filter((s) => normal(`${s.label} ${s.title}`).includes(normal(text))),
    })).filter((c) => c.stats.length),
  }))
  return (
    <Page title="What the stats mean" text={<>Every stat on the site in plain words. How several of them become one rating is explained <Link to="/ratings" className="underline hover:text-ink">here</Link>.</>}>
      <input className="control mb-4 w-full max-w-[340px] placeholder:text-soft" type="search" value={text} onChange={(e) => setText(e.target.value)}
        placeholder="Find a stat, such as VORP or steals" aria-label="Find a stat" />
      {parts.every((p) => !p.categories.length) && <p className="py-10 text-center text-soft">No stat matches “{text}”.</p>}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {parts.filter((p) => p.categories.length).map(({ kind, categories }) => (
          <section key={kind} className="panel p-5">
            <h2>{kind === "players" ? "Players" : "Teams"}</h2>
            {categories.map((c) => (
              <section key={c.id} aria-label={`${c.name}, ${kind}`}>
                <h3 className="caps pt-5 pb-1">{c.name}</h3>
                <dl>
                  {c.stats.map((s) => (
                    <div key={s.stat} className="grid grid-cols-[96px_1fr] gap-3 border-t border-line py-2">
                      <dt className="font-semibold">{s.label}</dt><dd className="text-soft">{s.title}{s.low && ". Low is good"}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </section>
        ))}
      </div>
    </Page>
  )
}
