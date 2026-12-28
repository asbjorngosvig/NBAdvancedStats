import type { ReactNode } from "react"
import { around, dayTicks, fitNames, inside, mean, nameOf, placeLabels, show, single, textWidth, ticks, tickTexts, wrap, type Box, type CareerPoint, type LogPoint, type LogStat } from "../lib/diagram"
import { localDay, showDay, visitorDay } from "../lib/dates"
import { format, unit, type Format } from "../lib/format"
import { formatOf, type Column, type Mode } from "../lib/stats"
import { hasLogo } from "../lib/teams"

// Every diagram is drawn by a function of the width, so the page and the downloaded image are the same drawing in two sizes.
// The image is made without the style sheets of the page. So everything is in attributes, and colours are the site's variables.

/** Something to point at, with what to say about it. `also` is a second place for it, and `area` a part that belongs to it.
 *  `id` is the player or team, and `game` the game it is about. With `row` the whole area is marked. */
export type Spot = { x: number; y: number; name: string; text: string[]; also?: { x: number; y: number }; area?: Box; id?: number; game?: string; row?: boolean }
export type Drawn = { height: number; body: ReactNode; spots: Spot[] }
export type Draw = (width: number) => Drawn

export const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"]
const INK = "var(--ink)", SOFT = "var(--soft)", LINE = "var(--line)", SURFACE = "var(--surface)", ACCENT = "var(--accent)"
/** Below this width names are shorter and numbers fewer. */
const small = (width: number) => width < 560
const HALO = { stroke: SURFACE, strokeWidth: 3.5, strokeLinejoin: "round", paintOrder: "stroke" } as const

function Text({ x, y, size = 12, anchor = "start", weight = 450, fill = SOFT, halo = false, children }: {
  x: number; y: number; size?: number; anchor?: "start" | "middle" | "end"; weight?: number; fill?: string; halo?: boolean; children: ReactNode
}) {
  return <text x={x} y={y} fontSize={size} textAnchor={anchor} fontWeight={weight} fill={fill} {...(halo && HALO)}>{children}</text>
}

