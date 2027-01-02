import type { Category, City, Currency, Place } from './data/types.ts'
import { currencies } from './data/types.ts'

export const categories: Record<Category, string> = {
  spot: '관광지',
  tour: '투어',
  food: '맛집',
  stay: '숙소',
  shop: '쇼핑',
}
export const spendCats = ['식비', '교통', '관광·투어', '숙박', '쇼핑', '항공', '기타'] as const
export type SpendCat = (typeof spendCats)[number]
export const payments = ['카드', '현금', '기타'] as const
export type Payment = (typeof payments)[number]
export const currencyNames: Record<Currency, string> = {
  KRW: '대한민국 원',
  JPY: '일본 엔',
  HKD: '홍콩 달러',
  MOP: '마카오 파타카',
  THB: '태국 밧',
  VND: '베트남 동',
  USD: '미국 달러',
  EUR: '유로',
  CNY: '중국 위안',
  TWD: '대만 달러',
  SGD: '싱가포르 달러',
}
export type Rate = { date: string; won: number }
export type Rates = Record<Currency, Rate>
export type Manual = Partial<Record<Currency, number>>
export type Point = { lat: number; lng: number }
export type Visit = {
  id: string
  key?: string
  city: string
  name: string
  local: string
  point?: Point
  duration: number
  note: string
  time: string
  pinned: boolean
  legMinutes?: number
  earliest?: string
  barrier?: string
}
export type Day = {
  id: string
  start: string
  visits: Visit[]
  note: string
  mode?: TravelMode
  city?: string
  until?: string
  route?: PlanRoute
}
export type Edge = {
  min: number
  km: number
  via: string
  source: 'osrm' | 'estimate' | 'personal' | 'transfer' | 'unknown'
}
export type PlanRoute = { signature: string; edges: Edge[]; checked: number }
export type Expense = {
  id: string
  title: string
  date: string
  cat: SpendCat
  amount: number
  currency: Currency
  rate: number
  krw?: number
  basis: string
  method: Payment
  payer: string
  split: string[]
  memo: string
}
export type Todo = { id: string; title: string; done: boolean }
export type Trip = {
  id: string
  name: string
  cities: string[]
  start: string
  budget: number
  days: Day[]
  members: string[]
  expenses: Expense[]
  checklist: Todo[]
}
export type Model = {
  version: 1
  city: string
  saved: string[]
  trips: Trip[]
  active: string
  manual: Manual
  origin: string
}
export const initial: Model = {
  version: 1,
  city: 'hong-kong',
  saved: [],
  trips: [],
  active: '',
  manual: {},
  origin: 'ICN',
}
export const initChecks = [
  '여권 유효기간과 입국 조건 확인',
  '항공권·숙소 예약 확인',
  '여행자보험 준비',
  'eSIM·로밍 준비',
  '환전과 해외 결제 설정',
  '공항에서 숙소까지 이동 확인',
  '충전기·변환 플러그 챙기기',
]
export const id = () => crypto.randomUUID()
export const newDay = (): Day => ({ id: id(), start: '09:00', visits: [], note: '' })
export const newChecklist = () => initChecks.map((title) => ({ title, id: id(), done: false }))
export const fmt = (x: number, d = 0) => x.toLocaleString('ko-KR', { maximumFractionDigits: d })
export const won = (n: number) => fmt(n) + '원'
export const price = (n: number, c: Currency) => fmt(n, 2) + ' ' + c
export const unit = (c: Currency) => (c === 'VND' ? 10000 : c === 'JPY' ? 100 : 1)
export const rateText = (n: number) => fmt(n, n < 0.1 ? 6 : n < 10 ? 4 : 2)
export const keyFor = (c: City, p: Place) => c.id + '/' + p.id
export const visitOf = (c: City, p: Place): Visit => ({
  id: id(),
  key: keyFor(c, p),
  city: c.id,
  name: p.name,
  local: p.local,
  point: { lat: p.lat, lng: p.lng },
  duration: p.minutes,
  note: '',
  time: '',
  pinned: false,
})
export const numberValue = (x: string) => Number(x.replace(/[, ]/g, ''))
export const ymd = (d = new Date()) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
export function parseDate(s: string) {
  return new Date(s + 'T12:00:00')
}
export function isDate(s: unknown): s is string {
  return (
    typeof s === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    ymd(parseDate(s)) === s &&
    s >= '1900-01-01' &&
    s <= '2199-12-31'
  )
}
export function addDays(s: string, n: number) {
  const t = parseDate(s)
  t.setDate(t.getDate() + n)
  return ymd(t)
}
export function countDays(a: string, b: string) {
  return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86400000) + 1
}
export function tripEnd(t: Trip) {
  return addDays(t.start, t.days.length - 1)
}
export function dateLabel(s: string, year = false) {
  const t = parseDate(s)
  return (
    (year ? t.getFullYear() + '. ' : '') +
    (t.getMonth() + 1) +
    '. ' +
    t.getDate() +
    ' (' +
    '일월화수목금토'[t.getDay()] +
    ')'
  )
}
export function monthRange(months: number[]) {
  const set = new Set(months)
  if (set.size === 12) return '연중'
  const starts = Array.from(set).filter((m) => !set.has(m === 1 ? 12 : m - 1))
  return starts
    .map((a) => {
      let b = a
      while (set.has((b % 12) + 1) && (b % 12) + 1 !== a) b = (b % 12) + 1
      return (a === b ? a : a + '~' + b) + '월'
    })
    .join(', ')
}
export const toMinutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
export const clockLabel = (m: number) =>
  (m >= 1440 ? '+' + Math.floor(m / 1440) + '일 ' : '') +
  String(Math.floor(m / 60) % 24).padStart(2, '0') +
  ':' +
  String(m % 60).padStart(2, '0')
