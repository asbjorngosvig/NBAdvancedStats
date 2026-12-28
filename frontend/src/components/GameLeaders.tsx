import type { GameDetails, GameSide } from "../lib/api"
import { format } from "../lib/format"
import { explain } from "../lib/explain"
import { columnOf } from "../lib/stats"
import { teamColor } from "../lib/teams"
import { NameLink } from "./Names"
import { Panel } from "./Page"
import { StatName, useStatGroup } from "./StatName"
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

/** The player's initials on the team's colour. */
function Face({ player, team }: { player: Player; team: string | null }) {
  const color = teamColor(team), [first, ...rest] = player.name.split(" ")
  return (
    <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full text-[16px] font-extrabold text-ink"
      style={{ background: `linear-gradient(115deg, color-mix(in oklab, ${color} 50%, var(--surface)), color-mix(in oklab, ${color} 24%, var(--surface)))` }}>
      {(first[0] + (rest[0]?.[0] ?? "")).toUpperCase()}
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
  const group = useStatGroup<HTMLUListElement>()
  return (
    <Panel title="Game leaders" className="mb-4">
      <ul {...group} aria-label="Game leaders" className="grid gap-x-8 sm:grid-cols-2">
        {LED.map(({ stat, name, more }) => (
          <li key={stat} aria-label={name} className="border-t border-row py-3.5">
            <div className="mb-3 flex items-center justify-between">
              <TeamMark team={away.team} /><h3 aria-label={name} title={columnOf("players", stat).title} className="relative caps"><StatName cover label={name} about={explain("players", columnOf("players", stat))} className="after:-inset-2!" /></h3><TeamMark team={home.team} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Leader side={away} other={home} stat={stat} more={more} /><Leader side={home} other={away} stat={stat} more={more} home />
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  )
}
