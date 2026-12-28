import { useEffect, useRef, useState } from "react"
import { NameLink } from "../components/Names"
import { Failed, Loading, Page } from "../components/Page"
import type { Photo } from "../components/ProfileCard"
import { StatName, useStatGroup } from "../components/StatName"
import { TeamLogo, TeamMark } from "../components/TeamMark"
import { TierBadge } from "../components/Tier"
import { useApi, type Row } from "../lib/api"
import { explain, explainNumbers } from "../lib/explain"
import { format } from "../lib/format"
import PHOTOS from "../lib/photos.json"
import { addResult, nextPair, pairName, PICK_PATH, PICK_STATS, preferred, readResults, sendAnswer, type Pair, type Pairs, type Results, type Split } from "../lib/pick"
import { perGame } from "../lib/profile"
import { teamColor } from "../lib/teams"
import { RATING } from "../lib/tiers"

const photoOf = (player: Row) => (PHOTOS as Record<string, Omit<Photo, "src">>)[player.id]
const ratingOf = (player: Row) => player[RATING] as number
const CARD = "panel min-w-0 overflow-hidden"

/** Who it was: photo, name, team and rating. */
function Revealed({ player, picked, best }: { player: Row; picked: boolean; best: boolean }) {
  return (
    <section aria-label={player.name} className={`${CARD} relative flex max-sm:flex-col ${best ? "border-accent! ring-1 ring-accent" : ""}`}
      style={{ backgroundImage: `linear-gradient(110deg, color-mix(in oklab, ${teamColor(player.team)} 34%, transparent), transparent 85%)` }}>
      <div aria-hidden className="flex h-[92px] shrink-0 items-center justify-center overflow-hidden sm:h-full sm:w-[36%] sm:max-w-[150px]">
        {photoOf(player) ? <img src={`/photos/${player.id}.webp`} alt="" width={400} height={440} className="size-full object-cover object-[42%_20%]" /> : <TeamLogo team={player.team} className="size-16 sm:size-18" />}
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-2 px-3 py-2 sm:px-5">
        <NameLink kind="players" id={player.id} className="line-clamp-2 text-[15px] leading-tight sm:text-[20px]">{player.name}</NameLink>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 max-sm:gap-x-2">
          <span className="flex items-center gap-2"><TierBadge rating={ratingOf(player)} /><strong className="text-[22px] leading-none tabular-nums sm:text-[26px]">{Math.round(ratingOf(player))}</strong></span>
          {player.team && <TeamMark team={player.team} id={player.team_id} />}
        </div>
      </div>
      {picked && <span className="absolute top-2 left-2 rounded-full bg-accent px-2.5 py-0.5 text-[12px] font-bold text-on-accent">Your pick</span>}
    </section>
  )
}

/** How many percent picked each of the two, in the order of the cards. */
function Everyone({ pair, picked, split: { answers, counted } }: { pair: Pair; picked: number; split: Split }) {
  const [left, right] = pair.map((p) => answers[p.id] ?? 0), total = left + right
  if (total <= Number(counted)) return <p className="pt-1.5 text-center">You are the first to answer this one.</p>
  // Nobody has 0% with an answer, or 100% with one against.
  const part = Math.max(Number(left > 0), Math.min(100 - Number(right > 0), Math.round((100 * left) / total))), parts = [part, 100 - part]
  return (
    <>
      <p className="sr-only">{pair.map((p, i) => `${parts[i]}% picked ${p.name}`).join(", ")}. {total} {total === 1 ? "answer" : "answers"}.</p>
      <div aria-hidden>
        <p className="flex items-baseline justify-between px-1 leading-none">
          <strong className="w-16 text-[20px] leading-none tabular-nums">{parts[0]}%</strong>
          <span>{total.toLocaleString("en-US")} {total === 1 ? "answer" : "answers"}</span>
          <strong className="w-16 text-right text-[20px] leading-none tabular-nums">{parts[1]}%</strong>
        </p>
        <div className="mt-2 flex h-2 gap-0.5 overflow-hidden rounded-full">
          {parts.map((p, i) => p > 0 && <span key={i} style={{ width: `${p}%` }} className={i === picked ? "bg-accent" : "bg-(--bar)"} />)}
        </div>
      </div>
    </>
  )
}