export const durationText = (n: number) =>
  [n >= 60 ? Math.floor(n / 60) + '시간' : '', n % 60 || n === 0 ? (n % 60) + '분' : '']
    .filter(Boolean)
    .join(' ')
export const distanceText = (km: number) => (km < 1 ? Math.round(km * 1000) + 'm' : fmt(km, 1) + 'km')
export function timeOfDay(city: City, instant: Date) {
  return new Intl.DateTimeFormat('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: city.zone,
  }).format(instant)
}
export function toRates(rows: unknown, previous?: Rates): Rates {
  const rates = { ...previous, KRW: { date: '', won: 1 } } as Rates
  if (!Array.isArray(rows)) throw new Error('환율 응답을 읽을 수 없어요.')
  for (const row of rows) {
    const c = row?.quote as Currency
    if (
      c === 'KRW' ||
      !currencies.includes(c) ||
      row.base !== 'KRW' ||
      !isDate(row.date) ||
      !(typeof row.rate === 'number' && Number.isFinite(row.rate) && row.rate > 0 && row.rate < 100000)
    )
      continue
    if (!rates[c] || row.date >= rates[c].date) rates[c] = { date: row.date, won: 1 / row.rate }
  }
  if (currencies.some((c) => !rates[c])) throw new Error('일부 통화 정보가 빠졌어요.')
  return rates
}
export const fx = (c: Currency, rates: Rates, manual: Manual) =>
  c === 'KRW' ? 1 : (manual[c] ?? rates[c].won)
export const convert = (x: number, src: Currency, dst: Currency, r: Rates, m: Manual) =>
  (x * fx(src, r, m)) / fx(dst, r, m)
export const inWon = (x: Expense) => x.krw ?? Math.round(x.amount * x.rate)
export const totalSpent = (items: Expense[]) => items.reduce((sum, e) => sum + inWon(e), 0)

