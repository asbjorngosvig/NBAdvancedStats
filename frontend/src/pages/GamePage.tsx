import { useMemo, type ReactNode } from "react"
import { Link, useParams } from "react-router"
import { GameLeaders } from "../components/GameLeaders"
import { gameState, isPlaying, won } from "../components/GamesBar"
import { Matchups } from "../components/Matchups"
import { NameLink } from "../components/Names"
import { Failed, Loading, Panel, usePageTitle } from "../components/Page"
import { Preview, PreviewInjuries } from "../components/Preview"
import { Section, SectionBar } from "../components/SectionBar"
import { SmallTable } from "../components/SmallTable"
import { useApi, type GameDetails, type GameSide } from "../lib/api"
import { StatName, useStatGroup } from "../components/StatName"
import { TeamLogo, TeamMark } from "../components/TeamMark"
import { localDay, showDay, showTime } from "../lib/dates"
import { useLive } from "../lib/live"
import { format, type Format } from "../lib/format"
import { explain } from "../lib/explain"
import { columnOf, titleOf } from "../lib/stats"
import { teamColor, teamName } from "../lib/teams"

/** One half of the card: the team's logo at the edge and its score towards the middle. Phones have it all below each other. */
function Half({ side, other, home = false, neutral, playing }: { side: GameSide; other: GameSide; home?: boolean; neutral: boolean; playing: boolean }) {
  const [city, name] = teamName(side.name), winner = !playing && won(side, other), color = teamColor(side.team)
  const here = side.record.wins + side.record.losses > 0 && !neutral && `${side.record.wins}-${side.record.losses} ${home ? "home" : "away"}`
  return (
    <div className={`flex min-w-0 items-center gap-x-4 gap-y-2 p-4 max-lg:flex-col max-lg:text-center lg:py-7 ${home ? "lg:flex-row-reverse lg:pr-7 lg:text-right" : "lg:pl-7"}`}
      style={{ background: `radial-gradient(120% 130% at ${home ? "100%" : "0%"} 100%, color-mix(in oklab, ${color} 30%, transparent), transparent 62%)` }}>
      <TeamLogo team={side.team} className="size-20 max-lg:size-16" />
      <div className="min-w-0 max-w-full">
        {side.id ? <NameLink kind="teams" id={side.id} className="block text-[16px] leading-[1.1] wrap-break-word xl:text-[21px]">
          {city && <span className="block">{city} </span>}<span className="block font-extrabold">{name}</span></NameLink>
          : <span className="text-soft">To be decided</span>}
        {side.wins != null && <p className="mt-1.5 text-[13px] text-soft tabular-nums">{[`${side.wins}-${side.losses}`, here].filter(Boolean).join(", ")}</p>}
      </div>
      {side.score != null && (
        <strong className={`relative text-[44px] leading-none tabular-nums lg:text-[52px] ${home ? "lg:mr-auto" : "lg:ml-auto"} ${winner ? "font-extrabold" : playing ? "font-semibold" : "font-semibold text-soft"}`}>
          {side.score}
          {winner && <span aria-hidden className={`absolute top-1/2 -translate-y-1/2 border-y-[8px] border-y-transparent ${home ? "-right-5 border-r-[10px] border-r-accent lg:right-auto lg:-left-5 lg:border-r-0 lg:border-l-[10px] lg:border-l-accent" : "-right-5 border-r-[10px] border-r-accent"}`} />}
          {winner && <span className="sr-only"> (won)</span>}
        </strong>
      )}
    </div>
  )
}

const periodName = (i: number) => (i < 4 ? `${i + 1}` : i === 4 ? "OT" : `${i - 3}OT`)

function Quarters({ away, home }: { away: GameSide; home: GameSide }) {
  const count = Math.max(away.periods.length, home.periods.length)
  if (!count) return null
  return (
    <table aria-label="Points per quarter" className="mx-auto mt-3 text-[14px]">
      <thead><tr><td />{Array.from({ length: count }, (_, i) => <th key={i} scope="col" className="caps px-2 pb-1 text-center">{periodName(i)}</th>)}
        <th scope="col" title="Total" className="caps px-2 pb-1 text-center">T</th></tr></thead>
      <tbody>{[away, home].map((side) => (
        <tr key={side.team}>
          <th scope="row" className="border-t border-row py-1.5 pr-3 text-left"><TeamMark team={side.team} /></th>
          {side.periods.map((p, i) => <td key={i} className="border-t border-row px-2 py-1.5 text-center text-soft">{p}</td>)}
          <td className="border-t border-row px-2 py-1.5 text-center font-bold">{side.score}</td>
        </tr>))}</tbody>
    </table>
  )
}

