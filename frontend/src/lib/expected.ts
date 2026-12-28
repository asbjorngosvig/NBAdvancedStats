import type { Row } from "./api"

export const EXPECTED_COLUMNS = "W,L,EXPECTED_W"
export type ExpectedRecord = { id: number; name: string; team: string; wins: number; losses: number; expectedWins: number; expectedLosses: number; difference: number }

/** The record of each team beside the one expected from its points, most wins above it first. The API calculates the expected wins.
 *  They are shown as whole games that add up to those played, but the difference is exact. Teams without games are left out. */
export function expectedRecords(rows: Row[]): ExpectedRecord[] {
  return rows.flatMap((r) => {
    const { W: wins, L: losses, EXPECTED_W: expected } = r
    if (typeof wins !== "number" || typeof losses !== "number" || typeof expected !== "number" || !(wins + losses)) return []
    const expectedWins = Math.round(expected)
    return { id: r.id, name: r.name, team: r.team, wins, losses, expectedWins, expectedLosses: wins + losses - expectedWins, difference: wins - expected }
  }).sort((a, b) => b.difference - a.difference || a.name.localeCompare(b.name))
}
