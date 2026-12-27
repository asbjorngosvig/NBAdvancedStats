import { useEffect, useState, type ReactNode } from "react"
import { useParams } from "react-router"
import { NameLink } from "../components/Names"
import { Failed, isMissing, Loading, usePageTitle } from "../components/Page"
import { PhotoCredit } from "../components/ProfileCard"
import type { GameRow } from "../components/Sections"
import { useAddress } from "../lib/address"
import { useApi, type GameDetails, type Player } from "../lib/api"
import { averageCard, describe, fileName, gameCard, type Card } from "../lib/card"
import { localDay, showDay } from "../lib/dates"
import { HEIGHT, makePicture, WIDTH } from "../lib/draw"
import { LAST_10, usePeriod } from "../lib/period"

/** The card as a picture, which can also be saved by pressing it, and the button to download it. */
function Picture({ card, children }: { card: Card; children: ReactNode }) {
  const key = JSON.stringify(card), [attempt, setAttempt] = useState(0)
  const [made, setMade] = useState<{ key: string; url?: string }>()
  useEffect(() => {
    let current = true, url: string | undefined
    makePicture(JSON.parse(key) as Card).then((blob) => {
      if (current) setMade({ key, url: url = URL.createObjectURL(blob) })
    }, () => current && setMade({ key }))
    return () => {
      current = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [key, attempt])
  const now = made?.key === key ? made : undefined
  return (
    <div className="gap-6 md:grid md:grid-cols-[minmax(0,11fr)_minmax(0,9fr)]">
      <div className="grid items-center overflow-hidden rounded-lg bg-raised" style={{ aspectRatio: `${WIDTH} / ${HEIGHT}` }}>
        {now?.url ? <img src={now.url} alt={describe(card)} width={WIDTH} height={HEIGHT} className="size-full" />
          : now ? (
            <div role="alert" className="p-6 text-center">
              <p className="mb-3">The card could not be made. Check your connection and try again.</p>
              <button className="control bg-surface" onClick={() => { setMade(undefined); setAttempt((n) => n + 1) }}>Try again</button>
            </div>
          ) : <Loading />}
      </div>
      <div className="flex min-w-0 flex-col items-start gap-4 max-md:mt-4">
        {children}
        {now?.url && <a href={now.url} download={fileName(card)} className="inline-flex h-10 items-center rounded-full bg-accent px-6 font-bold text-on-accent hover:brightness-110">Download image</a>}
        {card.photo && <div className="text-[13px] text-soft"><PhotoCredit photo={card.photo} /><p>Keep the credit on the image when you share it.</p></div>}
      </div>
    </div>
  )
}

/** What the card is about: the average of a season or of the last ten games, or one game of this season. */
function Choice({ player, games, game }: { player?: Player; games: GameRow[]; game?: GameDetails }) {
  const { value } = usePeriod(), [params, set] = useAddress(), chosen = params.get("game")
  const seasons = player?.seasons ?? [], known = !value || value === LAST_10 || seasons.includes(value)
  const day = (start: string | null, date: string) => showDay(localDay(start, date), { month: "short", day: "numeric" })
  return (
    <label className="flex w-full max-w-[320px] flex-col gap-1.5"><span className="caps">Stats from</span>
      <select className="control" value={chosen ? `game ${chosen}` : value} onChange={(e) => {
        const [, id] = e.target.value.split("game ")
        set(id ? { game: id, season: null } : { game: null, season: e.target.value }, true)
      }}>
        <optgroup label="Averages">
          <option value="">This season</option>
          <option value={LAST_10}>Last 10 games</option>
          {!known && <option>{value}</option>}
          {seasons.map((s) => <option key={s}>{s}</option>)}
        </optgroup>
        {(games.length > 0 || chosen) && <optgroup label="Games">
          {chosen && !games.some((g) => g.GAME_ID === chosen) && <option value={`game ${chosen}`}>{game ? `${day(game.start, game.date)}: ${game.away.team} @ ${game.home.team}` : "One game"}</option>}
          {games.map((g) => <option key={g.GAME_ID} value={`game ${g.GAME_ID}`}>{day(g.START_UTC, g.GAME_DATE)}: {g.MATCHUP}, {g.PTS ?? "–"} PTS</option>)}
        </optgroup>}
      </select>
    </label>
  )
}

export default function PlayerCardPage() {
  const id = useParams().id ?? "", at = `/players/${encodeURIComponent(id)}`, period = usePeriod(), chosen = useAddress()[0].get("game")
  const game = useApi<GameDetails>(chosen ? `/games/${encodeURIComponent(chosen)}` : null)
  const player = useApi<Player>(!chosen ? period.path(at) : game.data ? `${at}?season=${game.data.season}` : null)
  const games = useApi<{ rows: GameRow[] }>(player.data ? `${at}/games` : null)
  const noPlayer = !!player.error && isMissing(player.error)
  const error = game.error ?? (chosen && noPlayer ? undefined : player.error) // the game has the name as well
  const ready = player.data || (game.data && noPlayer)
  const card = !ready ? null : chosen ? game.data && gameCard(game.data, Number(id), player.data ?? null) : averageCard(player.data!)
  const name = card?.name.join(" ").trim() ?? player.data?.name
  usePageTitle(name && `${name}, player card`)
  if (error) return <Failed error={error} retry={game.error ? game.retry : player.retry}
    missing={game.error ? "There is no game here." : period.missing(period.value ? "This player could not be found." : "This player has not played this season.")} />
  if (!ready) return <Loading />
  const about = (
    <>
      <div className="max-w-full"><p className="caps mb-1">Player card</p><h1 className="wrap-break-word">{name ? <NameLink kind="players" id={id}>{name}</NameLink> : "Unknown player"}</h1></div>
      <Choice player={player.data} games={games.data?.rows ?? []} game={game.data} />
    </>
  )
  return (
    <section className="panel mx-auto max-w-[900px] p-4 sm:p-5">
      {card ? <Picture card={card}>{about}</Picture>
        : <div className="flex flex-col gap-4">{about}<p className="text-soft">{chosen ? "There are no stats for this player in this game." : "There are no stats to put on a card here. Choose something else."}</p></div>}
    </section>
  )
}
