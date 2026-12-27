import type { ReactNode } from "react"
import { useApi, type Player, type Table } from "../lib/api"
import { format, ordinal } from "../lib/format"
import { usePeriod } from "../lib/period"
import { RATING } from "../lib/tiers"
import { NameLink, TeamNames } from "./Names"
import { ProfileCard, type Photo } from "./ProfileCard"
import PHOTOS from "../lib/photos.json"
import { TeamMark } from "./TeamMark"
import { OverallRating, RatingParts } from "./Tier"

const POSITIONS: Record<string, string> = { G: "Guard", F: "Forward", C: "Center" }

/** What is known about a player, by name. Leaves out what is not. */
export function facts(p: Player): [name: string, value: string][] {
  const { year, round, pick } = p.draft, games = p.stats.GP?.value
  const size = [p.height && `${p.height.replace("-", "′")}″`, p.weight && `${p.weight} lb`].filter(Boolean).join(", ")
  const all: [string, string | null | undefined | false][] = [
    ["Size", size], ["Age", p.age && `${p.age} years`],
    ["Country", p.country],
    ["Pre-NBA", p.college?.trim() !== "None" && p.college?.trim()], // a college, a club or a school, also for the undrafted
    ["Draft", pick && round ? `${ordinal(pick)} pick in ${year}` : year ? `Drafted ${year}` : "Undrafted"],
    [p.last_10 ? "Last 10" : p.season, games ? `${games} ${games === 1 ? "game" : "games"}, ${format(p.stats.MIN_PG?.value, "one")} min per game` : "No games this season"],
  ] as [string, string][]
  return all.filter((f): f is [string, string] => !!f[1])
}

/** The top of a player's page: who it is, how good, and the facts. */
export function PlayerCard({ player }: { player: Player }) {
  const period = usePeriod()
  const { data: teams } = useApi<Table>(period.path("/teams?columns=W"))
  const team = teams?.rows.find((t) => t.id === player.team_id)?.name
  const [first, ...rest] = player.name.split(" "), last = rest.join(" ")
  const earlier = player.teams_this_season.filter((t) => t !== player.team)
  const position = player.position?.split("-").map((p) => POSITIONS[p] ?? p).join(" / ")
  const about: ReactNode[] = [
    player.team && <span className="flex items-center gap-2"><TeamMark team={player.team} id={player.team_id} />{team && player.team_id && <NameLink kind="teams" id={player.team_id}>{team}</NameLink>}</span>,
    player.number && `#${player.number}`, position,
  ].filter(Boolean)
  const credit = (PHOTOS as Record<string, Omit<Photo, "src">>)[player.id]
  return (
    <ProfileCard photo={credit && { ...credit, src: `/photos/${player.id}.webp` }} team={player.team} mark={player.number ?? ""} behind={player.team ?? ""} name={last ? [first, last] : ["", first]} about={about}
      note={earlier.length > 0 && <>Also played for <TeamNames teams={earlier} /> {period.last10 ? "in these games" : period.earlier ? `in ${player.season}` : "this season"}</>}
      compare={`/compare/players?ids=${player.id}`} facts={facts(player)}
      rating={<><OverallRating stat={player.stats[RATING]} /><RatingParts offense={player.stats.OFFENSE_RATING} defense={player.stats.DEFENSE_RATING} /></>} />
  )
}