function Game({ data, onResult }: { data: Pairs; onResult: (results: Results) => void }) {
  const [pair, setPair] = useState(() => nextPair(data, readResults().seen))
  const [picked, setPicked] = useState<number | null>(null)
  const [splits, setSplits] = useState<Record<string, Split | null>>({}) // by pair, because an answer can come after the next pick. null when it failed
  const group = useStatGroup<HTMLTableElement>()
  const heading = useRef<HTMLHeadingElement>(null), started = useRef(false)
  // The button that was pressed is gone. From the heading it is one step to the next one, and it reads the result aloud.
  useEffect(() => {
    if (started.current) heading.current?.focus({ preventScroll: true })
  }, [pair, picked])
  if (!pair) return <p className="py-16 text-center text-soft">Too few players have played enough for this. Come back after some more games.</p>

  const best = preferred(pair), [high, low] = [pair[best], pair[1 - best]].map((p) => Math.round(ratingOf(p)))
  const known = picked !== null, names = known ? pair.map((p) => p.name) : ["Player A", "Player B"]
  const pick = (i: number) => {
    started.current = true
    setPicked(i)
    const of = pairName(pair), before = readResults().seen.includes(of) // answered in another tab, or long ago when all pairs are played
    onResult(addResult(pair, i === best)) // first, so that a reload does not count twice
    void sendAnswer(pair, before ? undefined : pair[i]).then((split) => setSplits((all) => ({ ...all, [of]: split })))
  }
  const next = () => {
    setPair(nextPair(data, readResults().seen))
    setPicked(null)
  }
  const answered = splits[pairName(pair)]
  return (
    <div className="mx-auto max-w-[860px]">
      <div className="mb-3 flex min-h-12 items-center justify-between gap-4">
        <h2 ref={heading} tabIndex={-1} className="text-[18px]! leading-snug outline-none sm:text-[20px]!">
          {!known ? "Who is better?" : picked === best ? `Our rating agrees, ${high} to ${low}` : `Our rating prefers ${pair[best].name}, ${high} to ${low}`}
        </h2>
        {known && <button className="flex h-10 shrink-0 items-center rounded-full bg-accent px-6 font-bold text-on-accent hover:brightness-110 max-sm:px-5" onClick={next}>Next pair</button>}
      </div>
      {/* As high before the choice as after it, so that the numbers below stay where they are. */}
      <div className="mb-3 flex h-[230px] flex-col gap-3 sm:h-[218px]">
        <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-1 gap-3 sm:gap-4">
          {pair.map((player, i) => known ? <Revealed key={i} player={player} picked={i === picked} best={i === best} /> : (
            <button key={i} onClick={() => pick(i)} className={`${CARD} group flex flex-col items-center justify-center gap-3 hover:border-accent! sm:gap-4`}>
              <span aria-hidden className="text-[60px] leading-none font-black text-soft sm:text-[72px] group-hover:text-ink">?</span>
              <span className="flex h-10 items-center rounded-full bg-accent px-6 font-bold text-on-accent group-hover:brightness-110">{names[i]}</span>
            </button>
          ))}
        </div>
        {known && answered !== null && <div role="status" className="h-[38px] shrink-0">{answered && <Everyone pair={pair} picked={picked} split={answered} />}</div>}
      </div>
      <div className="panel overflow-hidden">
        <table {...group} className="w-full table-fixed" aria-label="Stats of both players">
          <thead className="sr-only"><tr><th scope="col">{names[0]}</th><th scope="col">Stat</th><th scope="col">{names[1]}</th></tr></thead>
          <tbody>
            {PICK_STATS.map((c) => {
              const [a, b] = pair.map((p) => format(p[perGame(c)], c.format))
              return (
                <tr key={c.stat} className="[&:not(:first-child)>*]:border-t [&>*]:border-row [&>*]:py-2 [&>td]:text-[26px] [&>td]:leading-tight [&>td]:font-bold">
                  <td className="text-right">{a}</td>
                  <th scope="row" aria-label={c.label} title={c.title} className="relative caps text-center">
                    {/* Before the choice a rank or a place in the league would say too much about who they are. */}
                    <StatName cover label={c.label} about={known ? explainNumbers("players", c, pair.map((p) => ({ id: p.id, name: p.name, value: p[perGame(c)] }))) : explain("players", c, "game")} />
                  </th>
                  <td>{b}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {known && pair.map((player) => {
        const photo = photoOf(player)
        return photo && (
          <p key={player.id} className="mt-1 px-1 text-right text-[11.5px] text-soft">
            Photo of {player.name}: <a href={photo.page} className="underline hover:text-ink">{photo.by}</a>, {photo.license_url
              ? <a href={photo.license_url} className="underline hover:text-ink">{photo.license}</a> : photo.license}, cropped
          </p>
        )
      })}
    </div>
  )
}

/** Two players without their names. The visitor picks the better one, and then sees who they are, and what our rating and the others say. */
export default function PickPage() {
  const { data, error, retry } = useApi<Pairs>(PICK_PATH)
  const [{ rounds, agreed }, setResults] = useState(readResults)
  return (
    <Page title="Pick a player" feature={rounds > 0 && (
      <p className="-my-2 text-right leading-tight">
        <strong className="block text-[22px] leading-none tabular-nums sm:text-[26px]">{agreed} of {rounds}</strong>
        {/* Beside the title on phones too, so that nothing moves when it appears. */}
        <span className="text-[13px] text-soft">agreed with <span className="max-sm:hidden">our rating</span><span className="sm:hidden">us</span></span>
      </p>)}>
      {error ? <Failed error={error} retry={retry} missing="There are no players to compare yet." /> : !data ? <Loading /> : <Game data={data} onResult={setResults} />}
    </Page>
  )
}
