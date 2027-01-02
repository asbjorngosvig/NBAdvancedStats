import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { renderToStaticMarkup } from "react-dom/server"
import { StaticRouter } from "react-router"
import { GlossaryPage } from "./src/pages/GlossaryPage"
import { RatingsPage } from "./src/pages/RatingsPage"
import { Header } from "./src/components/Header"
import { HomePage } from "./src/pages/HomePage"
import { LeaderLinks } from "./src/components/LeaderLinks"
import { DIRECTORY, metadata, origin, pages } from "./src/lib/searchPages"

/** Build a first screen for everyone. React replaces it with the interactive page. */
export function buildSearch(dir: string) {
  const shell = readFileSync(join(dir, "index.html"), "utf8")
  const locations = []
  for (const [path, [name, text]] of pages) {
    const { full, canonical } = metadata(path)
    const head = renderToStaticMarkup(<>
      <title>{full}</title>
      <meta name="description" content={text} />
      <link rel="canonical" href={canonical} />
      <meta property="og:type" content="website" />
      <meta property="og:title" content={full} />
      <meta property="og:description" content={text} />
      <meta property="og:url" content={canonical} />
    </>)
    const body = renderToStaticMarkup(<StaticRouter location={path}>
      <Header />
      {/* The day and games depend on the visitor's clock. Reserve the bar's height. */}
      <div aria-hidden="true" className="h-[92px] border-b border-line box-content" />
      <main className="wrap pt-5 pb-16">
        {path === "/" ? <HomePage /> : path === "/glossary" ? <GlossaryPage /> :
          path === "/ratings" ? <RatingsPage /> : <h1>{name}</h1>}
        {path.startsWith("/leaders/") && <LeaderLinks kind={path === "/leaders/players" ? "players" : "teams"} className="panel mt-5 p-4" />}
        <nav className="mt-5 flex flex-wrap gap-4">
          {path === "/players" && <a href={DIRECTORY}>NBA player directory</a>}
          {["/leaders/players", "/leaders/teams", "/compare/players", "/compare/teams", "/glossary", "/ratings"]
            .map(url => url !== path && <a key={url} href={url}>{pages.get(url)![0]}</a>)}
        </nav>
      </main>
    </StaticRouter>)
    const file = join(dir, "_pages", `${path.slice(1)}.html`)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, shell.replace(/<title>.*?<\/title>/, () => head)
      .replace('<div id="root"></div>', () => `<div id="root">${body}</div>`))
    locations.push(`<url><loc>${canonical}</loc></url>`)
  }
  writeFileSync(join(dir, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${locations.join("\n")}\n</urlset>\n`)
  writeFileSync(join(dir, "robots.txt"),
    `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\nSitemap: ${origin}/profiles.xml\nSitemap: ${origin}/leaderboards.xml\n`)
}
