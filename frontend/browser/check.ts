import { test as base, expect } from "@playwright/test"

/** Every test also fails on an error in the console, a crash, or a request the API could not answer. */
export const test = base.extend<{ noErrors: void }>({
  noErrors: [async ({ page }, use) => {
    const problems: string[] = []
    page.on("pageerror", (e) => problems.push(`crash: ${e.message}`))
    page.on("console", (m) => m.type() === "error" && problems.push(`console: ${m.text()}`))
    page.on("response", (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`))
    await use()
    expect(problems).toEqual([])
  }, { auto: true }],
})
export { expect }

export const PAGES = ["/", "/players", "/players?view=shooting&mode=total", "/teams", "/teams?view=strength", "/players/101", "/players/directory", "/teams/1",
  "/players?conference=East&youngest=22&oldest=30", "/leaders/players", "/leaders/teams", "/leaders/players?view=scoring", "/leaders/teams?view=defense",
  "/leaders/players/true-shooting-percentage", "/leaders/players/per/2024-25", "/leaders/teams/offensive-rating", "/leaders/teams/defensive-rating/2024-25",
  "/compare/players?ids=101,203,305,406", "/compare/teams?ids=1,2", "/standings", "/standings?view=expected", "/schedule", "/games/g000", "/games/0590",
  "/diagrams?of=teams", "/diagrams", "/diagrams?type=bars", "/diagrams?type=bars&ids=1,2&stat=DRTG&of=teams", "/diagrams?type=radar&ids=101,203,305", "/diagrams?type=line", "/diagrams?type=career&ids=101,108,202,407", "/diagrams?type=radar&season=2025-26&of=teams", "/diagrams?type=duel&ids=101,203", "/diagrams?type=duel&group=impact&season=2025-26",
  "/ratings", "/glossary", "/pick-a-player", "/privacy", "/players?season=last-10&view=shooting", "/players?season=2025-26", "/teams?season=2025-26", "/leaders/players?season=last-10",
  "/players/101?season=last-10", "/players/101?season=2024-25", "/players/101?view=scoring", "/players/101?view=impact&season=2024-25", "/players/197", "/teams/1?season=last-10", "/teams/1?season=2025-26", "/compare/players?ids=101,203&season=2025-26"]