function GameCard({ game }: { game: GameDetails }) {
  const { away, home } = game, day = localDay(game.start, game.date), state = gameState({ ...game, date: day }), playing = isPlaying(game)
  const played = game.status === "final"
  const label = [game.label, game.sub_label, game.type !== "Regular Season" && game.type !== game.label && game.type].filter(Boolean).join(" · ")
  return (
    <header className="panel mb-4 overflow-hidden">
      <h1 className="sr-only">{away.name ?? "To be decided"} {game.neutral ? "vs." : "at"} {home.name ?? "To be decided"}</h1>
      <div className="grid grid-cols-2 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <Half side={away} other={home} neutral={game.neutral} playing={playing} />
        <div className="self-center px-6 py-4 text-center max-lg:col-span-2 max-lg:row-start-2 max-lg:border-t max-lg:border-line lg:min-w-[230px]">
          <strong className={`block text-[17px] ${playing ? "text-live" : ""}`}>{played || playing || game.status === "postponed" || state === "Result to come" ? state : showTime(game.start)}</strong>
          <span className="text-[13.5px] text-soft">{showDay(day, { weekday: "short", month: "long", day: "numeric", year: "numeric" })}</span>
          <Quarters away={away} home={home} />
        </div>
        <Half side={home} other={away} neutral={game.neutral} playing={playing} home />
      </div>
      <p className="flex flex-wrap justify-center gap-x-4 border-t border-line px-4 py-2.5 text-center text-[13px] text-soft">
        {[label, [game.arena, game.city].filter(Boolean).join(", "), game.neutral && "Neutral court", game.national_tv && `US TV: ${game.national_tv}`]
          .filter(Boolean).map((text) => <span key={String(text)}>{text}</span>)}
      </p>
    </header>
  )
}

const COUNTS = ["PTS", "REB", "AST", "STL", "BLK", "TOV"]
const SHOTS = [["FG", "FGM", "FGA", "Field goals made and attempted"], ["3P", "FG3M", "FG3A", "Threes made and attempted"], ["FT", "FTM", "FTA", "Free throws made and attempted"]]
type Line = Record<string, number | null>
const made = (s: Line, m: string, a: string) => `${format(s[m], "whole")}-${format(s[a], "whole")}`

/** What the columns of the box score are sorted by. Shots go by those made. */
const SORTED_BY = ["MIN", ...COUNTS, ...SHOTS.map(([, m]) => m), "OREB", "DREB", "PF", "TS_PCT", "USG_PCT", "PLUS_MINUS"]

function BoxScore({ side, other }: { side: GameSide; other: GameSide }) {
  const cells = (s: Line, plusMinus: number | null): ReactNode[] => [
    <strong>{format(s.PTS, "whole")}</strong>, ...COUNTS.slice(1).map((c) => format(s[c], "whole")),
    ...SHOTS.map(([, m, a]) => made(s, m, a)), format(s.OREB, "whole"), format(s.DREB, "whole"), format(s.PF, "whole"),
    format(s.TS_PCT, "share"), s.USG_PCT == null ? "–" : format(s.USG_PCT, "percent"),
    <span className={(plusMinus ?? 0) > 0 ? "text-good" : (plusMinus ?? 0) < 0 ? "text-bad" : ""}>{format(plusMinus, "signed").replace(".0", "")}</span>,
  ]
  const name = side.name ?? side.team ?? ""
  return (
    <Panel title={name} className="mb-4">
      <SmallTable pin sorted="MIN" label={`Box score of ${name}`} head={[["Player", ""], ["MIN", "Minutes on the court"], ...COUNTS.map((c): [string, string] => [c, titleOf("players", c)]),
        ...SHOTS.map(([label, , , title]): [string, string] => [label, title]), ["OREB", titleOf("players", "OREB")], ["DREB", titleOf("players", "DREB")], ["PF", "Personal fouls"],
        ["TS%", titleOf("players", "TS_PCT")], ["USG%", titleOf("players", "USG_PCT")], ["+/−", "Plus/minus: team's margin with the player on the court"]]}
        rows={[...side.players.map((p) => ({ key: p.id, values: [null, ...SORTED_BY.map((c) => p.stats[c])], cells: [<NameLink kind="players" id={p.id}>{p.name}</NameLink>, format(p.stats.MIN, "whole"), ...cells(p.stats, p.stats.PLUS_MINUS)] })),
          ...(side.stats ? [{ key: "team", last: true, cells: [<strong className="font-extrabold">Team</strong>, "", ...cells(side.stats, side.score == null || other.score == null ? null : side.score - other.score)] }] : [])]} />
    </Panel>
  )
}

