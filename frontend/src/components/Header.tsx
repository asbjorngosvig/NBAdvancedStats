import { useState } from "react"
import { Link, NavLink } from "react-router"
import { Search } from "./Search"

const PAGES = [["/players", "Players"], ["/teams", "Teams"], ["/standings", "Standings"], ["/games", "Games"]]

function ThemeButton() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme ?? "dark")
  const other = theme === "dark" ? "light" : "dark"
  return (
    <button className="control shrink-0" onClick={() => {
      document.documentElement.dataset.theme = other
      try { localStorage.setItem("theme", other) } catch { /* private browsing */ }
      setTheme(other)
    }}>
      {other === "light" ? "Light" : "Dark"}<span className="sr-only"> theme</span>
    </button>
  )
}

export function Header() {
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-[1480px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2 sm:px-6">
        <Link to="/" className="text-[17px] font-extrabold tracking-tight" style={{ fontStretch: "112%" }}>
          NB<span className="text-hot">Advanced</span>Stats
        </Link>
        <nav aria-label="Main" className="order-last flex w-full gap-5 sm:order-none sm:w-auto">
          {PAGES.map(([to, name]) => (
            <NavLink key={to} to={to} className={({ isActive }) =>
              `border-b-2 py-1.5 font-semibold ${isActive ? "border-hot" : "border-transparent text-soft hover:text-ink"}`}>
              {name}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex min-w-0 items-center gap-2 max-sm:w-full">
          <Search />
          <ThemeButton />
        </div>
      </div>
    </header>
  )
}
