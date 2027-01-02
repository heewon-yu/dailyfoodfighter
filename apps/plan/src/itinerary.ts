import type { City, Place } from './data/types'
import { byKey, cityById } from './catalog'
import {
  id,
  keyFor,
  newDay,
  visitOf,
  clockLabel,
  toMinutes,
  durationText,
  timetable,
  addDays,
  parseDate,
} from './core'
import type { Day, TravelMode, Visit, Point, Edge } from './core'
import { costTable, estimate, getEdges, signature, streetMatrix, type Matrix } from './routing'

export const paceLabels = ['여유롭게', '적당히', '알차게'] as const
export type Style = 'balanced' | 'sights' | 'food' | 'shop'
export const styles: Record<Style, string> = {
  balanced: '골고루',
  sights: '관광 중심',
  food: '맛집 중심',
  shop: '쇼핑 중심',
}
export type Preferences = {
  cities: string[] // one entry for each day, in date order
  mode: TravelMode
  pace: number
  must: string[]
  hotels: Record<string, string>
  arrival: string
  leave: string
  style: Style
  startDate?: string
}
export const defaults = (city: string, n = 3): Preferences => ({
  cities: Array(n).fill(city),
  mode: 'transit',
  pace: 1,
  must: [],
  hotels: {},
  arrival: n === 1 ? '09:00' : '12:00',
  leave: n === 1 ? '20:00' : '15:00',
  style: 'balanced',
})
export function distribute(ids: string[], days: number) {
  return Array.from(
    { length: days },
    (_, i) => ids[Math.min(ids.length - 1, Math.floor((i * ids.length) / days))],
  )
}
export function suggestCities(id: string) {
  const regions = [
    ['hong-kong', 'macau'],
    ['osaka', 'kyoto', 'hiroshima', 'nagoya', 'tokyo'],
    ['da-nang', 'hoi-an'],
    ['bangkok', 'pattaya', 'chiang-mai'],
    ['krabi', 'phuket', 'koh-samui'],
    ['ho-chi-minh', 'da-lat', 'nha-trang', 'phu-quoc'],
  ]
  return regions.find((g) => g.includes(id))?.filter((k) => k !== id) || []
}
export const asQuery = (v: Visit) => v.local || v.name + ', ' + cityById[v.city]?.en
export const legMode = (mode: TravelMode, e: Edge) =>
  e.via === '도보' ? 'walking' : e.source === 'transfer' && mode === 'walking' ? 'transit' : mode
function coord(p: Point) {
  return p.lat.toFixed(5) + ',' + p.lng.toFixed(5)
}
// One table request per city. Project the result onto each day's order locally.
export async function roadFor(stops: Visit[], mode: TravelMode, signal?: AbortSignal) {
  if (mode === 'transit') return
  const map = new Map(stops.filter((v) => v.point).map((v) => [coord(v.point!), v.point!]))
  const points = Array.from(map.values())
  const raw = await streetMatrix(points, mode, signal)
  if (!raw) return
  const idx = new Map(points.map((p, i) => [coord(p), i]))
  return (visits: Visit[]): Matrix => {
    const indices = visits.map((v) => (v.point ? (idx.get(coord(v.point)) ?? -1) : -1))
    const project = (rows: Matrix['durations']) =>
      indices.map((i) => indices.map((j) => rows[i]?.[j] ?? null))
    return {
      code: 'Ok',
      distances: project(raw.distances),
      durations: project(raw.durations),
      sources: indices.map((i) => raw.sources?.[i] ?? { distance: Infinity }),
      destinations: indices.map((i) => raw.destinations?.[i] ?? { distance: Infinity }),
    }
  }
}
type Proposal = { days: Day[]; skipped: string[] }
type Road = Awaited<ReturnType<typeof roadFor>>
export async function planRoads(p: Preferences, signal: AbortSignal) {
  const roads = new Map<string, Road>()
  if (p.mode === 'transit') return roads
  for (const cid of new Set(p.cities)) {
    const city = cityById[cid]
    const hotel = p.hotels[cid]
    const stops = city.places
      .filter(
        (t) => t.category !== 'stay' || keyFor(city, t) === hotel || p.must.includes(keyFor(city, t)),
      )
      .map((t) => visitOf(city, t))
    const table = await roadFor(stops, p.mode, signal)
    if (!table || signal.aborted) break
    roads.set(cid, table)
  }
  return roads
}
type Candidate = { v: Visit; p: Place; priority: number; must: boolean }
type Choice = {
  selected: Candidate[]
  score: number
  end: number
  arrival: number
  edges: Edge[]
  wait: number
}
function priority(c: City, p: Place, style: Style) {
  const rank = c.places.filter((t) => t.category === p.category).indexOf(p)
  const emphasis =
    (style === 'sights' && (p.category === 'spot' || p.category === 'tour')) || p.category === style
  const weight = { spot: 91, tour: 75, shop: 51, food: 78, stay: 25 }[p.category]
  return weight + Math.max(0, 26 - 6 * rank) + (emphasis ? 52 : 0)
}
function anchor(key: string, which: '출발' | '복귀') {
  const hotel = byKey.get(key)
  if (!hotel || hotel.p.category !== 'stay') return
  return { ...visitOf(hotel.c, hotel.p), duration: 0, pinned: true, note: '숙소 ' + which }
}
function categoryCount(choice: Choice, cat: Place['category']) {
  return choice.selected.filter((j) => j.p.category === cat).length
}
// Conservative visit windows, local time. Special closures and public holidays are not modelled.
export const visitWindows: Record<
  string,
  { days?: number[]; from?: number; through?: number; lastStart?: number; link?: string; tip: string }
