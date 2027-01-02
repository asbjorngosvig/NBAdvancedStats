import { memo, useDeferredValue, useEffect, useMemo, useState } from "react"
import { Link, useLocation } from "react-router"
import { Failed, Loading, PageHead, usePageTitle, useServerSummary } from "../components/Page"
import { useApi } from "../lib/api"
import { plain } from "../lib/plain"

/** `first` and `last` are the first and last season with stats. */
type Listed = { id: number; name: string; letter: string; first: string; last: string }
type Group = { letter: string; players: Listed[] }

const TITLE = "NBA player directory"
const idOf = (letter: string) => `letter-${letter === "#" ? "other" : letter}`
const nameOf = (letter: string) => (letter === "#" ? "Other" : letter)

/** Everyone with a page, by last name. */
export default function PlayerDirectoryPage() {
  const { data, error, retry } = useApi<{ players: Listed[] }>("/player-directory")
  const [text, setText] = useState("")
  const wanted = useDeferredValue(text) // typing goes before drawing the long list
  const { hash, key } = useLocation()
  usePageTitle(data && TITLE)
  const summary = useServerSummary() // has the title too

  const known = useMemo(() => (data?.players ?? []).map((player) => ({ player, name: plain(player.name) })), [data])
  const { groups, count } = useMemo(() => {
    const words = plain(wanted).split(" ").filter(Boolean)
    const found = wanted.trim() && !words.length ? [] : known.filter(({ name }) => words.every((w) => name.includes(w)))
    const byLetter = new Map<string, Listed[]>()
    for (const { player } of found) {
      const group = byLetter.get(player.letter)
      if (group) group.push(player)
      else byLetter.set(player.letter, [player])
    }
    return { groups: [...byLetter].map(([letter, players]): Group => ({ letter, players })), count: found.length }
  }, [known, wanted])

  // The letters are not there yet when the page opens. The key changes when the same letter is chosen again.
  useEffect(() => {
    const group = data && hash ? document.getElementById(hash.slice(1)) : null
    group?.scrollIntoView()
    group?.focus({ preventScroll: true }) // so that the Tab key goes on from there
  }, [data, hash, key])

  if (!data) return (
    <>
      {!summary && <PageHead title={TITLE} />}
      {error ? <Failed error={error} retry={retry} missing="The player directory is not available right now." /> : <Loading />}
    </>
  )
  return (
    <>
      <PageHead title={TITLE} text="Current and former players by last name, with the regular seasons that have stats." />
      <div className="panel mb-4 p-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <input className="control w-full max-w-[340px] placeholder:text-soft" type="search" value={text} onChange={(e) => setText(e.target.value)}
            placeholder="Find a player" aria-label="Find a player in the directory" />
          <p aria-live="polite" className="text-soft">{count.toLocaleString("en-US")} {count === 1 ? "player" : "players"}</p>
        </div>
        {groups.length > 0 && (
          <nav aria-label="Players by last name" className="mt-3 flex flex-wrap gap-1">
            {groups.map(({ letter }) => (
              <Link key={letter} to={`#${idOf(letter)}`} className="flex h-9 min-w-9 items-center justify-center rounded px-2 font-semibold text-soft hover:bg-raised hover:text-ink">{nameOf(letter)}</Link>
            ))}
          </nav>
        )}
      </div>
      {groups.length ? <Groups groups={groups} />
        : <p className="py-16 text-center text-soft">{text.trim() ? `No player matches “${text.trim()}”.` : "There are no players yet."}</p>}
    </>
  )
}

const Groups = memo(({ groups }: { groups: Group[] }) => (
  <div className="panel px-4 pb-4">
    {groups.map(({ letter, players }) => (
      <div key={letter} id={idOf(letter)} tabIndex={-1} className="pt-4 outline-none">
        <h2 className="mb-1">{nameOf(letter)}</h2>
        <ul className="gap-x-6 sm:columns-2 lg:columns-3">
          {players.map((p) => (
            <li key={p.id} className="h-9 break-inside-avoid border-b border-row">
              <Link to={`/players/${p.id}`} className="group flex h-full items-center justify-between gap-3 hover:bg-raised">
                <span title={p.name} className="truncate font-bold group-hover:underline">{p.name}</span>{" "}
                <span className="shrink-0 text-[12px] text-soft tabular-nums">{p.first === p.last ? p.first : `${p.first} to ${p.last}`}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    ))}
  </div>
))
