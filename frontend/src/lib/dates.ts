/** Days are written as 2026-12-25. Everything shown follows the visitor's own time zone. */
export const visitorDay = (now = new Date(), timeZone?: string) => localDay(now.toISOString(), "", timeZone)

const utc = (day: string) => new Date(`${day}T00:00:00Z`)
const text = (d: Date) => d.toISOString().slice(0, 10)

export const isDay = (day: string | null): day is string =>
  !!day && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(utc(day).getTime()) && text(utc(day)) === day &&
  day > "1946" && day < "2100"

export function addDays(day: string, n: number): string {
  const d = utc(day)
  d.setUTCDate(d.getUTCDate() + n)
  return text(d)
}

export function addMonths(day: string, n: number): string {
  const [year, month] = day.split("-").map(Number)
  return text(new Date(Date.UTC(year, month - 1 + n, 1)))
}

/** The Monday of the week that a day is in. */
export const weekStart = (day: string) => addDays(day, -((utc(day).getUTCDay() + 6) % 7))

/** The days of a month, with nulls so that the first one falls on the right weekday. Weeks start on Monday. */
export function monthGrid(day: string): (string | null)[] {
  const first = addMonths(day, 0)
  const days = utc(addDays(addMonths(day, 1), -1)).getUTCDate()
  const blank = (utc(first).getUTCDay() + 6) % 7
  return [...Array<null>(blank).fill(null), ...Array.from({ length: days }, (_, i) => addDays(first, i))]
}

export const showDay = (day: string, options: Intl.DateTimeFormatOptions) =>
  utc(day).toLocaleDateString("en-US", { ...options, timeZone: "UTC" })

/** The start of a game in the visitor's own time zone, with AM or PM for everyone. */
export const showTime = (start: string | null, timeZone?: string) =>
  start ? new Date(start).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone }) : "Time TBD"

/** The day a game starts in the visitor's own time zone, which can be the day after the American one. `day` is for games without a time. */
export function localDay(start: string | null, day: string, timeZone?: string): string {
  return start ? new Intl.DateTimeFormat("en-CA", { dateStyle: "short", timeZone }).format(new Date(start)) : day
}

/** The items of games on the latest day in the visitor's own time zone, and that day. */
export function latestDay<T extends { start: string | null; date: string }>(items: T[], timeZone?: string): { day: string | undefined; items: T[] } {
  const days = items.map((g) => localDay(g.start, g.date, timeZone)), day = days.toSorted().at(-1)
  return { day, items: items.filter((_, i) => days[i] === day) }
}

/** The start of a game as seen from `day`, for example "7:00 PM", or "Mon 1:00 AM" when it is on another day. */
export function showStart(start: string | null, day: string, timeZone?: string): string {
  const local = localDay(start, day, timeZone)
  const time = showTime(start, timeZone)
  return local === day ? time : `${showDay(local, { weekday: "short" })} ${time}`
}
