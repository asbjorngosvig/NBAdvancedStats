import { lazy, Suspense, useEffect } from "react"
import { Link, Navigate, Route, Routes, useLocation } from "react-router"
import { GamesBar } from "./components/GamesBar"
import { Header } from "./components/Header"
import { Loading, Page } from "./components/Page"
import { StatBox } from "./components/StatBox"
import { OldGamesAddress, SchedulePage } from "./pages/SchedulePage"
import { GamePage } from "./pages/GamePage"
import { GlossaryPage } from "./pages/GlossaryPage"
import { HomePage } from "./pages/HomePage"
import { ComparePage } from "./pages/ComparePage"
import { LeadersPage } from "./pages/LeadersPage"
import { RatingsPage } from "./pages/RatingsPage"
import { StandingsPage } from "./pages/StandingsPage"
import { StatsPage } from "./pages/StatsPage"
import { TeamPage } from "./pages/TeamPage"

// Large parts that the other pages do not need: the chart library, drawing, and the list of photos.
const PlayerPage = lazy(() => import("./pages/PlayerPage"))
const BlindTestPage = lazy(() => import("./pages/BlindTestPage"))
const DiagramsPage = lazy(() => import("./pages/DiagramsPage"))

/** Sends a short address to the full one, with everything after the question mark. */
function Forward({ to }: { to: string }) {
  return <Navigate to={{ pathname: to, search: useLocation().search }} replace />
}

export function App() {
  const { pathname, hash } = useLocation()
  useEffect(() => { if (!hash) window.scrollTo(0, 0) }, [pathname, hash]) // the glossary goes to the stat in the address itself
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only">Skip to the stats</a>
      <Header />
      <GamesBar />
      <main id="main" className="wrap pt-5 pb-16">
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/players" element={<StatsPage key="players" kind="players" />} />
            <Route path="/teams" element={<StatsPage key="teams" kind="teams" />} />
            <Route path="/players/:id" element={<PlayerPage />} />
            <Route path="/teams/:id" element={<TeamPage />} />
            <Route path="/leaders" element={<Forward to="/leaders/players" />} />
            <Route path="/leaders/players" element={<LeadersPage kind="players" />} />
            <Route path="/leaders/teams" element={<LeadersPage kind="teams" />} />
            <Route path="/compare" element={<Forward to="/compare/players" />} />
            <Route path="/compare/players" element={<ComparePage key="players" kind="players" />} />
            <Route path="/compare/teams" element={<ComparePage key="teams" kind="teams" />} />
            <Route path="/diagrams" element={<DiagramsPage />} />
            <Route path="/standings" element={<StandingsPage />} />
            <Route path="/glossary" element={<GlossaryPage />} />
            <Route path="/ratings" element={<RatingsPage />} />
            <Route path="/schedule" element={<SchedulePage />} />
            <Route path="/blind-test" element={<BlindTestPage />} />
            <Route path="/games/:id" element={<GamePage />} />
            <Route path="/games" element={<OldGamesAddress />} />
            <Route path="*" element={<Page title="Page not found">Use the menu or the search to find your way.</Page>} />
          </Routes>
        </Suspense>
      </main>
      <StatBox />
      <footer className="px-6 py-8 text-center text-[13px] text-soft">
        <p className="mb-2 flex justify-center gap-5">
          <Link to="/glossary" className="underline hover:text-ink">What the stats mean</Link>
          <Link to="/ratings" className="underline hover:text-ink">How the ratings work</Link>
        </p>
        <p>Unofficial project, not affiliated with or endorsed by the NBA.</p>
        <p className="mt-1">Contact: <a className="underline hover:text-ink" href="mailto:thestatsmerchant.contact@gmail.com">thestatsmerchant.contact@gmail.com</a></p>
      </footer>
    </>
  )
}