const Dashed = ({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) =>
  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={SOFT} strokeWidth={1.5} strokeDasharray="6 4" />

/** A dot in the colour of someone with their name, for each of them. */
function legend(names: string[], width: number): { height: number; body: ReactNode } {
  let x = 0, y = 0
  const places = names.map((name) => {
    const w = 18 + textWidth(name, 13.5)
    if (x > 0 && x + w > width) { x = 0; y += 22 }
    const place = { x, y }
    x += w + 18
    return place
  })
  return { height: y + 30, body: names.map((name, i) => (
    <g key={name}>
      <circle cx={places[i].x + 6} cy={places[i].y + 11} r={5.5} fill={SERIES[i]} />
      <Text x={places[i].x + 18} y={places[i].y + 15.5} size={13.5} weight={700} fill={INK}>{name}</Text>
    </g>
  )) }
}

/** The name of an axis, or the short one when there is no room. An axis that is turned around says that low is good. */
function axisName(c: Column, mode: Mode, room: number, size: number): string {
  const low = c.low ? " (low is good)" : ""
  return [nameOf(c, mode) + low, c.label + low]
    .find((name) => textWidth(name, size) <= room) ?? c.label
}

export type Point = { id: number; name: string; short: string; team: string; x: number; y: number }
/** Two stats against each other for the whole league. The good end is up and to the right, also when a low number is good.
 *  `marked` have their names, in teams as well as in players. Teams are shown by their logos. */
export function scatter({ points, marked, x, y, mode, teams }: { points: Point[]; marked: number[]; x: Column; y: Column; mode: Mode; teams: boolean }): Draw {
  return (width) => {
    const tight = small(width), height = Math.round(tight ? width * 1.12 : width * 0.62)
    const domains = { x: around(points.map((p) => p.x)), y: around(points.map((p) => p.y)) }
    const marks = { x: ticks(...domains.x, tight ? 4 : 8), y: ticks(...domains.y, 6) }
    const texts = { x: tickTexts(marks.x, formatOf(x, mode)), y: tickTexts(marks.y, formatOf(y, mode)) }
    const left = 28 + Math.max(...texts.y.map((t) => textWidth(t, 12))), top = 22, right = width - 10, bottom = height - 44
    const scale = ([low, high]: [number, number], from: number, to: number, turned?: boolean) => (v: number) =>
      turned ? to + ((v - low) / (high - low)) * (from - to) : from + ((v - low) / (high - low)) * (to - from)
    const sx = scale(domains.x, left, right, x.low), sy = scale(domains.y, bottom, top, y.low)
    const chosen = new Set(marked), size = teams ? (tight ? 19 : 28) : 0, r = teams ? size / 2 : tight ? 5 : 6.5, plain = tight ? 3 : 4
    // Those with a name come last, on top of the others.
    const all = [...points.filter((p) => !chosen.has(p.id)), ...points.filter((p) => chosen.has(p.id))].map((p) => ({ ...p, px: sx(p.x), py: sy(p.y) }))
    const average = { x: mean(points.map((p) => p.x)), y: mean(points.map((p) => p.y)) }, ax = sx(average.x), ay = sy(average.y)
    const averages = { x: `Average ${show(average.x, x, mode)}`, y: `Average ${show(average.y, y, mode)}` }, avg = tight ? 11 : 12
    const wide = { x: textWidth(averages.x, avg), y: textWidth(averages.y, avg) }
    const over = ax + 6 + wide.x > right // the name of the line is on its other side when there is no room
    const taken: Box[] = [{ x: over ? ax - 6 - wide.x : ax + 5, y: top, w: wide.x, h: 16 }, { x: right - wide.y, y: ay - 18, w: wide.y, h: 16 }]
    const named = teams && !marked.length ? all : all.filter((p) => chosen.has(p.id))
    const called = (p: Point) => (teams && named.length > MANY ? p.team : tight ? p.short : p.name)
    const font = named.length > MANY ? (tight ? 9.5 : 11.5) : tight ? 12 : 13.5
    const boxes = placeLabels(named.map((p) => ({ x: p.px, y: p.py, r: teams ? r * 0.9 : r, size: font, text: called(p) })),
      { x: left + 2, y: top, w: right - left - 2, h: bottom - top - 2 }, taken,
      all.map((p) => { const half = teams ? r * 0.8 : chosen.has(p.id) ? r + 2 : plain; return { x: p.px - half, y: p.py - half, w: 2 * half, h: 2 * half } }),
      named.length > MANY ? [2] : [4, 12, 22, 34, 48, 64])
    const xName = axisName(x, mode, right - left, 13), yName = axisName(y, mode, bottom - top, 13)
    return {
      height,
      spots: [...all].sort((a, b) => a.px - b.px).map((p) => ({ id: p.id, x: p.px, y: p.py, name: p.name, text: [`${show(p.x, x, mode)} ${inside(nameOf(x, mode))}`, `${show(p.y, y, mode)} ${inside(nameOf(y, mode))}`] })),
      body: <>
        {marks.x.map((v, i) => <g key={v}><line x1={sx(v)} x2={sx(v)} y1={top} y2={bottom} stroke={LINE} /><Text x={sx(v)} y={bottom + 17} anchor="middle">{texts.x[i]}</Text></g>)}
        {marks.y.map((v, i) => <g key={v}><line x1={left} x2={right} y1={sy(v)} y2={sy(v)} stroke={LINE} /><Text x={left - 7} y={sy(v) + 4} anchor="end">{texts.y[i]}</Text></g>)}
        <Dashed x1={ax} x2={ax} y1={top} y2={bottom} /><Dashed x1={left} x2={right} y1={ay} y2={ay} />
        <Text x={(left + right) / 2} y={height - 7} size={13} anchor="middle" weight={650} fill={INK}>{xName}</Text>
        <g transform={`translate(12 ${(top + bottom) / 2}) rotate(-90)`}><Text x={0} y={0} size={13} anchor="middle" weight={650} fill={INK}>{yName}</Text></g>
        {all.map((p) => teams && hasLogo(p.team)
          ? <image key={p.id} href={`/logos/${p.team}.svg`} x={p.px - size / 2} y={p.py - size / 2} width={size} height={size} opacity={marked.length && !chosen.has(p.id) ? 0.28 : 1} />
          : <circle key={p.id} cx={p.px} cy={p.py} r={teams ? r * 0.6 : chosen.has(p.id) ? r : plain} fill={chosen.has(p.id) ? ACCENT : "var(--bar)"} fillOpacity={chosen.has(p.id) ? 1 : 0.55}
            {...(chosen.has(p.id) && { stroke: SURFACE, strokeWidth: 2 })} />)}
        <Text x={over ? ax - 6 : ax + 6} y={top + 12} size={avg} anchor={over ? "end" : "start"} weight={550} halo>{averages.x}</Text>
        <Text x={right - 2} y={ay - 6} size={avg} anchor="end" weight={550} halo>{averages.y}</Text>
        {named.map((p, i) => {
          const box = boxes[i]
          if (!box) return null
          // A line from the point to a name that is not right beside it.
          const nearX = Math.min(Math.max(p.px, box.x), box.x + box.w), nearY = Math.min(Math.max(p.py, box.y), box.y + box.h), far = Math.hypot(nearX - p.px, nearY - p.py)
          return (
            <g key={p.id}>
              {far > r + 14 && <line x1={p.px + ((nearX - p.px) * (r + 1)) / far} y1={p.py + ((nearY - p.py) * (r + 1)) / far} x2={nearX} y2={nearY} stroke={SOFT} />}
              <Text x={box.x + box.w / 2} y={box.y + box.h * 0.79} size={font} anchor="middle" weight={named.length > MANY ? 600 : 700} fill={INK} halo>{called(p)}</Text>
            </g>
          )
        })}
      </>,
    }
  }
}
const MANY = 10 // more names than this are small, and teams have their letters

export type BarRow = { id: number; name: string; short: string; team: string; value: number; rank?: number }
/** One bar from zero for each player or team. Those in `marked` have the colour when others are there too. The last
 *  `extra` rows are not among the best, and come after a line. */
export function bars({ rows, column, mode, average, averageName, teams, marked = [], extra = 0 }: {
  rows: BarRow[]; column: Column; mode: Mode; average: number | null; averageName: string; teams: boolean; marked?: number[]; extra?: number
}): Draw {
  return (width) => {
    const tight = small(width), size = tight ? 13 : 14, step = 30, thick = 18, top = 4, split = extra ? rows.length - extra : rows.length, gap = extra ? 14 : 0
    const bottom = top + rows.length * step + gap, center = (i: number) => top + (i + 0.5) * step + (i >= split ? gap : 0)
    const logo = teams ? 26 : 0, letters = !teams && !tight ? 38 : 0
    const names = rows.map((r) => (r.rank ? `${r.rank}. ` : "") + (tight ? r.short : r.name)), left = logo + letters + Math.max(...names.map((n) => textWidth(n, size))) + 10
    const texts = rows.map((r) => show(r.value, column, mode)), room = Math.max(...texts.map((t) => textWidth(t, size))) + 10
    const values = [0, ...rows.map((r) => r.value), ...(average === null ? [] : [average])], low = Math.min(...values), high = Math.max(...values, low + 1e-9)
    const from = left + (low < 0 ? room : 0), to = width - room, at = (v: number) => from + ((v - low) / (high - low)) * (to - from), zero = at(0)
    const label = average === null ? "" : `${averageName} ${show(average, column, mode)}`, half = textWidth(label, 12) / 2
    return {
      height: bottom + (average === null ? 6 : 26),
      spots: rows.map((r, i) => ({ id: r.id, x: at(r.value), y: center(i), area: { x: 0, y: center(i) - step / 2, w: width, h: step }, name: r.name, text: [`${texts[i]} ${inside(nameOf(column, mode))}`] })),
      body: <>
        {rows.map((r, i) => {
          const middle = center(i), end = at(r.value), long = Math.abs(end - zero), round = Math.min(4, long), way = r.value < 0 ? -1 : 1
          return (
            <g key={r.id}>
              {teams && hasLogo(r.team) && <image href={`/logos/${r.team}.svg`} x={0} y={middle - 10} width={20} height={20} />}
              <Text x={logo} y={middle + 5} size={size} weight={teams ? 600 : 700} fill={INK}>{names[i]}</Text>
              {letters > 0 && <Text x={left - 10} y={middle + 4.5} size={12} anchor="end" weight={600}>{r.team}</Text>}
              <path fill={!marked.length || marked.includes(r.id) ? ACCENT : "var(--bar)"} d={`M${zero} ${middle - thick / 2}H${end - way * round}Q${end} ${middle - thick / 2} ${end} ${middle - thick / 2 + round}V${middle + thick / 2 - round}Q${end} ${middle + thick / 2} ${end - way * round} ${middle + thick / 2}H${zero}Z`} />
            </g>
          )
        })}
        {extra > 0 && <line x1={0} x2={width} y1={top + split * step + gap / 2} y2={top + split * step + gap / 2} stroke={LINE} />}
        <line x1={zero} x2={zero} y1={top} y2={bottom} stroke="var(--bar)" />
        {average !== null && <>
          <line x1={at(average)} x2={at(average)} y1={top} y2={bottom + 6} stroke={SURFACE} strokeWidth={4} />
          <Dashed x1={at(average)} x2={at(average)} y1={top} y2={bottom + 6} />
          <Text x={Math.min(Math.max(at(average), half), width - half)} y={bottom + 20} anchor="middle" weight={550}>{label}</Text>
        </>}
        {rows.map((r, i) => <Text key={r.id} x={at(r.value) + (r.value < 0 ? -7 : 7)} y={center(i) + 5} size={size} weight={700} fill={INK} anchor={r.value < 0 ? "end" : "start"} halo>{texts[i]}</Text>)}
      </>,
    }
  }
}

export type Shape = { name: string; percentiles: (number | null)[]; values: (number | null)[] }
/** Percentiles of a few stats around a middle, so further out is always better. */
export function radar({ shapes, columns, mode }: { shapes: Shape[]; columns: Column[]; mode: Mode }): Draw {
  return (width) => {
    const tight = small(width), head = shapes.length > 1 ? legend(shapes.map((s) => s.name), width) : { height: 0, body: null }
    const size = tight ? 12 : 14, line = 17, lines = tight ? Math.max(...columns.map((c) => c.label.split(" ").length)) : 1 + shapes.length
    const texts = columns.map((c) => c.label + (c.low ? "*" : "")), parts = texts.map((t) => (tight ? t.split(" ") : [t])) // two short lines leave more room for the shape on a phone
    const side = Math.max(...columns.flatMap((c, i) => [...parts[i].map((t) => textWidth(t, size)), ...(tight ? [] : shapes.map((s) => 14 + textWidth(show(s.values[i], c, mode), 13)))])) + 12
    const R = Math.min(width / 2 - side, 190), cx = width / 2, edge = lines * line + 14, cy = head.height + edge + R
    const turn = (i: number) => (2 * Math.PI * i) / columns.length - Math.PI / 2
    const at = (i: number, part: number): [number, number] => [cx + Math.cos(turn(i)) * R * part, cy + Math.sin(turn(i)) * R * part]
    const ring = (part: number) => columns.map((_, i) => at(i, part).map((n) => n.toFixed(1)).join(",")).join(" ")
    return {
      height: Math.round(cy + R + edge),
      spots: columns.map((c, i) => { const [x, y] = at(i, 1); return { x, y, name: nameOf(c, mode),
        text: shapes.map((s) => `${shapes.length > 1 ? `${s.name}: ` : ""}${show(s.values[i], c, mode)}${s.percentiles[i] === null ? "" : `, better than ${Math.floor(s.percentiles[i]!)}%`}`) } }),
      body: <>
        {head.body}
        {[0.25, 0.5, 0.75, 1].map((part) => <polygon key={part} points={ring(part)} fill="none" stroke={part === 0.5 ? "var(--bar)" : LINE} />)}
        {columns.map((c, i) => { const [x, y] = at(i, 1); return <line key={c.stat} x1={cx} y1={cy} x2={x} y2={y} stroke={LINE} /> })}
        {shapes.map((s, n) => (
          <polygon key={s.name} points={s.percentiles.map((p, i) => at(i, (p ?? 0) / 100).map((v) => v.toFixed(1)).join(",")).join(" ")}
            fill={SERIES[n]} fillOpacity={shapes.length > 1 ? 0.1 : 0.18} stroke={SERIES[n]} strokeWidth={2.5} strokeLinejoin="round" />
        ))}
        {shapes.map((s, n) => s.percentiles.map((p, i) => { if (p === null) return null; const [x, y] = at(i, p / 100); return <circle key={`${n} ${i}`} cx={x} cy={y} r={tight ? 4 : 5} fill={SERIES[n]} stroke={SURFACE} strokeWidth={2} /> }))}
        <Text x={cx + 5} y={cy - R / 2 - 4} size={11} weight={600} halo>50</Text>
        {columns.map((c, i) => {
          const [x, y] = at(i, 1), cos = Math.cos(turn(i)), sin = Math.sin(turn(i)), anchor = cos > 0.1 ? "start" : cos < -0.1 ? "end" : "middle"
          const tx = x + (anchor === "middle" ? 0 : cos > 0 ? 10 : -10), tall = (tight ? parts[i].length : lines) * line
          const first = (anchor === "middle" ? (sin < 0 ? y - 10 - tall : y + 10) : y - tall / 2 + (sin * tall) / 4) + 13
          return (
            <g key={c.stat}>
              {parts[i].map((t, n) => <Text key={t} x={tx} y={first + n * 15} size={size} weight={700} fill={INK} anchor={anchor}>{t}</Text>)}
              {!tight && shapes.map((s, n) => {
                const text = show(s.values[i], c, mode), w = Math.max(...shapes.map((o) => textWidth(show(o.values[i], c, mode), 13))), dot = shapes.length > 1 ? 13 : 0
                const start = anchor === "start" ? tx : anchor === "end" ? tx - w - dot : tx - (w + dot) / 2
                return <g key={s.name}>
                  {dot > 0 && <circle cx={start + 4} cy={first + line * (n + 1) - 4.5} r={4} fill={SERIES[n]} />}
                  <Text x={anchor === "end" ? tx : start + dot} y={first + line * (n + 1)} size={13} anchor={anchor === "end" ? "end" : "start"} weight={550}>{text}</Text>
                </g>
              })}
            </g>
          )
        })}
      </>,
    }
  }
}

export type Course = { id: number; name: string; points: LogPoint[] }
const day = (p: LogPoint) => localDay(p.game.START_UTC, p.game.GAME_DATE)
const value = (v: number | null, as: Format) => format(v, as) + (v === null ? "" : unit(as))
/** One stat through the season: a line with the average of the last `size` games, and a faint dot for every game. */
export function course({ courses, stat, size }: { courses: Course[]; stat: LogStat; size: number }): Draw {
  return (width) => {
    const tight = small(width), head = courses.length > 1 ? legend(courses.map((c) => c.name), width) : { height: 0, body: null }
    const known = courses.flatMap((c) => c.points), numbers = known.flatMap((p) => [p.value, p.average]).filter((v) => v !== null)
    const top = head.height + 26, height = head.height + Math.round(tight ? width * 0.8 : width * 0.48), bottom = height - 26
    const [low, high] = around(numbers, 0.05), floor = Math.min(...numbers) >= 0 ? Math.max(0, low) : low
    const marks = ticks(floor, high, 5), texts = tickTexts(marks, stat.format)
    const left = 10 + Math.max(...texts.map((t) => textWidth(t, 12))), right = width - 10
    const first = Math.min(...known.map((p) => p.at)), last = Math.max(...known.map((p) => p.at))
    const sx = (t: number) => (last === first ? (left + right) / 2 : left + 8 + ((t - first) / (last - first)) * (right - left - 16))
    const sy = (v: number) => bottom - ((v - floor) / (high - floor)) * (bottom - top)
    /** A new line begins after games without a number, such as threes when none were tried. */
    const path = (points: LogPoint[]) => points.map((p, i) => (p.average === null ? "" : `${i && points[i - 1].average !== null ? "L" : "M"}${sx(p.at).toFixed(1)} ${sy(p.average).toFixed(1)}`)).join("")
    return {
      height,
      spots: courses.flatMap((c) => c.points.filter((p) => p.value !== null || p.average !== null).map((p) => ({
        id: c.id, game: p.game.GAME_ID, x: sx(p.at), y: sy((p.value ?? p.average)!), name: c.name,
        ...(p.value !== null && p.average !== null && { also: { x: sx(p.at), y: sy(p.average) } }),
        text: [`${single(p.value, stat.format)} ${stat.label}, ${p.game.MATCHUP}, ${showDay(day(p), { month: "short", day: "numeric" })}`, ...(size > 1 && p.average !== null ? [`${value(p.average, stat.format)} in the last ${size} games`] : [])],
      }))).sort((a, b) => a.x - b.x),
      body: <>
        {head.body}
        <Text x={0} y={head.height + 12} size={13} weight={650} fill={INK}>{stat.name}{size > 1 ? `, ${size}-game average` : ""}{stat.low ? " (low is good)" : ""}</Text>
        {marks.map((v, i) => <g key={v}><line x1={left} x2={right} y1={sy(v)} y2={sy(v)} stroke={v === 0 ? "var(--bar)" : LINE} /><Text x={left - 7} y={sy(v) + 4} anchor="end">{texts[i]}</Text></g>)}
        {dayTicks(first, last, tight ? 4 : 8).map(({ at, month }) => (
          <Text key={at} x={sx(at)} y={height - 8} anchor="middle">{showDay(visitorDay(new Date(at)), month ? { month: "short" } : { month: "short", day: "numeric" })}</Text>
        ))}
        {size > 1 && courses.map((c, n) => c.points.map((p) => p.value !== null && <circle key={`${n} ${p.game.GAME_ID}`} cx={sx(p.at)} cy={sy(p.value)} r={tight ? 2.5 : 3.5} fill={SERIES[n]} fillOpacity={0.32} />))}
        {courses.map((c, n) => <path key={c.name} d={path(c.points)} fill="none" stroke={SERIES[n]} strokeWidth={tight ? 2.5 : 3} strokeLinejoin="round" strokeLinecap="round" />)}
        {courses.map((c, n) => { const end = c.points.findLast((p) => p.average !== null); return end && <circle key={c.name} cx={sx(end.at)} cy={sy(end.average!)} r={5} fill={SERIES[n]} stroke={SURFACE} strokeWidth={2} /> })}
      </>,
    }
  }
}

export type CareerLine = { id: number; name: string; points: CareerPoint[] }
/** One stat through careers, by the number of the season. The part to a season that is not over is dashed, and its dot is open. */
export function careers({ lines, column, mode, title, unfinished }: { lines: CareerLine[]; column: Column; mode: Mode; title: string; unfinished: string | null }): Draw {
  return (width) => {
    const tight = small(width), head = legend(lines.map((l) => l.name), width), all = lines.flatMap((l) => l.points), as = formatOf(column, mode)
    const numbers = all.flatMap((p) => p.value ?? []), most = Math.max(...all.map((p) => p.number))
    const top = head.height + 8, height = head.height + Math.round(tight ? width * 0.86 : width * 0.5), bottom = height - 44
    const [low, high] = around(numbers, 0.05), floor = Math.min(...numbers) >= 0 ? Math.max(0, low) : low
    const marks = ticks(floor, high, 5), texts = tickTexts(marks, as), left = 10 + Math.max(...texts.map((t) => textWidth(t, 12))), right = width - 10
    const sx = (n: number) => (most === 1 ? (left + right) / 2 : left + 10 + ((n - 1) / (most - 1)) * (right - left - 20))
    const sy = (v: number) => bottom - ((v - floor) / (high - floor)) * (bottom - top)
    const seasons = Array.from({ length: most }, (_, i) => i + 1).filter((n) => most <= (tight ? 10 : 24) || n === 1 || n % 5 === 0)
    const at = (p: CareerPoint) => `${sx(p.number).toFixed(1)} ${sy(p.value!).toFixed(1)}`
    const drawn = (points: CareerPoint[]) => points.filter((p) => p.value !== null), r = tight ? 3 : 4
    return {
      height,
      spots: lines.flatMap((l) => drawn(l.points).map((p) => ({ id: l.id, x: sx(p.number), y: sy(p.value!), name: l.name,
        text: [`${show(p.value, column, mode)} ${inside(title)}`, `Season ${p.number}: ${p.season}${p.season === unfinished ? " so far" : ""}, ${p.teams.join(" and ")}`, ...(p.games === null ? [] : [`${p.games} ${p.games === 1 ? "game" : "games"}`])],
      }))).sort((a, b) => a.x - b.x),
      body: <>
        {head.body}
        {marks.map((v, i) => <g key={v}><line x1={left} x2={right} y1={sy(v)} y2={sy(v)} stroke={v === 0 ? "var(--bar)" : LINE} /><Text x={left - 7} y={sy(v) + 4} anchor="end">{texts[i]}</Text></g>)}
        {seasons.map((n) => <Text key={n} x={sx(n)} y={bottom + 18} anchor="middle">{n}</Text>)}
        <Text x={(left + right) / 2} y={height - 7} size={13} anchor="middle" weight={650} fill={INK}>Season of the career</Text>
        {lines.map((l, n) => {
          const over = l.points.filter((p) => p.season !== unfinished), last = l.points.findIndex((p) => p.season === unfinished && p.joined)
          const line = { fill: "none", stroke: SERIES[n], strokeWidth: tight ? 2 : 2.5, strokeLinejoin: "round", strokeLinecap: "round" } as const
          return (
            <g key={l.id}>
              <path d={drawn(over).map((p) => (p.joined ? "L" : "M") + at(p)).join("")} {...line} />
              {last > 0 && <path d={`M${at(l.points[last - 1])}L${at(l.points[last])}`} {...line} strokeDasharray="2 6" />}
              {drawn(l.points).map((p) => p.season === unfinished
                ? <circle key={p.number} cx={sx(p.number)} cy={sy(p.value!)} r={r} fill={SURFACE} stroke={SERIES[n]} strokeWidth={2} />
                : <circle key={p.number} cx={sx(p.number)} cy={sy(p.value!)} r={r} fill={SERIES[n]} stroke={SURFACE} strokeWidth={1.5} />)}
            </g>
          )
        })}
      </>,
    }
  }
}

export type DuelSide = { name: string; team: string }
export type DuelRow = { column: Column; values: (number | null)[]; percentiles: (number | null)[]; ahead: 0 | 1 | null }
/** Two players facing each other, with the name of each stat between their numbers. The one who is ahead has the colour and a
 *  box around the number. The bars of a stat start at zero, and the longest is as long as there is room. Below zero there is
 *  none. On a phone they are below the numbers, where they can be longer. */
export function duel({ sides, rows, mode }: { sides: DuelSide[]; rows: DuelRow[]; mode: Mode }): Draw {
  return (width) => {
    const tight = small(width), cx = width / 2, size = tight ? 16 : 18, step = tight ? 56 : 44, thick = tight ? 10 : 18
    const head = fitNames(sides.map((s) => s.name), cx - 12, tight ? [18, 16, 15, 14] : [26, 23, 20]), line = Math.round(head.size * 1.2)
    const under = line * Math.max(...head.lines.map((l) => l.length)) + 6, judged = rows.some((r) => r.ahead !== null), top = under + (judged ? 50 : 26) + 12
    const texts = rows.map((r) => r.values.map((v) => show(v, r.column, mode))), wide = (text: string) => textWidth(text, size) + 12, room = Math.max(...texts.flat().map(wide)) + 2
    const half = tight ? cx - room : 100, from = tight ? 2 : half + room + 12, long = cx - from // of the names, and where the bars start
    return {
      height: top + rows.length * step,
      spots: rows.map((r, i) => ({ x: cx, y: top + (i + 0.5) * step, row: true, area: { x: 0, y: top + i * step, w: width, h: step }, name: nameOf(r.column, mode),
        text: sides.map((s, n) => `${s.name}: ${texts[i][n]}${r.percentiles[n] === null ? "" : `, better than ${Math.floor(r.percentiles[n])}%`}`) })),
      body: <>
        {sides.map((s, n) => {
          const edge = n ? width : 0, anchor = n ? "end" : "start", logo = hasLogo(s.team)
          return (
            <g key={n}>
              {head.lines[n].map((t, i) => <Text key={i} x={edge} y={head.size * 0.85 + i * line} size={head.size} weight={800} fill={INK} anchor={anchor}>{t}</Text>)}
              {logo && <image href={`/logos/${s.team}.svg`} x={n ? width - 22 : 0} y={under} width={22} height={22} />}
              <Text x={edge + (logo ? (n ? -28 : 28) : 0)} y={under + 16} size={14} weight={650} anchor={anchor}>{s.team}</Text>
              {judged && <Text x={edge} y={under + 42} size={14} weight={650} fill={INK} anchor={anchor}>{`Ahead in ${rows.filter((r) => r.ahead === n).length} of ${rows.length}`}</Text>}
            </g>
          )
        })}
        {rows.map((r, i) => {
          const start = top + i * step, y = start + (tight ? 22 : step / 2), bar = tight ? start + 45 : y, most = Math.max(...r.values.map((v) => v ?? 0))
          const full = nameOf(r.column, "total"), low = r.column.low ? " (low is good)" : "", place = 2 * half - 8
          const label = tight ? [[full + low, r.column.label + low].find((t) => textWidth(t, 13) <= place) ?? r.column.label] : wrap(full, 14, place)
          const first = y + 5 - (label.length - (low && !tight ? 0 : 1)) * 7.5
          return (
            <g key={r.column.stat}>
              <line x1={0} x2={width} y1={start} y2={start} stroke={LINE} />
              {label.map((t, n) => <Text key={n} x={cx} y={first + n * 15} size={tight ? 13 : 14} anchor="middle" weight={650} fill={INK}>{t}</Text>)}
              {low && !tight && <Text x={cx} y={first + label.length * 15 - 1} anchor="middle">low is good</Text>}
              {r.values.map((v, n) => {
                const way = n ? 1 : -1, ahead = r.ahead === n, w = v !== null && v > 0 ? Math.max(2, (v / most) * long) : 0, box = wide(texts[i][n])
                const outside = tight && !ahead, at = tight ? (n ? width - (ahead ? box / 2 : 0) : ahead ? box / 2 : 0) : cx + way * (half + room / 2)
                return (
                  <g key={n}>
                    {w > 0 && <rect x={cx + way * from - (n ? 0 : w)} y={bar - thick / 2} width={w} height={thick} rx={Math.min(4, w / 2)} fill={ahead ? ACCENT : "var(--bar)"} />}
                    {ahead && <rect x={at - box / 2} y={y - 14} width={box} height={28} rx={6} fill={ACCENT} />}
                    <Text x={at} y={y + size * 0.36} size={size} anchor={outside ? (n ? "end" : "start") : "middle"} weight={ahead ? 800 : 550} fill={ahead ? "var(--on-accent)" : INK}>{texts[i][n]}</Text>
                  </g>
                )
              })}
            </g>
          )
        })}
      </>,
    }
  }
}

/** With `named` the drawing has the names that the title would say, so the title is not in the image. */
export type Picture = { title: string; subtitle: string; notes: string[]; draw: Draw; named?: boolean }
export const FONT = '"Figtree Variable", system-ui, sans-serif'
/** The whole image for the download: the title, the season and what it is about, the diagram, and where it comes from. */
export function PictureSvg({ picture: { title, subtitle, notes, draw, named }, width, scale, colors }: { picture: Picture; width: number; scale: number; colors: Record<string, string> }) {
  const pad = 28, room = width - 2 * pad, titles = named ? [] : wrap(title, 24, room), under = subtitle ? wrap(subtitle, 14, room) : [], small = notes.flatMap((n) => wrap(n, 12, room))
  const top = pad + titles.length * 29 + under.length * 19 + 16, { height: tall, body } = draw(room), after = top + tall + 16
  const height = Math.round(after + small.length * 16 + 34)
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width * scale} height={height * scale} viewBox={`0 0 ${width} ${height}`} fontFamily={FONT} style={colors}>
      <rect width={width} height={height} fill={SURFACE} />
      {titles.map((t, i) => <Text key={i} x={pad} y={pad + 20 + i * 29} size={24} weight={750} fill={INK}>{t}</Text>)}
      {under.map((t, i) => <Text key={i} x={pad} y={pad + titles.length * 29 + 14 + i * 19} size={14}>{t}</Text>)}
      <g transform={`translate(${pad} ${top})`}>{body}</g>
      {small.map((t, i) => <Text key={i} x={pad} y={after + 10 + i * 16}>{t}</Text>)}
      <Text x={pad} y={height - 15} size={14} weight={800} fill={INK}>TheStatsMerchant</Text>
    </svg>
  )
}
