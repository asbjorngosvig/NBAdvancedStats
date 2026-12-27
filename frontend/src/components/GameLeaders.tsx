import type { GameDetails, GameSide } from "../lib/api"
import { format } from "../lib/format"
import PHOTOS from "../lib/photos.json"
import { STOCKS, titleOf } from "../lib/stats"
import { teamColor } from "../lib/teams"
import { NameLink } from "./Names"
import { Panel } from "./Page"
import type { Photo } from "./ProfileCard"
import { TeamMark } from "./TeamMark"

type Player = GameSide["players"][number]

const LED: { stat: string; name: string; more: (n: (stat: string) => string) => string }[] = [
  { stat: "PTS", name: "Points", more: (n) => `${n("FGM")}-${n("FGA")} FG, ${n("FTM")}-${n("FTA")} FT` },
  { stat: "AST", name: "Assists", more: (n) => `${n("TOV")} TOV, ${n("MIN")} MIN` },
  { stat: "REB", name: "Rebounds", more: (n) => `${n("DREB")} DREB, ${n("OREB")} OREB` },
  { stat: "STOCKS", name: "Stocks", more: (n) => `${n("STL")} STL, ${n("BLK")} BLK` },
]

/** Those with the most of a stat in a team, where the one who played the most is first. Nobody leads with nothing. */
function leaders({ players }: GameSide, stat: string): Player[] {
  const most = Math.max(0, ...players.map((p) => p.stats[stat] ?? 0))
  return most ? players.filter((p) => p.stats[stat] === most) : []
}

const photoOf = (id: number) => (PHOTOS as Record<string, Omit<Photo, "src">>)[id]

/** The player's photo, or the initials on the team's colour. */
function Face({ player, team }: { player: Player; team: string | null }) {
  const color = teamColor(team), [first, ...rest] = player.name.split(" ")
  return (
    <span aria-hidden className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full text-[16px] font-extrabold text-ink"
      style={{ background: `linear-gradient(115deg, color-mix(in oklab, ${color} 50%, var(--surface)), color-mix(in oklab, ${color} 24%, var(--surface)))` }}>
      {photoOf(player.id) ? <img src={`/photos/${player.id}.webp`} alt="" width={400} height={440} loading="lazy" className="size-full origin-[50%_24%] scale-[1.7] object-cover object-top" /> : (first[0] + (rest[0]?.[0] ?? "")).toUpperCase()}
    </span>
  )
}

function Leader({ side, other, stat, more, home = false }: { side: GameSide; other: GameSide; stat: string; more: (typeof LED)[number]["more"]; home?: boolean }) {
  const [player, ...tied] = leaders(side, stat)
  if (!player) return <div className={`text-soft ${home ? "text-right" : ""}`}>–</div>
  const value = player.stats[stat]!, [first, ...rest] = player.name.split(" ")
  return (
    <div className={`min-w-0 ${home ? "text-right" : ""}`}>
      <div className={`flex items-center gap-3 ${home ? "flex-row-reverse" : ""}`}>
        <Face player={player} team={side.team} />
        <strong className={`text-[28px] leading-none tabular-nums ${value >= (leaders(other, stat)[0]?.stats[stat] ?? 0) ? "font-extrabold" : "font-semibold text-soft"}`}>{value}</strong>
      </div>
      <p className={`mt-2 flex items-baseline gap-1.5 ${home ? "justify-end" : ""}`}>
        <NameLink kind="players" id={player.id} className="truncate">{rest.length ? `${first[0]}. ${rest.join(" ")}` : first}</NameLink>
        {tied.length > 0 && <span title={`As many: ${tied.map((p) => p.name).join(", ")}`} className="shrink-0 text-[13px] text-soft">+{tied.length}</span>}
      </p>
      <p className="text-[13px] text-soft tabular-nums">{more((s) => format(player.stats[s], "whole"))}</p>
    </div>
  )
}

/** The best of both teams beside each other, with the visiting team to the left. */
export function GameLeaders({ away, home }: Pick<GameDetails, "away" | "home">) {
  const shown = new Set([away, home].flatMap((side) => LED.flatMap(({ stat }) => leaders(side, stat)[0]?.id ?? [])))
  const credits = [...shown].flatMap((id) => photoOf(id) ? [{ id, ...photoOf(id) }] : [])
  return (
    <Panel title="Game leaders" className="mb-4">
      <ul aria-label="Game leaders" className="grid gap-x-8 sm:grid-cols-2">
        {LED.map(({ stat, name, more }) => (
          <li key={stat} aria-label={name} className="border-t border-row py-3.5">
            <div className="mb-3 flex items-center justify-between">
              <TeamMark team={away.team} /><h3 title={stat === "STOCKS" ? STOCKS.title : titleOf("players", stat)} className="caps">{name}</h3><TeamMark team={home.team} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Leader side={away} other={home} stat={stat} more={more} /><Leader side={home} other={away} stat={stat} more={more} home />
            </div>
          </li>
        ))}
      </ul>
      {credits.length > 0 && <p className="text-right text-[11.5px] text-soft">Photos, cropped: {credits.map(({ id, by, page, license, license_url }, i) => (
        <span key={id}>{i > 0 && "; "}<a href={page} className="underline hover:text-ink">{by}</a>, {license_url ? <a href={license_url} className="underline hover:text-ink">{license}</a> : license}</span>
      ))}</p>}
    </Panel>
  )
}
