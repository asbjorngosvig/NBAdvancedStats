import type { ReactNode } from "react"
import { Link } from "react-router"
import type { Trophy } from "../lib/api"
import { usePeriodLink } from "../lib/period"
import { hasLogo, teamColor } from "../lib/teams"
import { TeamLogo } from "./TeamMark"
import { Trophies } from "./Trophies"

/** A photo with a free license, and what the license asks to be shown with it. */
export type Photo = { src: string; by: string; license: string; license_url: string | null; page: string }

/** A photo with the jersey number in the corner, on a slanted panel. Without a photo it has the number or the team's logo on the
 *  team's colour. */
function Mark({ team, text, behind, photo }: { team: string | null; text: string; behind?: string; photo?: Photo }) {
  const color = teamColor(team), clipPath = "polygon(0 0, 100% 0, 78% 100%, 0 100%)"
  if (photo) return (
    <div aria-hidden className="relative min-h-24 self-stretch overflow-hidden bg-raised" style={{ clipPath }}>
      <img src={photo.src} alt="" width={400} height={440} className="absolute inset-0 size-full object-cover object-[42%_20%]" />
      <div className="absolute inset-0" style={{ background: `linear-gradient(to top, color-mix(in oklab, ${color} 60%, #000), transparent 42%)` }} />
      <span className="absolute bottom-1.5 left-2 text-[24px] leading-none font-black text-white tabular-nums text-shadow-md md:bottom-2.5 md:left-3.5 md:text-[44px]">{text}</span>
    </div>
  )
  return (
    <div aria-hidden data-behind={behind ?? ""}
      className="relative flex min-h-24 items-center justify-center self-stretch overflow-hidden pr-[14%] before:absolute before:-bottom-[0.2em] before:-left-[0.06em] before:text-[84px] before:leading-none before:font-black before:tracking-tighter before:text-ink before:opacity-10 before:content-[attr(data-behind)] md:before:text-[130px]"
      style={{ clipPath,
        background: `linear-gradient(115deg, color-mix(in oklab, ${color} 62%, var(--surface)), color-mix(in oklab, ${color} 26%, var(--surface)))` }}>
      {text === team && hasLogo(team) ? <TeamLogo team={team} className="relative size-17 md:size-33" /> : <span className={`relative leading-none font-black tracking-tight text-ink tabular-nums ${text.length > 2 ? "text-[32px] md:text-[62px]" : "text-[46px] md:text-[92px]"}`}>{text}</span>}
    </div>
  )
}

const Dot = () => <span aria-hidden className="text-soft">•</span>

/** Names and values, for a `dl`. */
const Facts = ({ facts }: { facts: [name: string, value: ReactNode][] }) => facts.map(([name, value]) => [
  <dt key={name} className="caps self-center">{name}</dt>, <dd key={`${name} value`} className="font-semibold">{value}</dd>,
])

function Compare({ to, className }: { to: string; className: string }) {
  const link = usePeriodLink()
  return <Link to={link(to)} className={`inline-flex h-9 items-center rounded-full bg-accent px-6 font-bold text-on-accent hover:brightness-110 ${className}`}>Compare</Link>
}

/** The facts and the button of a card that has none of them, further down on the page. */
export const FactsPanel = ({ facts, compare }: { facts: [name: string, value: ReactNode][]; compare: string }) => (
  <section aria-label="Details" className="panel mb-4 flex items-start gap-3 p-4">
    <dl className="grid flex-1 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-[14.5px]"><Facts facts={facts} /></dl>
    <Compare to={compare} className="px-4" />
  </section>
)

/** The top of the page of a player or a team: who it is, how good, and the facts. The last part of the name is bold. */
export function ProfileCard({ team, mark, behind, name: [first, last], action, about, note, compare, rating, facts, photo, trophies = [] }: {
  team: string | null; mark: string; behind?: string; name: [first: string, last: string]; action?: ReactNode; about: ReactNode[]; note?: ReactNode
  compare?: string; rating: ReactNode; facts: [name: string, value: ReactNode][]; photo?: Photo; trophies?: Trophy[]
}) {
  return (
    <>
      <header className={`panel ${photo ? "mb-1" : "mb-4"} grid grid-cols-[104px_minmax(0,1fr)] gap-x-4 overflow-hidden md:grid-cols-[210px_minmax(0,1fr)] md:gap-x-6 lg:grid-cols-[200px_minmax(0,1fr)_auto] lg:gap-x-5 xl:grid-cols-[250px_minmax(0,1fr)_auto] xl:gap-x-7`}>
        <div className="col-start-1 row-start-1 grid md:row-span-3 lg:row-span-2"><Mark team={team} text={mark} behind={behind} photo={photo} /></div>
        <div className={`col-start-2 row-start-1 min-w-0 self-center py-4 pr-4 md:self-end md:pt-5 ${facts.length ? "md:pb-0" : ""}`}>
          <div className="flex items-end gap-1 md:gap-2">
            <h1 className="min-w-0 text-[22px] leading-[1.05] tracking-tight uppercase md:text-[36px]">
              {first && <span className="block font-normal">{first} </span>}<span className="block font-extrabold wrap-break-word">{last}</span>
            </h1>
            {action && <div className="-my-2">{action}</div>}
          </div>
          <p className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[14px] md:text-[15px]">
            {about.map((part, i) => <span key={i} className="flex items-center gap-2.5">{i > 0 && <Dot />}{part}</span>)}
          </p>
          {note && <p className="mt-1 text-[14px] text-soft">{note}</p>}
        </div>
        {/* In the empty space beside the first name, and on small screens beside the facts. */}
        {compare && <Compare to={compare} className="col-start-2 row-start-1 mt-5 self-start justify-self-end max-md:row-start-3 max-md:my-3.5 max-md:px-4 max-lg:mr-4" />}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 empty:hidden max-md:col-span-full max-md:border-t max-md:border-line max-md:px-4 max-md:py-3 md:self-start md:pt-4 md:pr-4 md:pb-5">
          {rating}
        </div>
        {/* On small screens the first two facts leave room for the button. */}
        {facts.length > 0 && <dl className="grid grid-cols-[auto_minmax(0,1fr)] content-center gap-x-4 gap-y-2 border-line text-[14.5px] max-lg:border-t max-lg:py-3.5 max-lg:pr-4 max-md:col-span-full max-md:row-start-3 max-md:px-4 max-md:[&>dd:nth-of-type(-n+2)]:pr-30 lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:my-5 lg:border-l lg:px-5 xl:px-8">
          <Facts facts={facts} />
        </dl>}
        <Trophies trophies={trophies} />
      </header>
      {photo && <p className="mb-3 px-1 text-right text-[11.5px] text-soft">
        Photo: <a href={photo.page} className="underline hover:text-ink">{photo.by}</a>, {photo.license_url
          ? <a href={photo.license_url} className="underline hover:text-ink">{photo.license}</a> : photo.license}, cropped
      </p>}
    </>
  )
}