export function settlement(trip: Trip) {
  const balances = new Map(trip.members.map((m) => [m, 0]))
  for (const entry of trip.expenses) {
    const n = inWon(entry)
    balances.set(entry.payer, balances.get(entry.payer)! + n)
    // 원 단위까지 보존하며, 나머지 1원은 분담자 순서대로 배분한다.
    entry.split.forEach((person, i) =>
      balances.set(
        person,
        balances.get(person)! -
          Math.floor(n / entry.split.length) -
          (i < n % entry.split.length ? 1 : 0),
      ),
    )
  }
  const people = Array.from(balances, ([person, balance]) => ({ person, balance }))
  const credit = people.filter((p) => p.balance > 0).sort((a, b) => b.balance - a.balance)
  const debt = people.filter((p) => p.balance < 0).sort((a, b) => a.balance - b.balance)
  const moves: { from: string; to: string; amount: number }[] = []
  for (const d of debt)
    for (const c of credit) {
      const amount = Math.min(c.balance, -d.balance)
      if (amount > 0) {
        moves.push({ from: d.person, to: c.person, amount })
        d.balance += amount
        c.balance -= amount
      }
    }
  return { balances, moves }
}
export const distance = (a: Point, b: Point) => {
  const rad = Math.PI / 180,
    d1 = (b.lat - a.lat) * rad,
    d2 = (b.lng - a.lng) * rad
  const h = Math.sin(d1 / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(d2 / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(Math.min(h, 1)))
}
export function distanceSum(stops: Visit[]) {
  return stops
    .slice(1)
    .reduce((n, b, j) => n + (b.point && stops[j].point ? distance(stops[j].point!, b.point) : 0), 0)
}
export function timetable(day: Day, edges?: Edge[]) {
  let cursor = toMinutes(day.start)
  return day.visits.map((v, i) => {
    const prev = day.visits[i - 1]
    const km = prev?.point && v.point ? distance(prev.point, v.point) : null
    // 이동 여유는 시간표를 만들기 위한 가정이며 실제 도보·차량 시간은 길찾기로 확인한다.
    const buffer = !i
      ? 0
      : (v.legMinutes ??
        edges?.[i - 1]?.min ??
        (km === null ? 20 : Math.max(10, Math.ceil((km < 1.2 ? km * 17 : km * 3 + 10) / 5) * 5)))
    const expected = cursor + buffer
    const start = v.time ? toMinutes(v.time) : Math.max(expected, v.earliest ? toMinutes(v.earliest) : 0)
    const conflict = !!v.time && start < expected
    cursor = Math.max(start, expected) + v.duration
    return { start, end: start + v.duration, km, buffer, conflict }
  })
}
export type Cost = (a: Visit, b: Visit) => number
const direct: Cost = (a, b) => (a.point && b.point ? distance(a.point, b.point) : 0)
function solveChunk(chunk: Visit[], left: Visit | undefined, right: Visit | undefined, cost: Cost) {
  const leg = (a?: Visit, b?: Visit) => (a && b ? cost(a, b) : 0)
  const n = chunk.length
  if (n < 2) return chunk
  if (n > 11) {
    // 긴 자유 구간에서는 2-opt로 거리가 줄어드는 반전만 선택한다.
    const result = [...chunk]
    for (let pass = 0; pass < 35; pass++) {
      let changed = false
      for (let a = 0; a < n - 1; a++)
        for (let b = a + 1; b < n; b++) {
          const u = result[a - 1] || left,
            v = result[b + 1] || right
          let gain = leg(u, result[a]) + leg(result[b], v) - leg(u, result[b]) - leg(result[a], v)
          for (let k = a; k < b; k++)
            gain += leg(result[k], result[k + 1]) - leg(result[k + 1], result[k])
          if (gain > 1e-7) {
            result.splice(a, b - a + 1, ...result.slice(a, b + 1).reverse())
            changed = true
          }
        }
      if (!changed) break
    }
    return result
  }
  // 앞뒤의 고정 장소까지 포함한 열린 경로. 부분집합과 마지막 방문지를 상태로 둔다.
  const size = 1 << n
  const costs = new Float64Array(size * n).fill(Infinity)
  const parent = new Int16Array(size * n).fill(-1)
  const lengths = chunk.map((a) => chunk.map((b) => leg(a, b)))
  for (let j = 0; j < n; j++) costs[(1 << j) * n + j] = leg(left, chunk[j])
  for (let mask = 1; mask < size; mask++)
    for (let j = 0; j < n; j++) {
      if (!(mask & (1 << j))) continue
      const prev = mask ^ (1 << j)
      for (let k = 0; k < n; k++)
        if (prev & (1 << k)) {
          const c = costs[prev * n + k] + lengths[k][j]
          if (c < costs[mask * n + j]) {
            costs[mask * n + j] = c
            parent[mask * n + j] = k
          }
        }
    }
  let min = Infinity,
    last = 0,
    mask = size - 1
  for (let j = n - 1; j >= 0; j--) {
    const cost = costs[mask * n + j] + leg(chunk[j], right)
    if (cost < min) {
      last = j
      min = cost
    }
  }
  const order: Visit[] = []
  while (last >= 0) {
    order.unshift(chunk[last])
    const k = parent[mask * n + last]
    mask ^= 1 << last
    last = k
  }
  return order
}
export function optimize(stops: Visit[], lockStart = true, lockEnd = false, cost: Cost = direct) {
  const result = [...stops]
  let start = 0
  const flush = (i: number) => {
    if (i - start >= 2) {
      const path = solveChunk(stops.slice(start, i), stops[start - 1], stops[i], cost)
      result.splice(start, i - start, ...path)
    }
    start = i
  }
  for (let i = 0; i < stops.length; i++) {
    const v = stops[i]
    if (i && v.city !== stops[i - 1].city) flush(i)
    if (
      v.pinned ||
      v.time ||
      !v.point ||
      (i === 0 && lockStart) ||
      (i === stops.length - 1 && lockEnd)
    ) {
      flush(i)
      start = i + 1
    }
  }
  flush(stops.length)
  const sum = (v: Visit[]) => v.slice(1).reduce((s, p, i) => s + cost(v[i], p), 0)
  return sum(result) < sum(stops) - 1e-6 ? result : stops
}
export function mapSearch(query: string) {
  return 'https://www.google.com/maps/search/?' + new URLSearchParams({ api: '1', query })
}
export type TravelMode = 'transit' | 'walking' | 'driving'
export function directions(stops: string[], mode: TravelMode = 'walking') {
  if (stops.length === 0) return 'https://www.google.com/maps/'
  if (stops.length === 1) return mapSearch(stops[0])
  const q = new URLSearchParams({
    api: '1',
    origin: stops[0],
    destination: stops.at(-1)!,
    travelmode: mode,
  })
  if (stops.length > 2) q.set('waypoints', stops.slice(1, -1).join('|'))
  return 'https://www.google.com/maps/dir/?' + q
}
export function segments<T>(stops: T[], mode: TravelMode) {
  // 모바일 브라우저는 경유지 최대 3개. 대중교통은 한 구간씩 연다.
  const n = mode === 'transit' ? 2 : 5,
    out: T[][] = []
  for (let i = 0; i < stops.length - 1; i += n - 1) out.push(stops.slice(i, i + n))
  return out
}
export function csvOf(t: Trip) {
  const safe = (v: unknown) => {
    let s = String(v)
    if (/^[\s]*[=@+\-]/.test(s)) s = "'" + s
    return '"' + s.replace(/"/g, '""') + '"'
  }
  const lines = [
    [
      '날짜',
      '항목',
      '분류',
      '결제 수단',
      '금액',
      '통화',
      '원화 환율',
      '기준일',
      '원화 금액',
      '결제자',
      '분담자',
      '메모',
    ],
    ...t.expenses.map((e) => [
      e.date,
      e.title,
      e.cat,
      e.method,
      e.amount,
      e.currency,
      e.rate,
      e.basis,
      inWon(e),
      e.payer,
      e.split.join(' / '),
      e.memo,
    ]),
  ]
  return '\ufeff' + lines.map((r) => r.map(safe).join(',')).join('\r\n')
}
export function download(name: string, content: string, mime: string) {
  const href = URL.createObjectURL(new Blob([content], { type: mime }))
  const link = document.createElement('a')
  link.href = href
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(href), 30000)
}
