import type { Day, Edge, PlanRoute, Point, TravelMode, Visit, Cost } from './core.ts'
import { distance, optimize, timetable, toMinutes } from './core.ts'
export const modes: Record<TravelMode, string> = {
  transit: '대중교통',
  walking: '도보',
  driving: '택시·차량',
}
export function signature(stops: Visit[], mode: TravelMode) {
  return JSON.stringify([mode, ...stops.map((t) => [t.id, t.point?.lat, t.point?.lng, t.legMinutes])])
}
type Station = [name: string, lat: number, lng: number]
type Line = [label: string, ...stations: Station[]]
// A small, deliberately partial network. It estimates between listed interchanges,
// never represents itself as a timetable. Individual legs open Google Maps Transit.
const lines: Record<string, Line[]> = {
  'hong-kong': [
    [
      'MTR 췬완선',
      ['센트럴', 22.282, 114.158],
      ['애드미럴티', 22.279, 114.165],
      ['침사추이', 22.297, 114.172],
      ['조던', 22.305, 114.172],
      ['야우마테이', 22.313, 114.17],
      ['몽콕', 22.319, 114.169],
      ['프린스에드워드', 22.325, 114.168],
      ['라이킹', 22.348, 114.126],
    ],
    [
      'MTR 아일랜드선',
      ['사이잉푼', 22.286, 114.142],
      ['셩완', 22.286, 114.151],
      ['센트럴', 22.282, 114.158],
      ['애드미럴티', 22.279, 114.165],
      ['완차이', 22.2775, 114.173],
      ['코즈웨이베이', 22.28, 114.185],
    ],
    [
      'MTR 퉁청선',
      ['홍콩역', 22.285, 114.158],
      ['구룡', 22.305, 114.161],
      ['라이킹', 22.348, 114.126],
      ['퉁청', 22.29, 113.941],
    ],
    [
      'MTR 쿤통선',
      ['몽콕', 22.319, 114.169],
      ['프린스에드워드', 22.325, 114.168],
      ['웡타이신', 22.342, 114.193],
      ['다이아몬드힐', 22.34, 114.201],
    ],
    ['스타페리', ['센트럴 선착장', 22.287, 114.16], ['침사추이 선착장', 22.294, 114.169]],
    ['피크 트램', ['가든 로드', 22.278, 114.159], ['피크', 22.271, 114.15]],
  ],
  macau: [
    [
      '마카오 경전철',
      ['바라', 22.183, 113.531],
      ['자키클럽', 22.156, 113.543],
      ['파이콕', 22.154, 113.552],
      ['코타이 웨스트', 22.146, 113.554],
      ['로터스', 22.14, 113.557],
      ['이스트 아시안 게임즈', 22.14, 113.568],
      ['코타이 이스트', 22.148, 113.57],
      ['공항', 22.155, 113.573],
      ['타이파 페리', 22.162, 113.577],
    ],
  ],
  tokyo: [
    [
      '긴자선',
      ['시부야', 35.659, 139.702],
      ['오모테산도', 35.665, 139.712],
      ['신바시', 35.666, 139.758],
      ['긴자', 35.672, 139.765],
      ['우에노', 35.712, 139.777],
      ['아사쿠사', 35.711, 139.798],
    ],
    [
      'JR 야마노테선',
      ['신주쿠', 35.69, 139.7],
      ['하라주쿠', 35.67, 139.702],
      ['시부야', 35.659, 139.702],
      ['시나가와', 35.628, 139.739],
      ['다마치', 35.645, 139.747],
      ['하마마쓰초', 35.655, 139.757],
      ['신바시', 35.666, 139.758],
      ['도쿄', 35.681, 139.767],
      ['우에노', 35.712, 139.777],
    ],
    [
      '도에이 아사쿠사선',
      ['다이몬', 35.656, 139.755],
      ['신바시', 35.666, 139.758],
      ['히가시긴자', 35.669, 139.767],
      ['아사쿠사', 35.711, 139.798],
      ['오시아게', 35.71, 139.813],
    ],
  ],
  osaka: [
    [
      '미도스지선',
      ['우메다', 34.702, 135.498],
      ['혼마치', 34.682, 135.499],
      ['신사이바시', 34.675, 135.501],
      ['난바', 34.667, 135.5],
      ['도부쓰엔마에', 34.649, 135.504],
      ['덴노지', 34.647, 135.514],
    ],
    [
      '주오선',
      ['오사카코', 34.653, 135.434],
      ['혼마치', 34.682, 135.499],
      ['다니마치욘초메', 34.682, 135.517],
      ['모리노미야', 34.681, 135.534],
    ],
  ],
  kyoto: [
    [
      '게이한 본선',
      ['후시미이나리', 34.969, 135.77],
      ['도후쿠지', 34.981, 135.77],
      ['시치조', 34.989, 135.768],
      ['기요미즈고조', 34.996, 135.768],
      ['기온시조', 35.004, 135.772],
      ['산조', 35.009, 135.773],
    ],
    ['JR 나라선', ['교토', 34.985, 135.758], ['도후쿠지', 34.981, 135.77], ['이나리', 34.967, 135.77]],
  ],
  fukuoka: [
    [
      '공항선',
      ['니시진', 33.584, 130.36],
      ['오호리코엔', 33.59, 130.379],
      ['아카사카', 33.59, 130.392],
      ['덴진', 33.591, 130.398],
      ['나카스카와바타', 33.594, 130.407],
      ['기온', 33.594, 130.415],
      ['하카타', 33.59, 130.42],
    ],
  ],
  sapporo: [
    [
      '난보쿠선',
      ['삿포로', 43.066, 141.35],
      ['오도리', 43.061, 141.354],
      ['스스키노', 43.056, 141.353],
      ['나카지마코엔', 43.048, 141.355],
    ],
  ],
  naha: [
    [
      '유이레일',
      ['아사히바시', 26.213, 127.674],
      ['겐초마에', 26.215, 127.679],
      ['미에바시', 26.22, 127.684],
      ['마키시', 26.217, 127.693],
      ['오모로마치', 26.223, 127.698],
      ['슈리', 26.219, 127.725],
    ],
  ],
  nagoya: [
    [
      '메이조선',
      ['나고야조', 35.181, 136.907],
      ['히사야오도리', 35.174, 136.908],
      ['사카에', 35.17, 136.909],
      ['야바초', 35.164, 136.909],
      ['가미마에즈', 35.157, 136.907],
      ['가나야마', 35.143, 136.901],
      ['아쓰타진구니시', 35.127, 136.905],
    ],
    [
      '히가시야마선',
      ['나고야', 35.171, 136.882],
      ['후시미', 35.169, 136.898],
      ['사카에', 35.17, 136.909],
    ],
  ],
  hiroshima: [
    [
      '히로덴 2호선',
      ['히로시마역', 34.398, 132.475],
      ['핫초보리', 34.394, 132.463],
      ['겐바쿠돔마에', 34.396, 132.454],
      ['히로덴 미야지마구치', 34.311, 132.304],
    ],
    ['미야지마 페리', ['미야지마구치항', 34.311, 132.304], ['미야지마항', 34.302, 132.323]],
  ],
  bangkok: [
    [
      'MRT 블루라인',
      ['사남차이', 13.744, 100.494],
      ['삼욧', 13.747, 100.502],
      ['왓망콘', 13.743, 100.51],
      ['후알람퐁', 13.738, 100.517],
      ['실롬', 13.729, 100.536],
      ['수쿰윗', 13.738, 100.562],
    ],
    [
      'BTS 실롬선',
      ['시암', 13.746, 100.535],
      ['살라댕', 13.729, 100.535],
      ['총논시', 13.724, 100.529],
      ['사판탁신', 13.719, 100.514],
    ],
    [
      'BTS 수쿰윗선',
      ['모칫', 13.803, 100.554],
      ['시암', 13.746, 100.535],
      ['칫롬', 13.744, 100.544],
      ['아속', 13.737, 100.561],
      ['프롬퐁', 13.731, 100.57],
    ],
    ['왓아룬 페리', ['타띠안 선착장', 13.746, 100.491], ['왓아룬 선착장', 13.744, 100.489]],
  ],
  'ho-chi-minh': [
    [
      '메트로 1호선',
      ['벤탄', 10.771, 106.697],
      ['오페라하우스', 10.776, 106.703],
      ['바선', 10.781, 106.708],
      ['반타인', 10.798, 106.714],
    ],
  ],
}
const stationPoint = (s: Station) => ({ lat: s[1], lng: s[2] })
type Node = { name: string; point: Point; line: string }
type Path = { time: number; via: string[] }
const networks = new Map<string, { nodes: Node[]; paths: Path[][] }>()
// Floyd-Warshall on compact guide corridors. Walking transfers carry a time cost.
function network(city: string) {
  let graph = networks.get(city)
  if (graph) return graph
  const nodes: Node[] = (lines[city] || []).flatMap(([line, ...stops]) =>
    stops.map((s) => ({ line, name: s[0], point: stationPoint(s) })),
  )
  const paths = nodes.map((s, i) =>
    nodes.map<Path>((t, j) => {
      const km = distance(s.point, t.point)
      if (i === j) return { time: 0, via: [] }
      if (s.line !== t.line && km < 0.45)
        return { time: Math.ceil(5 + km * 17), via: [s.name + ' 환승'] }
      if (s.line !== t.line || Math.abs(i - j) !== 1) return { time: Infinity, via: [] }
      const time = s.line.includes('페리')
        ? Math.ceil(5 + km * 3)
        : s.line === '피크 트램'
          ? 10
          : Math.max(2, Math.ceil(0.5 + km * (s.line.includes('히로덴') ? 3.7 : 2.15)))
      return { time, via: [s.line] }
    }),
  )
  for (let k = 0; k < nodes.length; k++)
    for (let i = 0; i < nodes.length; i++)
      for (let j = 0; j < nodes.length; j++) {
        const a = paths[i][k],
          b = paths[k][j],
          time = a.time + b.time
        if (time < paths[i][j].time) paths[i][j] = { time, via: [...new Set([...a.via, ...b.via])] }
      }
  graph = { nodes, paths }
  networks.set(city, graph)
  return graph
}
function rail(a: Point, b: Point, city: string) {
  const { nodes, paths } = network(city)
  let best: Path | undefined
  for (let i = 0; i < nodes.length; i++) {
    const first = distance(a, nodes[i].point)
    if (first > 1.35) continue
    for (let j = 0; j < nodes.length; j++) {
      const last = distance(b, nodes[j].point),
        p = paths[i][j]
      if (
        i === j ||
        last > 1.35 ||
        !Number.isFinite(p.time) ||
        !p.via.length ||
        p.via.length > 5 ||
        p.via.every((s) => s.includes('환승'))
      )
        continue
      const total = Math.ceil(5 + (first + last) * 17 + p.time)
      if (!best || total < best.time)
        best = { time: total, via: [nodes[i].name, ...p.via, nodes[j].name] }
    }
  }
  return best
}
function crossing(a: Visit, b: Visit): [string, number] | null {
  if (!a.point || !b.point) return null
  if (a.city !== b.city) {
    const pair = [a.city, b.city].sort().join('/')
    const common: Record<string, [string, number]> = {
      'hong-kong/macau': ['페리·출입경 포함', 155],
      'kyoto/osaka': ['JR·사철 연결', 70],
      'da-nang/hoi-an': ['다낭–호이안 차량', 60],
      'bangkok/pattaya': ['시외버스·차량', 150],
      'krabi/phuket': ['시외버스·차량', 195],
      'hiroshima/osaka': ['신칸센·환승', 140],
    }
    return common[pair] || ['도시 간 이동 확인', Math.round(90 + distance(a.point, b.point) / 6)]
  }
  const keys = [a.key, b.key]
  const hop = (prefix: string, ids: string[]) =>
    keys.filter((k) => ids.includes(k?.replace(prefix + '/', '') || '')).length === 1
  if (a.city === 'hiroshima' && hop(a.city, ['shrine', 'omote', 'kaki']))
    return ['미야지마 페리 포함', 25]
  if (a.city === 'krabi' && hop(a.city, ['railay', 'nang', 'ray'])) return ['롱테일 보트 포함', 35]
  if (a.city === 'nha-trang' && hop(a.city, ['vin'])) return ['섬 이동 포함', 35]
  if (a.city === 'bangkok' && hop(a.city, ['wat-arun'])) return ['강 건너기 포함', 12]
  if (a.city === 'hong-kong') {
    if (a.point.lat < 22.292 !== b.point.lat < 22.292 && Math.min(a.point.lng, b.point.lng) > 114.1)
      return ['항구 횡단', 18]
    if (keys.includes('hong-kong/peak')) return ['피크 오르내리기', 18]
  }
  if (a.city === 'macau' && a.point.lat < 22.17 !== b.point.lat < 22.17) return ['대교 이동', 12]
  return null
}
const carsOnly = [
  'phuket',
  'pattaya',
  'krabi',
  'koh-samui',
  'phu-quoc',
  'da-lat',
  'chiang-mai',
  'hoi-an',
]
export function estimate(a: Visit, b: Visit, mode: TravelMode): Edge {
  if (!a.point || !b.point)
    return { min: 20, km: 0, source: 'unknown', via: '위치 미지정 · 이동 시간 여유' }
  const d = distance(a.point, b.point)
  if (d < 0.025) return { min: 0, km: 0, via: '같은 위치', source: 'estimate' }
  const cross = crossing(a, b)
  if (a.city !== b.city && cross) return { min: cross[1], km: d, source: 'transfer', via: cross[0] }
  const km = d * 1.31,
    walk = Math.ceil((60 * km) / 4.5)
  const unavoidable = cross && /보트|페리|섬 이동/.test(cross[0])
  const water = cross && /항구|대교|보트|페리|섬 이동|강 건너기/.test(cross[0])
  const extra = cross?.[1] || 0
  const directDrive = Math.max(6, Math.ceil(5 + km * (d > 15 ? 1.65 : 2.85)))
  if (mode === 'walking' && !water)
    return { min: walk + extra, km, source: 'estimate', via: '도보' + (cross ? ' · ' + cross[0] : '') }
  if (mode === 'driving')
    return {
      min: directDrive + (unavoidable ? extra : 0),
      km,
      source: 'estimate',
      via: unavoidable ? '차량 + ' + cross![0] : '택시·차량',
    }
  const train = rail(a.point, b.point, a.city)
  if (!water && walk <= Math.min(23, train?.time ?? 23))
    return { min: walk, km, source: 'estimate', via: '도보' }
  const mixed = Math.ceil(13 + km * (d > 18 ? 2.1 : 3.7)) + extra
  if (train && train.time <= mixed)
    return { min: train.time, km, source: 'estimate', via: train.via.join(' → ') }
  const via = cross
    ? cross[0] + ' · 교통편 확인'
    : carsOnly.includes(a.city)
      ? '차량·셔틀 확인'
      : '버스·환승 여유'
  return { min: mixed, km, source: 'estimate', via }
}
export function getEdges(day: Day) {
  const mode = day.mode || 'transit'
  const ready = day.route?.signature === signature(day.visits, mode) ? day.route : undefined
  return day.visits.slice(1).map((to, i): Edge => {
    if (to.legMinutes !== undefined)
      return { km: 0, min: to.legMinutes, via: '직접 입력', source: 'personal' }
    return ready?.edges[i] || estimate(day.visits[i], to, mode)
  })
}
export type Matrix = {
  code: string
  durations: (number | null)[][]
  distances: (number | null)[][]
  sources?: { distance: number }[]
  destinations?: { distance: number }[]
}
let lastRequest = 0
const recent = new Map<string, Matrix>()
export async function streetMatrix(points: Point[], mode: TravelMode, signal?: AbortSignal) {
  if (mode === 'transit' || points.length < 2 || points.length > 26) return
  const coords = points.map((p) => p.lng.toFixed(5) + ',' + p.lat.toFixed(5)).join(';')
  const url =
    'https://routing.openstreetmap.de/routed-' +
    (mode === 'walking' ? 'foot' : 'car') +
    '/table/v1/driving/' +
    coords +
    '?annotations=duration,distance'
  if (recent.has(url)) return recent.get(url)
  if (Date.now() < lastRequest + 1100)
    await new Promise((r) => setTimeout(r, 1100 + lastRequest - Date.now()))
  if (signal?.aborted || Date.now() < lastRequest + 1000) return
  lastRequest = Date.now()
  try {
    const c = new AbortController(),
      timer = setTimeout(() => c.abort(), 6700)
    const onAbort = () => c.abort()
    signal?.addEventListener('abort', onAbort, { once: true })
    try {
      const response = await fetch(url, { signal: c.signal, credentials: 'omit' })
      if (!response.ok) return
      const m = (await response.json()) as Matrix
      if (
        m.code !== 'Ok' ||
        m.distances?.length !== points.length ||
        m.durations?.length !== points.length
      )
        return
      if (recent.size > 30) recent.clear()
      recent.set(url, m)
      return m
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
  } catch {
    return
  }
}
export const minutesTotal = (edges: Edge[]) => edges.reduce((a, x) => a + x.min, 0)
export function costTable(stops: Visit[], mode: TravelMode, road?: Matrix) {
  const rows = new Map(stops.map((v, i) => [v.id, i]))
  const cache = new Map<string, Edge>()
  const between = (a: Visit, b: Visit): Edge => {
    const i = rows.get(a.id)!,
      j = rows.get(b.id)!,
      key = i + ':' + j
    if (cache.has(key)) return cache.get(key)!
    let edge = estimate(a, b, mode)
    const meters = road?.distances[i]?.[j],
      seconds = road?.durations[i]?.[j]
    const snapped = Math.max(road?.sources?.[i]?.distance ?? 0, road?.destinations?.[j]?.distance ?? 0)
    if (b.legMinutes !== undefined)
      edge = { km: 0, min: b.legMinutes, via: '직접 입력', source: 'personal' }
    else if (
      a.city === b.city &&
      mode !== 'transit' &&
      meters != null &&
      seconds != null &&
      Number.isFinite(meters) &&
      Number.isFinite(seconds) &&
      snapped < 380 &&
      meters >= 0 &&
      seconds >= 0 &&
      !(mode === 'walking' && crossing(a, b)?.[0].match(/항구|대교|보트|페리|섬 이동/))
    ) {
      edge = {
        km: meters / 1000,
        min: Math.ceil(seconds / 60) + (mode === 'driving' && seconds > 0 ? 4 : 0),
        via: mode === 'walking' ? '도보' : '차량 · 승하차 포함',
        source: 'osrm',
      }
    }
    cache.set(key, edge)
    return edge
  }
  const cost: Cost = (a, b) => between(a, b).min
  const edges = (visits: Visit[]) => visits.slice(1).map((b, i) => between(visits[i], b))
  return { cost, edges }
}
export function orderStops(day: Day, lockStart = true, lockEnd = false, road?: Matrix) {
  const mode = day.mode || 'transit'
  const { cost, edges } = costTable(day.visits, mode, road)
  // A custom duration describes a specific leg, so preserve both its endpoints.
  const pinned = day.visits.map((v, i) =>
    v.legMinutes !== undefined || day.visits[i + 1]?.legMinutes !== undefined
      ? { ...v, pinned: true }
      : v,
  )
  const perm = optimize(pinned, lockStart, lockEnd, cost)
  let visits = perm.map((p) => day.visits.find((v) => v.id === p.id)!)
  const before = edges(day.visits)
  const base = timetable(day, before)
  const next = timetable({ ...day, visits }, edges(visits))
  // Respect reservations. Saving in-vehicle time is unhelpful if the new order
  // creates an extra wait or a late arrival where the original was feasible.
  const later = next.some((slot, i) => slot.conflict && !base[i]?.conflict)
  if (later || (next.at(-1)?.end ?? 0) > (base.at(-1)?.end ?? 0)) visits = day.visits
  const after = edges(visits)
  const route: PlanRoute = { signature: signature(visits, mode), edges: after, checked: Date.now() }
  const result = { ...day, visits, route }
  return {
    before,
    after,
    result,
    conflicts: timetable(result, after).some((t) => t.conflict),
    saved: minutesTotal(before) - minutesTotal(after),
  }
}
export function finishOf(day: Day) {
  return timetable(day, getEdges(day)).at(-1)?.end ?? toMinutes(day.start)
}