> = {
  'hong-kong/mplus': {
    days: [2, 3, 4, 5, 6, 0],
    from: 600,
    through: 1080,
    link: 'https://www.mplus.org.hk/en/plan-your-visit/',
    tip: '월요일은 보통 휴관해요. 화~일 10시 이후를 추천해요.',
  },
  'bangkok/chatuchak': {
    days: [6, 0],
    from: 540,
    through: 1080,
    link: 'https://www.chatuchakmarket.org/contact/',
    tip: '전체 상점이 열리는 토요일과 일요일 위주로 추천해요.',
  },
  'bangkok/grand-palace': {
    from: 510,
    lastStart: 930,
    through: 990,
    link: 'https://www.royalgrandpalace.th/en/visit/practical-information',
    tip: '입장권 판매는 통상 오후 3시 30분까지예요. 특별 행사도 확인하세요.',
  },
  'bangkok/mahanakhon': {
    from: 600,
    link: 'https://kingpowermahanakhon.co.th/experience/mahanakhon-skywalk',
    tip: '오전 10시 이후를 추천해요. 기상에 따라 전망대 입장이 달라질 수 있어요.',
  },
  'krabi/market': { days: [5, 6, 0], tip: '주말 저녁 중심으로 일정을 추천해요.' },
}
export function available(key: string, day?: string) {
  const days = visitWindows[key]?.days
  return !days || !day || days.includes(parseDate(day).getDay())
}
const sameTour = [
  ['hong-kong/peak', 'hong-kong/tram'],
  ['macau/heritage', 'macau/senado'],
  ['macau/night', 'macau/paris'],
  ['tokyo/asakusa-night-tour', 'tokyo/sensoji'],
  ['nagoya/park', 'nagoya/oasis'],
  ['hiroshima/island', 'hiroshima/shrine'],
  ['bangkok/river-boat', 'bangkok/wat-arun'],
]
const oneWay = ['hong-kong/starferry', 'hong-kong/ding', 'da-nang/heritage-train']
function duplicate(k: string, seen: Set<string>) {
  return sameTour.some((g) => g.includes(k) && g.some((x) => seen.has(x)))
}
function dayPlan(
  c: City,
  options: Preferences,
  day: Day,
  candidates: Candidate[],
  head: Visit | undefined,
  tail: Visit | undefined,
  otherDays: number,
  road: Road,
) {
  const base = toMinutes(day.start),
    until = toMinutes(day.until!)
  const length = until - base
  const possible = [...candidates.map((j) => j.v), ...(head ? [head] : []), ...(tail ? [tail] : [])]
  const { edges } = costTable(possible, day.mode!, road?.(possible))
  const daytime = candidates.filter((x) => x.p.period !== 'night' && x.p.minutes < 240).length
  const cap = [3, 5, 7][options.pace]
  const density = Math.max(1, Math.round(length / [185, 135, 105][options.pace]))
  const maxStops = Math.min(cap, density, Math.max(1, Math.ceil(candidates.length / (otherDays + 1))))
  const mustCount = candidates.filter((s) => s.must).length
  const required = Math.ceil(mustCount / (otherDays + 1))
  const limit = Math.min(9, Math.max(maxStops + (options.pace === 0 ? 0 : 1), required + 1))
  const first: Choice = { selected: [], score: 0, end: base, arrival: base, edges: [], wait: 0 }
  let frontier = [first],
    best = first
  // Bounded time-window search. Keep alternate orders while comparing meal times,
  // waiting time, directed transport minutes and the journey back to the hotel.
  for (let i = 0; i < limit; i++) {
    const next: Choice[] = []
    for (const part of frontier)
      for (const item of candidates) {
        const prev = part.selected.at(-1)
        if (part.selected.some((t) => t.p.id === item.p.id)) continue
        if (i >= maxStops && !item.must && part.wait < 75) continue
        const { p, must } = item
        if (
          p.category === 'food' &&
          !must &&
          (prev?.p.category === 'food' ||
            categoryCount(part, 'food') >= (options.style === 'food' ? 2 : 1))
        )
          continue
        if (
          !must &&
          p.category === 'shop' &&
          categoryCount(part, 'shop') >= (options.style === 'shop' ? 2 : 1)
        )
          continue
        if (!must && p.category === 'tour' && categoryCount(part, 'tour') > 0) continue
        if (!must && p.minutes > 240 && base > 600) continue
        if (!must && p.minutes > 240 && part.selected.length) continue
        if (!must && duplicate(item.v.key!, new Set(part.selected.map((t) => t.v.key!)))) continue
        if (
          !must &&
          p.period !== 'night' &&
          p.minutes < 240 &&
          otherDays &&
          part.selected.length &&
          daytime - part.selected.filter((x) => x.p.period !== 'night' && x.p.minutes < 240).length <=
            Math.min(daytime - 1, Math.ceil(otherDays * 1.25))
        )
          continue
        const from = prev?.v ?? head
        const leg = from ? edges([from, item.v])[0] : null
        const leave = tail ? edges([item.v, tail])[0] : null
        const arrival = part.end + (leg?.min ?? 0)
        const window = visitWindows[item.v.key!]
        let start = Math.max(
          arrival,
          window?.from || 0,
          p.period === 'night' ? 1050 : p.category === 'shop' ? 600 : 0,
        )
        let adj = 0
        if (p.category === 'food') {
          start = Math.max(start, 675)
          if (start > 880 && start < 1035 && p.period !== 'day') start = 1035
          if ((start >= 675 && start <= 840) || (start >= 1035 && start <= 1200)) adj += 30
          else adj -= 45
        }
        if (
          (window?.through && start + p.minutes > window.through) ||
          (window?.lastStart && start > window.lastStart)
        )
          continue
        if (p.period === 'day' && start >= 1050) continue
        if (p.period === 'day' && start + p.minutes > 1140) continue
        if (p.minutes >= 240 && start > 660 && !must) continue
        if (p.period === 'night' && !part.selected.some((x) => x.p.period === 'night')) adj += 90
        if (prev?.p.area === p.area) adj += 13
        if (start >= 1050 && p.category === 'food' && p.period !== 'day') adj += 24
        if (p.tags.includes('야경') && start >= 1000) adj += 20
        const wait = start - arrival,
          end = start + item.v.duration
        if (end + (leave?.min || 0) > until) continue
        if (wait > (p.period === 'night' ? 105 : 90) && part.selected.length && !must) continue
        if (leg && leg.min > 120 && !must && leg.source !== 'transfer') continue
        if (p.category === 'spot' && !categoryCount(part, 'spot')) adj += 35
        if (p.category === 'tour' && p.minutes >= 210) adj += Math.min(260, p.minutes * 0.63)
        if (must) adj += 2000
        const travel =
          (leg?.min ?? 0) + (leave?.min ?? 0) - (prev && tail ? edges([prev.v, tail])[0].min : 0)
        const crossingHarbour =
          leg &&
          c.id === 'hong-kong' &&
          from?.point &&
          item.v.point &&
          from.point.lat < 22.292 !== item.v.point.lat < 22.292 &&
          item.v.point.lng > 114.1 &&
          from.point.lng > 114.1
        const gap = prev ? wait : Math.min(wait, 240)
        const penalty =
          travel * 1.55 + gap * 0.55 + Math.max(0, gap - 45) * 0.6 + (crossingHarbour ? 48 : 0)
        const score = part.score + item.priority + adj - penalty
        const chosen = {
          ...item,
          v: {
            ...item.v,
            earliest: start > arrival || p.period === 'night' ? clockLabel(start) : undefined,
          },
        }
        const choice = {
          selected: [...part.selected, chosen],
          score,
          end,
          arrival: start,
          edges: leg ? [...part.edges, leg] : part.edges,
          wait: part.wait + wait,
        }
        next.push(choice)
        if (!best.selected.length || choice.score > best.score) best = choice
      }
    frontier = next.sort((a, b) => b.score - a.score).slice(0, 40)
    if (!frontier.length) break
  }
  const stops = best.selected.map((s) => s.v)
  const visits = [...(head ? [head] : []), ...stops, ...(tail && stops.length ? [tail] : [])]
  const firstStart = !head && stops[0]?.earliest ? stops[0].earliest : day.start
  const result: Day = {
    ...day,
    start: firstStart,
    visits,
    route: { signature: signature(visits, options.mode), checked: Date.now(), edges: edges(visits) },
  }
  if (!stops.length) {
    result.note = [result.note, '자유 일정 · 근처에서 쉬거나 원하는 장소를 추가해 보세요.']
      .filter(Boolean)
      .join(' ')
    if (head && head.city === c.id) {
      result.visits = []
      result.route = undefined
    }
  }
  return result
}
export function buildPlan(o: Preferences, roads = new Map<string, Road>()): Proposal {
  const days: Day[] = [],
    used = new Set<string>()
  const must = new Set(o.must)
  const n = o.cities.length
  for (let i = 0; i < n; i++) {
    const cid = o.cities[i],
      c = cityById[cid]
    const first = i === 0,
      last = i === n - 1
    const crossing = !first && o.cities[i - 1] !== cid
    const stay = o.hotels[cid]
    const open = first ? o.arrival : '09:00',
      until = last ? o.leave : '21:00'
    const day: Day = { ...newDay(), city: cid, mode: o.mode, start: open, until }
    let head = anchor(stay, '출발')
    const tail = anchor(stay, '복귀')
    if (stay) used.add(stay)
    if (crossing) {
      const prev = cityById[o.cities[i - 1]]
      const origin =
        anchor(o.hotels[prev.id], '출발') ?? days[i - 1].visits.at(-1) ?? visitOf(prev, prev.places[0])
      const edge = estimate(origin, head ?? visitOf(c, c.places[0]), o.mode)
      day.note =
        prev.name +
        ' → ' +
        c.name +
        ' 이동에 약 ' +
        durationText(edge.min) +
        '을 비워 뒀어요. ' +
        edge.via +
        ' · 실제 출발 시간을 확인하세요.'
      day.start = clockLabel(Math.min(1439, toMinutes(open) + edge.min))
    }
    const remaining = o.cities.slice(i + 1).filter((s) => s === cid).length
    const choices = c.places
      .filter((p) => {
        const k = keyFor(c, p)
        return (
          available(k, o.startDate ? addDays(o.startDate, i) : undefined) &&
          !used.has(k) &&
          (must.has(k) ||
            (p.category !== 'stay' && !oneWay.includes(k) && !duplicate(k, used) && !duplicate(k, must)))
        )
      })
      .map((p) => ({
        v: visitOf(c, p),
        p,
        priority: priority(c, p, o.style),
        must: must.has(keyFor(c, p)),
      }))
    const result = dayPlan(c, o, day, choices, head, tail, remaining, roads.get(cid))
    for (const place of result.visits) if (place.key) used.add(place.key)
    days.push(result)
  }
  return { days, skipped: o.must.filter((k) => !used.has(k)) }
}
export function scheduleText(name: string, start: string, days: Day[]) {
  return [
    name + ' · ' + start,
    ...days.map((d, i) => {
      const times = timetable(d, getEdges(d))
      return [
        '\n' + (i + 1) + '일차 ' + (cityById[d.city || '']?.name || ''),
        ...d.visits.map(
          (v, j) => clockLabel(times[j].start) + ' ' + v.name + (v.note ? ' · ' + v.note : ''),
        ),
        d.note,
      ]
        .filter(Boolean)
        .join('\n')
    }),
  ].join('\n')
}