/** What is shown, and what the bars and the bold number go by. The second list of a shot is made and taken. */
const COMPARED: { stat: string; name: string; as: Format; shots?: [string, string]; low?: boolean; plain?: boolean }[] = [
  { stat: "FG_PCT", name: "Field goals", as: "share", shots: ["FGM", "FGA"] }, { stat: "FG3_PCT", name: "Threes", as: "share", shots: ["FG3M", "FG3A"] },
  { stat: "FT_PCT", name: "Free throws", as: "share", shots: ["FTM", "FTA"] }, { stat: "EFG_PCT", name: "Effective field goals", as: "share" }, { stat: "TS_PCT", name: "True shooting", as: "share" },
  { stat: "REB", name: "Rebounds", as: "whole" }, { stat: "OREB", name: "Offensive rebounds", as: "whole" }, { stat: "DREB", name: "Defensive rebounds", as: "whole" },
  { stat: "AST", name: "Assists", as: "whole" }, { stat: "STL", name: "Steals", as: "whole" }, { stat: "BLK", name: "Blocks", as: "whole" },
  { stat: "TOV", name: "Turnovers", as: "whole", low: true }, { stat: "PF", name: "Fouls", as: "whole", low: true },
  { stat: "ORTG", name: "Points per 100 possessions", as: "one" }, { stat: "PACE", name: "Possessions per 48 minutes", as: "one", plain: true },
]

function TeamStats({ away, home }: { away: GameSide; home: GameSide }) {
  const sides = [away, home], group = useStatGroup<HTMLTableElement>()
  return (
    <Panel title="Team stats">
      <table {...group} aria-label="Team stats" className="w-full table-fixed">
        <thead><tr>
          <th scope="col" className="w-[30%] pb-2 text-right text-[15px] sm:w-[36%]"><TeamMark team={away.team} /></th><td />
          <th scope="col" className="w-[30%] pb-2 text-left text-[15px] sm:w-[36%]"><TeamMark team={home.team} /></th>
        </tr></thead>
        <tbody>
          {COMPARED.map(({ stat, name, as, shots, low, plain }) => {
            const [a, b] = sides.map((s) => s.stats?.[stat] ?? null), total = (a ?? 0) + (b ?? 0)
            const cell = (side: GameSide, own: number | null, theirs: number | null, right: boolean) => {
              const better = !plain && own != null && theirs != null && (low ? own < theirs : own > theirs)
              const count = shots && <span className="text-[13px] font-normal text-soft">{made(side.stats!, ...shots)}</span>
              return (
                <td className="border-t border-row py-2">
                  <span className={`flex items-baseline gap-2 ${right ? "" : "flex-row-reverse"} ${better ? "font-bold" : ""}`}>{format(own, as)}{as === "share" && own != null && "%"}{count}</span>
                  <span aria-hidden className={`mt-1 flex h-1.5 overflow-hidden rounded-full bg-raised ${right ? "" : "justify-end"}`}>
                    <span className="rounded-full" style={{ width: `${total ? (100 * (own ?? 0)) / total : 0}%`, background: better || plain ? teamColor(side.team) : "var(--bar)" }} />
                  </span>
                </td>
              )
            }
            return (
              <tr key={stat}>
                {cell(away, a, b, false)}
                <th scope="row" aria-label={name} title={titleOf("teams", stat)} className="relative border-t border-row px-2 py-2 text-center text-[13px] font-medium text-soft">
                  <StatName cover label={name} about={explain("teams", columnOf("teams", stat))} /></th>
                {cell(home, b, a, true)}
              </tr>
            )
          })}
        </tbody>
      </table>
    </Panel>
  )
}

/** Why there are no stats, and what to look at instead. */
function NoStats({ game }: { game: GameDetails }) {
  const { away, home } = game
  const text = game.score_at && !isPlaying(game) ? "The stats will be here soon."
    : game.status === "final" ? "There are no player and team stats for this game."
    : game.status === "postponed" ? "This game is postponed." : "The stats will be here after the game."
  return (
    <div className="panel flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4">
      <p className="text-soft">{text}</p>
      {away.id && home.id && <Link to={`/compare/teams?ids=${away.id},${home.id}`} className="control inline-flex items-center">Compare the teams</Link>}
    </div>
  )
}

export function GamePage() {
  const { data, error, retry } = useApi<GameDetails>(`/games/${encodeURIComponent(useParams().id ?? "")}`)
  const saved = useMemo(() => data && [data], [data]), game = useLive(saved)?.[0]
  usePageTitle(game && `${game.away.name ?? "TBD"} ${game.neutral ? "vs." : "at"} ${game.home.name ?? "TBD"}`)
  if (error) return <Failed error={error} retry={retry} missing="There is no game here." />
  if (!game) return <Loading />
  const { away, home } = game, upcoming = game.status !== "final" && game.status !== "postponed" && away.id && home.id
  return (
    <>
      <GameCard game={game} />
      {upcoming ? (
        <div className="items-start gap-4 lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Preview game={game} />
          <div className="min-w-0"><PreviewInjuries game={game} /><Matchups game={game} /></div>
        </div>
      ) : !away.stats || !home.stats ? <><Matchups game={game} /><NoStats game={game} /></> : (
        <>
          <div className="gap-4 lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <GameLeaders away={away} home={home} />
            <Matchups game={game} />
          </div>
          <SectionBar key={game.id} names={["Box score", "Team stats"]} />
          <Section id="box-score"><BoxScore side={away} other={home} /><BoxScore side={home} other={away} /></Section>
          <Section id="team-stats"><TeamStats away={away} home={home} /></Section>
        </>
      )}
    </>
  )
}
