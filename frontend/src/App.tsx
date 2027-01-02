import { lazy, Suspense, useEffect } from "react"
import { Navigate, Route, Routes, useLocation } from "react-router"
import { GamesBar } from "./components/GamesBar"
import { Footer } from "./components/Footer"
import { Header } from "./components/Header"
import { Loading, Page } from "./components/Page"
import { StatBox } from "./components/StatBox"
import { OldGamesAddress, SchedulePage } from "./pages/SchedulePage"
import { GamePage } from "./pages/GamePage"
import { GlossaryPage } from "./pages/GlossaryPage"
import { HomePage } from "./pages/HomePage"
import { ComparePage } from "./pages/ComparePage"
import { LeadersPage } from "./pages/LeadersPage"
import { PrivacyPage } from "./pages/PrivacyPage"
import { RatingsPage } from "./pages/RatingsPage"
import { StandingsPage } from "./pages/StandingsPage"
import { StatsPage } from "./pages/StatsPage"
import { TeamPage } from "./pages/TeamPage"

// Keep player photos and drawing tools out of the main bundle. GameChart loads its chart library separately.
const PlayerPage = lazy(() => import("./pages/PlayerPage"))
const PlayerDirectoryPage = lazy(() => import("./pages/PlayerDirectoryPage"))
const MetricLeadersPage = lazy(() => import("./pages/MetricLeadersPage"))
const PickPage = lazy(() => import("./pages/PickPage"))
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
            <Route path="/players/directory" element={<PlayerDirectoryPage />} />
            <Route path="/players/:id" element={<PlayerPage />} />
            <Route path="/teams/:id" element={<TeamPage />} />
            <Route path="/leaders" element={<Forward to="/leaders/players" />} />
            <Route path="/leaders/players" element={<LeadersPage kind="players" />} />
            <Route path="/leaders/teams" element={<LeadersPage kind="teams" />} />
            <Route path="/leaders/players/:metric/:season?" element={<MetricLeadersPage kind="players" />} />
            <Route path="/leaders/teams/:metric/:season?" element={<MetricLeadersPage kind="teams" />} />
            <Route path="/compare" element={<Forward to="/compare/players" />} />
            <Route path="/compare/players" element={<ComparePage key="players" kind="players" />} />
            <Route path="/compare/teams" element={<ComparePage key="teams" kind="teams" />} />
            <Route path="/diagrams" element={<DiagramsPage />} />
            <Route path="/standings" element={<StandingsPage />} />
            <Route path="/glossary" element={<GlossaryPage />} />
            <Route path="/ratings" element={<RatingsPage />} />
            <Route path="/schedule" element={<SchedulePage />} />
            <Route path="/pick-a-player" element={<PickPage />} />
            <Route path="/blind-test" element={<Forward to="/pick-a-player" />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/games/:id" element={<GamePage />} />
            <Route path="/games" element={<OldGamesAddress />} />
            <Route path="*" element={<Page title="Page not found">Use the menu or the search to find your way.</Page>} />
          </Routes>
        </Suspense>
      </main>
      <StatBox />
      <Footer />
    </>
  )
}
