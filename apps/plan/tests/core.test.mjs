import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, access } from 'node:fs/promises'
import { createServer } from 'vite'
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom' })
after(() => vite.close())
const get = (p) => vite.ssrLoadModule('/src/' + p + '.ts')
const { cities, allPlaces, cityById, byKey, searchCity } = await get('catalog')
const {
  id,
  newDay,
  visitOf,
  initial,
  settlement,
  csvOf,
  addDays,
  countDays,
  isDate,
  ymd,
  unit,
  fx,
  convert,
  toRates,
  inWon,
  monthRange,
  toMinutes,
  timetable,
  segments,
  directions,
  optimize,
} = await get('core')
const { costTable, getEdges, estimate, finishOf, orderStops, minutesTotal } = await get('routing')
const { readBackup } = await get('persist')
const { defaults, buildPlan, scheduleText, available, distribute } = await get('itinerary')
const { liveQuote } = await get('rates')
const json = async (p) => JSON.parse(await readFile(p, 'utf8'))
const hk = cityById['hong-kong']
const hkStops = (ids) => ids.map((k) => visitOf(hk, byKey.get('hong-kong/' + k).p))
const sample = () => ({
  id: id(),
  name: '검증',
  members: ['가', '나', '다'],
  cities: [hk.id],
  expenses: [],
  checklist: [],
  budget: 500000,
  start: '2027-01-05',
  days: buildPlan(defaults(hk.id)).days,
})
test('23개 도시와 390개 장소 · 좌표, 분류, 링크, 사진 파일과 출처', async () => {
  assert.equal(cities.length, 23)
  assert.equal(allPlaces.length, 390)
  assert.equal(byKey.size, allPlaces.length)
  const photos = await json('src/data/photos.json')
  const credits = {
    ...(await json('docs/research/places.credits.json')),
    ...(await json('docs/research/hero.credits.json')),
  }
  for (const c of cities) {
    assert.ok(c.places.length >= 10 && c.airports.length && c.transport.length && c.season.best.length)
    for (const type of ['spot', 'food', 'stay', 'tour', 'shop'])
      assert.ok(
        c.places.some((p) => p.category === type),
        c.id + ' ' + type,
      )
    assert.ok(searchCity(c, c.airports[0].code) && searchCity(c, c.name))
    assert.ok(
      c.places.filter((p) => photos[c.id + '/' + p.id] && ['spot', 'tour'].includes(p.category))
        .length >= 4,
      c.id,
    )
    for (const p of c.places) {
      assert.ok(
        p.duration === undefined &&
          p.minutes > 0 &&
          p.minutes <= 720 &&
          p.lat >= 4 &&
          p.lat < 48 &&
          p.lng > 95 &&
          p.lng < 147,
        p.id,
      )
      if (p.source) assert.match(p.source[1], /^https:\/\//)
    }
    for (const s of [c.id, c.id + '-sm']) await access('public/images/photos/' + s + '.webp')
  }
  const tabelog = await json('src/data/tabelog.json'),
    reviews = await json('src/data/reviews.json')
  for (const k of [...Object.keys(tabelog), ...Object.keys(reviews), ...Object.keys(photos)])
    assert.ok(byKey.has(k), k)
  for (const entry of allPlaces.filter((x) => x.c.country === '일본' && x.p.category === 'food'))
    assert.ok(tabelog[entry.key]?.startsWith('https://tabelog.com/'))
  for (const meta of Object.values(reviews)) assert.match(meta.id, /^[A-Za-z0-9_-]{11}$/)
  for (const key of Object.values(photos)) {
    await access('public/images/photos/' + key + '.webp')
    assert.ok(credits[key].author && credits[key].licUrl.startsWith('https://'))
  }
})
test('당일치기~4박 5일 115개 일정 · 345일 전부 장소, 시간 범위 및 중복 검사', () => {
  for (const c of cities)
    for (let n = 1; n <= 5; n++) {
      const opts = { ...defaults(c.id, n), startDate: '2027-01-16' }
      const { days } = buildPlan(opts),
        seen = new Set()
      assert.equal(days.length, n)
      for (const [i, d] of days.entries()) {
        const testKey = [c.id, n, i].join('/')
        assert.ok(d.visits.length, testKey + ' 비어 있음')
        assert.equal(getEdges(d).length, d.visits.length - 1, testKey)
        assert.ok(finishOf(d) <= toMinutes(d.until), testKey)
        const schedule = timetable(d, getEdges(d))
        for (const [j, v] of d.visits.entries()) {
          assert.ok(!seen.has(v.key), testKey + ' ' + v.key)
          assert.ok(available(v.key, addDays(opts.startDate, i)))
          seen.add(v.key)
          const spot = byKey.get(v.key).p
          if (spot.period === 'night') assert.ok(schedule[j].start >= 1050, v.key)
          if (spot.period === 'day') assert.ok(schedule[j].start < 1050, v.key)
        }
      }
    }
})
test('홍콩·마카오 연계, 숙소 왕복, 꼭 갈 곳, 정기 휴관과 주말시장', () => {
  const opt = {
    ...defaults('hong-kong', 4),
    cities: distribute(['hong-kong', 'macau'], 4),
    hotels: { 'hong-kong': 'hong-kong/jw', macau: 'macau/jw' },
    must: ['hong-kong/peak', 'macau/paul'],
    startDate: '2027-02-01',
  }
  const p = buildPlan(opt)
  assert.deepEqual(p.skipped, [])
  assert.ok(toMinutes(p.days[2].start) >= 11 * 60 && p.days[2].note.includes('페리'))
  for (const d of p.days) {
    assert.equal(d.visits[0].key, opt.hotels[d.city])
    assert.equal(d.visits.at(-1).key, opt.hotels[d.city])
    assert.ok(d.visits[0].pinned && d.visits.at(-1).pinned)
  }
  for (const [k, c] of [
    ['hong-kong/mplus', 'hong-kong'],
    ['bangkok/chatuchak', 'bangkok'],
  ]) {
    assert.ok(!available(k, '2027-02-01'))
    assert.deepEqual(buildPlan({ ...defaults(c, 1), must: [k], startDate: '2027-02-01' }).skipped, [k])
  }
})
test('자동 동선에 미지정 좌표·고정 시간·예약 장소·직접 입력한 이동 구간 보존', () => {
  const stops = hkStops(['peak', 'stars', 'manmo', 'chilin', 'one', 'yat', 'k11', 'wheel'])
  stops[3].pinned = true
  stops[5].time = '19:00'
  stops[7].legMinutes = 7
  const d = { ...newDay(), visits: stops, mode: 'transit' }
  const { result, before, after } = orderStops(d, false, false)
  for (const i of [3, 5, 6, 7]) assert.equal(result.visits[i].id, stops[i].id)
  assert.deepEqual(getEdges(result), after)
  assert.ok(minutesTotal(after) <= minutesTotal(before))
  assert.ok(finishOf(result) <= finishOf(d))
  assert.equal(getEdges(result).at(-1).min, 7)
  const unknown = { ...stops[1], point: undefined }
  assert.equal(estimate(stops[0], unknown, 'walking').source, 'unknown')
  const expected = optimize([stops[0], unknown, stops[2]], false)
  assert.equal(expected[1], unknown)
  assert.ok(
    estimate(stops[0], stops[1], 'walking').via.includes('항구') ||
      estimate(stops[0], stops[1], 'walking').via.includes('페리'),
  )
})
test('도로망 행렬을 방향별로 반영하고 좌표가 너무 먼 결과는 제외', () => {
  const stops = hkStops(['peak', 'manmo', 'one', 'wheel'])
  const costs = [
    [0, 900, 60, 1080],
    [120, 0, 950, 60],
    [9000, 60, 0, 900],
    [80, 180, 1200, 0],
  ]
  const road = { code: 'Ok', durations: costs, distances: costs }
  const d = { ...newDay(), visits: stops, mode: 'driving' }
  const { result, saved } = orderStops(d, true, true, road)
  assert.deepEqual(
    result.visits.map((v) => v.name),
    [stops[0], stops[2], stops[1], stops[3]].map((v) => v.name),
  )
  assert.ok(saved > 0 && getEdges(result).every((e) => e.source === 'osrm'))
  const wrong = { ...road, sources: stops.map(() => ({ distance: 400 })) }
  assert.ok(
    costTable(stops, 'driving', wrong)
      .edges(stops)
      .every((e) => e.source !== 'osrm'),
  )
  assert.ok(getEdges({ ...result, mode: 'transit' }).every((e) => e.source !== 'osrm'))
})
test('11개 초과 자유 구간도 이동 시간이 늘어나지 않는다', () => {
  const list = hk.places.slice(0, 16).map((p) => visitOf(hk, p))
  for (const mode of ['transit', 'walking', 'driving']) {
    const a = orderStops({ ...newDay(), visits: list, mode }, false, false)
    assert.ok(a.saved >= 0)
    assert.equal(new Set(a.result.visits.map((x) => x.id)).size, list.length)
  }
})
test('달력 경계, 윤년, 여행시기, Google 지도 경유지 한도', () => {
  assert.equal(addDays('2028-02-28', 1), '2028-02-29')
  assert.equal(countDays('2026-12-30', '2027-01-03'), 5)
  assert.ok(!isDate('2027-02-29'))
  assert.equal(monthRange([10, 11, 12, 1, 2]), '10~2월')
  const x = ['a', 'b', '씨 & &', 'd', 'e', 'f', 'g']
  const parts = segments(x, 'walking')
  assert.deepEqual(
    parts.map((s) => s.length),
    [5, 3],
  )
  assert.equal(segments(x, 'transit').length, 6)
  const u = new URL(directions(parts[0]))
  assert.equal(u.searchParams.get('waypoints'), 'b|씨 & &|d')
})
test('환율 역수, 직접 입력 우선순위, 단위와 저장 시점 원화 금액', async () => {
  const rows = await json('src/data/fx.json'),
    r = toRates(rows)
  const sample = liveQuote({
    base: 'KRW',
    rates: Object.fromEntries(rows.map((x) => [x.quote, x.rate])),
    timestamp: Math.floor(Date.now() / 1000),
  })
  assert.equal(sample.rates.HKD.won, r.HKD.won)
  assert.throws(() => liveQuote({ base: 'USD', rates: {}, timestamp: 0 }))
  assert.equal(unit('JPY'), 100)
  assert.equal(unit('VND'), 10000)
  assert.equal(fx('JPY', r, { JPY: 8 }), 8)
  assert.equal(convert(1000, 'JPY', 'KRW', r, { JPY: 8 }), 8000)
  assert.equal(convert(8000, 'KRW', 'JPY', r, { JPY: 8 }), 1000)
  assert.equal(inWon({ amount: 99, rate: 170 }), 16830)
  assert.equal(inWon({ amount: 99, rate: 170, krw: 16829 }), 16829)
})
test('정산 1원 보존, CSV 수식 방지, 일정 공유 시 지출 제외', () => {
  const t = sample()
  t.expenses.push({
    id: id(),
    title: '=1+1',
    memo: '비공개 금액',
    rate: 1,
    amount: 1001,
    currency: 'KRW',
    payer: '가',
    split: [...t.members],
    method: '현금',
    cat: '식비',
    basis: '원화',
    date: t.start,
  })
  const { balances, moves } = settlement(t)
  assert.equal(
    [...balances.values()].reduce((a, v) => a + v),
    0,
  )
  assert.equal(
    moves.reduce((a, v) => a + v.amount, 0),
    667,
  )
  assert.ok(csvOf(t).includes("'=1+1"))
  assert.ok(!scheduleText(t.name, t.start, t.days).includes('비공개 금액'))
})
test('백업 복구는 잘못된 도시·금액·날짜·동행자를 거부', () => {
  const t = sample(),
    m = { ...initial, active: t.id, trips: [t], manual: { JPY: 8 } }
  assert.equal(readBackup(JSON.stringify(m)).trips[0].name, t.name)
  for (const bad of [
    { city: 'constructor' },
    { active: '없는 여행' },
    { manual: { JPY: -3 } },
    { trips: [{ ...t, start: '2027-02-30' }] },
    { trips: [{ ...t, members: ['a', 'a'] }] },
  ])
    assert.throws(() => readBackup(JSON.stringify({ ...m, ...bad })))
})
