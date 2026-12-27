import type { ReactNode } from "react"
import { Link } from "react-router"
import { useApi, type Player, type Table } from "../lib/api"
import { format, ordinal } from "../lib/format"
import { teamColor } from "../lib/teams"
import { RATING } from "../lib/tiers"
import { NameLink, TeamNames } from "./Names"
import { TeamMark } from "./TeamMark"
import { OverallRating, RatingParts } from "./Tier"

const POSITIONS: Record<string, string> = { G: "Guard", F: "Forward", C: "Center" }

/** What is known about a player, by name. Leaves out what is not. */
export function facts(p: Player): [name: string, value: string][] {
  const { year, round, pick } = p.draft, games = p.stats.GP?.value
  const size = [p.height && `${p.height.replace("-", "′")}″`, p.weight && `${p.weight} lb`].filter(Boolean).join(", ")
  const all: [string, string | null | undefined | false][] = [
    ["Size", size], ["Age", p.age && `${p.age} years`],
    ["From", p.college && p.college !== "None" ? p.college : p.country],
    ["Draft", pick && round ? `${ordinal(pick)} pick in ${year}` : year ? `Drafted ${year}` : "Undrafted"],
    [p.season, games ? `${games} ${games === 1 ? "game" : "games"}, ${format(p.stats.MIN_PG?.value, "one")} min per game` : "No games this season"],
  ] as [string, string][]
  return all.filter((f): f is [string, string] => !!f[1])
}

/** The jersey number on a slanted panel in the team's colour, where other sites have a photo and a logo. */
function Jersey({ player }: { player: Player }) {
  const color = teamColor(player.team)
  return (
    <div aria-hidden data-team={player.team ?? ""}
      className="relative flex min-h-24 items-center justify-center self-stretch overflow-hidden pr-[14%] before:absolute before:-bottom-[0.2em] before:-left-[0.06em] before:text-[84px] before:leading-none before:font-black before:tracking-tighter before:text-ink before:opacity-10 before:content-[attr(data-team)] sm:before:text-[130px]"
      style={{ clipPath: "polygon(0 0, 100% 0, 78% 100%, 0 100%)",
        background: `linear-gradient(115deg, color-mix(in oklab, ${color} 62%, var(--surface)), color-mix(in oklab, ${color} 26%, var(--surface)))` }}>
      <span className="relative text-[46px] leading-none font-black tracking-tight text-ink tabular-nums sm:text-[92px]">{player.number ?? ""}</span>
    </div>
  )
}

const Dot = () => <span aria-hidden className="text-soft">•</span>

/** The top of a player's page: who it is, how good, and the facts. */
export function PlayerCard({ player }: { player: Player }) {
  const { data: teams } = useApi<Table>("/teams?columns=W")
  const team = teams?.rows.find((t) => t.id === player.team_id)?.name
  const [first, ...rest] = player.name.split(" "), last = rest.join(" ")
  const earlier = player.teams_this_season.filter((t) => t !== player.team)
  const position = player.position?.split("-").map((p) => POSITIONS[p] ?? p).join(" / ")
  const about: ReactNode[] = [
    player.team && <span className="flex items-center gap-2"><TeamMark team={player.team} id={player.team_id} />{team && player.team_id && <NameLink kind="teams" id={player.team_id}>{team}</NameLink>}</span>,
    player.number && `#${player.number}`, position,
  ].filter(Boolean)
  return (
    <header className="panel mb-4 grid grid-cols-[104px_minmax(0,1fr)] gap-x-4 overflow-hidden sm:grid-cols-[210px_minmax(0,1fr)] sm:gap-x-6 lg:grid-cols-[200px_minmax(0,1fr)_auto] lg:gap-x-5 xl:grid-cols-[250px_minmax(0,1fr)_auto] xl:gap-x-7">
      <div className="col-start-1 row-start-1 grid sm:row-span-3 lg:row-span-2"><Jersey player={player} /></div>
      <div className="col-start-2 row-start-1 min-w-0 self-center py-4 pr-4 sm:self-end sm:pt-5 sm:pb-0">
        <h1 className="text-[22px] leading-[1.05] tracking-tight uppercase sm:text-[36px]">
          {last && <span className="block font-normal">{first} </span>}<span className="block font-extrabold wrap-break-word">{last || first}</span>
        </h1>
        <p className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[14px] sm:text-[15px]">
          {about.map((part, i) => <span key={i} className="flex items-center gap-2.5">{i > 0 && <Dot />}{part}</span>)}
        </p>
        {earlier.length > 0 && <p className="mt-1 text-[14px] text-soft">Also played for <TeamNames teams={earlier} /> this season</p>}
      </div>
      {/* In the empty space beside the first name, and on phones beside the facts. */}
      <Link to={`/compare/players?ids=${player.id}`} className="col-start-2 row-start-1 mt-5 inline-flex h-9 self-start justify-self-end items-center rounded-full bg-accent px-6 font-bold text-on-accent hover:brightness-110 max-sm:row-start-3 max-sm:mt-3.5 max-sm:mr-4 sm:max-lg:mr-4">Compare</Link>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 max-sm:col-span-full max-sm:border-t max-sm:border-line max-sm:px-4 max-sm:py-3 sm:self-start sm:pt-4 sm:pr-4 sm:pb-5">
        <OverallRating stat={player.stats[RATING]} />
        <RatingParts offense={player.stats.OFFENSE_RATING} defense={player.stats.DEFENSE_RATING} />
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] content-center gap-x-4 gap-y-2 border-line text-[14.5px] max-lg:border-t max-lg:py-3.5 max-lg:pr-4 max-sm:col-span-full max-sm:row-start-3 max-sm:px-4 lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:my-5 lg:border-l lg:px-5 xl:px-8">
        {facts(player).map(([name, value]) => [
          <dt key={name} className="caps self-center">{name}</dt>, <dd key={`${name} value`} className="font-semibold">{value}</dd>,
        ])}
      </dl>
    </header>
  )
}
