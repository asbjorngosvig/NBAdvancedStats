import { useEffect, useRef, useState } from "react"
import { Link, NavLink, useLocation } from "react-router"
import { usePeriodLink } from "../lib/period"
import { Search } from "./Search"

const PAGES = [["/players", "Players"], ["/teams", "Teams"], ["/leaders", "Leaders"], ["/compare", "Compare"], ["/diagrams", "Diagrams"], ["/standings", "Standings"], ["/schedule", "Schedule"], ["/pick-a-player", "Pick a player"]]
const ONLY_NOW = ["/standings", "/schedule", "/pick-a-player"] // the others keep the chosen season

/** Shows what a click leads to: a moon in light mode, a sun in dark mode. */
function ThemeButton() {
  const [theme, setTheme] = useState(globalThis.document?.documentElement.dataset.theme ?? "dark")
  const other = theme === "dark" ? "light" : "dark"
  return (
    <button className="control flex shrink-0 items-center gap-2" onClick={() => {
      document.documentElement.dataset.theme = other
      try { localStorage.setItem("theme", other) } catch { /* private browsing */ }
      setTheme(other)
    }}>
      <svg viewBox="0 0 24 24" aria-hidden className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {other === "light"
          ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
          : <path d="M20.5 14A8.5 8.5 0 1 1 10 3.5a7 7 0 0 0 10.5 10.5z" />}
      </svg>
      <span>{other === "light" ? "Light" : "Dark"}<span className="sr-only"> theme</span></span>
    </button>
  )
}

/** Three steps up, drawn as a rising row of blocks. */
export function Logo({ className = "size-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className}>
      <rect x="1" y="14" width="6.5" height="9" rx="1.5" fill="var(--ink)" />
      <path d="M8.75 9.5A1.5 1.5 0 0 1 10.25 8h3.5a1.5 1.5 0 0 1 1.5 1.5V23h-6.5z" fill="var(--accent)" />
      <path d="M16.5 2.5A1.5 1.5 0 0 1 18 1a5 5 0 0 1 5 5v15.500a1.500 1.500 0 0 1-1.500 1.500h-5z" fill="var(--accent)" />
    </svg>
  )
}

export function Header() {
  const { pathname } = useLocation(), home = pathname === "/", link = usePeriodLink()
  // On phones the menu is wider than the screen, so bring the current page into view.
  const menu = useRef<HTMLElement>(null)
  useEffect(() => {
    let gone = false
    const show = () => {
      const here = menu.current?.querySelector<HTMLElement>("[aria-current=page]")
      if (!gone && menu.current && here) menu.current.scrollLeft = here.offsetLeft - menu.current.offsetLeft - (menu.current.clientWidth - here.offsetWidth) / 2
    }
    show()
    // The names get wider when the font arrives. Test browsers without a screen have no fonts.
    void (document.fonts as FontFaceSet | undefined)?.ready.then(show)
    return () => { gone = true }
  }, [pathname])
  return (
    <header className="border-b border-line">
      <div className="wrap">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-3">
          <Link to="/" className="flex items-center gap-2 text-[17px] font-extrabold tracking-tight"><Logo />TheStatsMerchant</Link>
          <div className={`flex-1 max-sm:order-last max-sm:basis-full ${home ? "max-sm:hidden" : ""}`}>{!home && <Search />}</div>
          <div className="max-sm:ml-auto"><ThemeButton /></div>
        </div>
        <nav ref={menu} aria-label="Main" className="flex gap-6 overflow-x-auto [scrollbar-width:none]">
          {PAGES.map(([to, name]) => <NavLink key={to} to={ONLY_NOW.includes(to) ? to : link(to)} className="tab">{name}</NavLink>)}
        </nav>
      </div>
    </header>
  )
}
