import { lazy, Suspense, useEffect } from "react"
import { Navigate, Route, Routes, useLocation } from "react-router"
import { GamesBar } from "./components/GamesBar"
import { Header } from "./components/Header"
import { Loading, Page } from "./components/Page"
import { GamesPage } from "./pages/GamesPage"
import { StandingsPage } from "./pages/StandingsPage"
import { StatsPage } from "./pages/StatsPage"
import { TeamPage } from "./pages/TeamPage"

// Holds the chart library, which the other pages do not need.
const PlayerPage = lazy(() => import("./pages/PlayerPage"))

export function App() {
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only">Skip to the stats</a>
      <Header />
      <GamesBar />
      <main id="main" className="mx-auto w-full max-w-[1480px] px-4 pt-6 pb-16 sm:px-6">
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<Navigate to="/players" replace />} />
            <Route path="/players" element={<StatsPage key="players" kind="players" />} />
            <Route path="/teams" element={<StatsPage key="teams" kind="teams" />} />
            <Route path="/players/:id" element={<PlayerPage />} />
            <Route path="/teams/:id" element={<TeamPage />} />
            <Route path="/standings" element={<StandingsPage />} />
            <Route path="/games" element={<GamesPage />} />
            <Route path="*" element={<Page title="Page not found">Use the menu or the search to find your way.</Page>} />
          </Routes>
        </Suspense>
      </main>
      <footer className="border-t border-line px-6 py-6 text-center text-soft">
        Unofficial project, not affiliated with or endorsed by the NBA. Statistics come from{" "}
        <a className="underline" href="https://www.nba.com/stats">NBA.com</a>.
      </footer>
    </>
  )
}
