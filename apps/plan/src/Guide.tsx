import { useState, useEffect } from 'react'
import {
  ArrowUpRight,
  ArrowRight,
  ChevronRight,
  Clock3,
  CloudRain,
  ExternalLink,
  MapPin,
  PlaneTakeoff,
  Plus,
  Search,
  Sun,
} from 'lucide-react'
import { addDays, id, isDate, mapSearch, monthRange, tripEnd, ymd, type Point, type Visit } from './core'
import { allPlaces, type Item } from './catalog'
import type { City } from './data/types'
import { Out, useApp, Segmented, Field, Chip, Blank, type Guide } from './store'
import { matchPlace, PlaceRow, Query, tagsFor } from './places'
const korea: Record<string, string> = {
  ICN: '인천',
  GMP: '김포',
  PUS: '부산 김해',
  CJU: '제주',
  TAE: '대구',
  CJJ: '청주',
  MWX: '무안',
}
const japanCarriers = '대한항공 · 제주항공 · 진에어'
const vietnamCarriers = '대한항공 · 베트남항공 · 비엣젯항공'
const timetable: Record<string, [string, string]> = {
  HKG: ['4시간 20분', '캐세이퍼시픽 · 대한항공 · 홍콩 익스프레스 · 제주항공'],
  MFM: ['4시간 20분', '에어마카오 · 대한항공 · 제주항공 · 티웨이항공'],
  NRT: ['3시간', japanCarriers],
  HND: ['2시간 20분', '대한항공 · 피치항공'],
  KIX: ['2시간 10분', japanCarriers + ' · 피치항공'],
  FUK: ['1시간 50분', japanCarriers],
  CTS: ['3시간 20분', japanCarriers],
  OKA: ['2시간 35분', japanCarriers],
  NGO: ['2시간', japanCarriers],
  HIJ: ['1시간 45분', '대한항공 · 제주항공'],
  BKK: ['6시간 20분', '대한항공 · 타이항공 · 제주항공'],
  CNX: ['6시간 20분', japanCarriers],
  HKT: ['6시간 40분', '대한항공'],
  HAN: ['5시간 20분', vietnamCarriers],
  SGN: ['5시간 45분', vietnamCarriers],
  DAD: ['5시간 25분', vietnamCarriers],
  CXR: ['5시간 45분', vietnamCarriers],
  PQC: ['6시간 15분', '대한항공 · 비엣젯항공 · 제주항공'],
}
const mileage = new Set(
  'icn-bkk icn-cts icn-cxr icn-dad icn-hkg icn-hkt icn-hnd icn-kix icn-mfm icn-nrt icn-oka icn-pqc icn-sgn gmp-hnd gmp-kix'.split(
    ' ',
  ),
)
const compact = (d: string) => d.replaceAll('-', '').slice(2)
function Flights() {
  const { model, patch, city, trip } = useApp()
  const today = ymd(),
    active = trip && trip.cities.includes(city.id) && trip.start >= today ? trip : undefined
  const [way, setWay] = useState('round'),
    [start, setStart] = useState(active?.start || addDays(today, 30)),
    [end, setEnd] = useState(active ? tripEnd(active) : addDays(today, 33))
  const [airport, setAirport] = useState(city.airports[0].code),
    from = model.origin
  const a = city.airports.find((x) => x.code === airport)!
  const route = from + '-' + airport,
    details = from === 'ICN' ? timetable[airport] : undefined
  const valid = isDate(start) && start >= today && (way === 'one' || (isDate(end) && end >= start))
  const sky =
    'https://www.skyscanner.co.kr/transport/flights/' +
    from.toLowerCase() +
    '/' +
    airport.toLowerCase() +
    '/' +
    compact(start) +
    '/' +
    (way === 'round' ? compact(end) + '/' : '') +
    '?adultsv2=1&cabinclass=economy&currency=KRW'
  return (
    <div className="pad stack">
      <Segmented data={{ round: '왕복', one: '편도' }} value={way} change={setWay} label="여정" />
      <div className="fields">
        <Field label="출발">
          <select value={from} onChange={(e) => patch({ origin: e.target.value })}>
            {Object.entries(korea).map(([k, s]) => (
              <option key={k} value={k}>
                {s} ({k})
              </option>
            ))}
          </select>
        </Field>
        <Field label="도착">
          <select value={airport} onChange={(e) => setAirport(e.target.value)}>
            {city.airports.map((x) => (
              <option key={x.code} value={x.code}>
                {x.code} · {x.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="fields">
        <Field label="가는 날">
          <input
            type="date"
            min={today}
            value={start}
            onChange={(e) => {
              const s = e.target.value
              setStart(s)
              if (isDate(s) && s > end) setEnd(addDays(s, 3))
            }}
          />
        </Field>
        {way === 'round' && (
          <Field label="오는 날">
            <input type="date" min={start} value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        )}
      </div>
      <div className="info-box stack-sm">
        <h3 className="row">
          <PlaneTakeoff size={20} />
          {from} <ArrowRight size={17} /> {airport}
        </h3>
        {details ? (
          <>
            <strong>직항 약 {details[0]}</strong>
            <p>{details[1]}</p>
            <small>인천 출발 직항의 소요 시간과 항공사 예시예요. 요일·시즌에 따라 달라져요.</small>
            <Out to={'https://www.flightsfrom.com/' + route}>
              노선별 운항 시간표 <ArrowUpRight size={14} />
            </Out>
          </>
        ) : (
          <p>선택한 날짜에 직항이 없으면 경유편이나 인접 공항도 함께 살펴보세요.</p>
        )}
      </div>
      {valid ? (
        <div className="stack-sm">
          <Out className="primary wide" to={sky}>
            스카이스캐너에서 항공편 찾기 <ExternalLink size={16} />
          </Out>
          <Out
            className="outline wide"
            to={
              'https://www.kayak.co.kr/flights/' +
              route +
              '/' +
              start +
              (way === 'round' ? '/' + end : '') +
              '?sort=bestflight_a'
            }
          >
            카약에서 요금 비교 <ExternalLink size={16} />
          </Out>
          {mileage.has(route.toLowerCase()) && (
            <Out to={'/air/route/' + route.toLowerCase() + '/'} className="outline wide">
              마일지도에서 보너스 좌석 보기 <ArrowUpRight size={16} />
            </Out>
          )}
        </div>
      ) : (
        <p className="warn">오늘 이후의 가는 날과 돌아오는 날을 확인해 주세요.</p>
      )}
      <section className="stack-sm">
        <h3>{a.name}에서 시내로</h3>
        <p>{a.transfer}</p>
        <Out to={a.url}>
          공항 이동 안내
          <ArrowUpRight size={16} />
        </Out>
      </section>
    </div>
  )
}
function Transport() {
  const { city } = useApp()
  return (
    <div className="pad stack">
      {city.airports.map((a) => (
        <section className="info-box stack-sm" key={a.code}>
          <h3>
            {a.name} · {a.code}
          </h3>
          <p>{a.transfer}</p>
          <Out to={a.url}>
            공항 교통 안내 <ExternalLink size={15} />
          </Out>
        </section>
      ))}
      {city.transport.map((t) => (
        <section key={t.title} className="stack-sm">
          <h3>{t.title}</h3>
          <p>{t.text}</p>
          {t.url && (
            <Out to={t.url}>
              자세히 보기 <ExternalLink size={15} />
            </Out>
          )}
        </section>
      ))}
      <p className="hint">길찾기는 내 여행에서 장소 사이의 이동 구간을 눌러 확인할 수 있어요.</p>
    </div>
  )
}
function Seasons() {
  const { city } = useApp(),
    s = city.season
  return (
    <div className="pad stack">
      <div className="months">
        {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
          <div key={m} className={s.best.includes(m) ? 'good' : s.caution.includes(m) ? 'caution' : ''}>
            {m}월
          </div>
        ))}
      </div>
      <section className="stack-sm">
        <h3 className="row good-text">
          <Sun size={20} />
          추천 {monthRange(s.best)}
        </h3>
        <p>{s.good}</p>
      </section>
      <section className="stack-sm">
        <h3 className="row caution-text">
          <CloudRain size={20} />
          주의 {monthRange(s.caution)}
        </h3>
        <p>{s.avoid}</p>
      </section>
      <small>평년의 경향이에요. 출발 전에는 현지 예보와 교통편 공지를 다시 확인하세요.</small>
      <div className="link-list">
        {city.sources.map(([s, url]) => (
          <Out key={url} to={url}>
            {s}
            <ExternalLink />
          </Out>
        ))}
      </div>
    </div>
  )
}
type Listing = {
  name: string
  address: string
  point?: Point
  article: string
  rev: number
  edited: string
}
type Feed = { items: Listing[]; city: string; checked: number; retryAfter?: number }
const ranks: Record<string, string> = {
  tokyo: 'tokyo',
  osaka: 'osaka',
  kyoto: 'kyoto',
  fukuoka: 'fukuoka',
  sapporo: 'hokkaido/A0101',
  naha: 'okinawa/A4701',
  nagoya: 'aichi/A2301',
  hiroshima: 'hiroshima',
}
function LocalFood({ city, q }: { city: City; q: string }) {
  const { add } = useApp()
  const [feed, setFeed] = useState<Feed>(),
    [fallback, setFallback] = useState(false),
    [busy, setBusy] = useState(true)
  useEffect(() => {
    const c = new AbortController()
    const t = setTimeout(() => c.abort(), 11000)
    let active = true
    const read = async (url: string): Promise<Feed> => {
      const r = await fetch(url, { signal: c.signal })
      if (!r.ok) throw Error()
      const f = await r.json()
      if (f.city !== city.id || !f.items?.length || !f.checked) throw Error()
      return f
    }
    const local = import.meta.env.BASE_URL + 'food/' + city.id + '.json'
    void read(local)
      .then((data) => {
        if (active) setFeed((prev) => prev ?? data)
      })
      .catch(() => {})
    void read('/api/plan/food?city=' + city.id)
      .then((data) => {
        if (active) {
          setFeed(data)
          setFallback(!!data.retryAfter)
        }
      })
      .catch(() => {
        if (active) setFallback(true)
      })
      .finally(() => {
        if (active) setBusy(false)
        clearTimeout(t)
      })
    return () => {
      active = false
      c.abort()
      clearTimeout(t)
    }
  }, [city])
  const items =
    feed?.items.filter((x) =>
      (x.name + ' ' + x.address + ' ' + x.article).toLowerCase().includes(q.trim().toLowerCase()),
    ) || []
  const toVisit = (p: Listing): Visit => ({
    id: id(),
    city: city.id,
    name: p.name,
    local: [p.name, p.address, city.en].filter(Boolean).join(', '),
    note: 'Wikivoyage · https://en.wikivoyage.org/w/index.php?oldid=' + p.rev,
    point: p.point,
    time: '',
    duration: 60,
    pinned: false,
  })
  return (
    <div className="stack-sm">
      <div className="row">
        <h3>여행자 가이드 {items.length || ''}</h3>
      </div>
      <small>
        Wikivoyage 식당 목록은 24시간이 지난 뒤 첫 조회 때 갱신해요. 방문 전 영업 여부와 위치를
        확인하세요.
      </small>
      {feed ? (
        <small>
          {busy ? '최신 목록 확인 중' : fallback ? '저장된 자료' : '최근 조회'} ·{' '}
          {new Date(feed.checked).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })}
        </small>
      ) : (
        <p className="hint">
          {busy ? '식당을 불러오는 중이에요.' : '지금은 여행자 가이드를 불러올 수 없어요.'}
        </p>
      )}
      {items.map((x, i) => (
        <div className="feed-item row" key={i}>
          <div className="grow stack-xs">
            <strong>{x.name}</strong>
            <small>{x.address || x.article}</small>
            <div className="row">
              <Out to={mapSearch(toVisit(x).local)}>
                Google 지도 <ArrowUpRight size={14} />
              </Out>
              <Out to={'https://en.wikivoyage.org/w/index.php?oldid=' + x.rev}>
                원문 <ExternalLink size={13} />
              </Out>
            </div>
          </div>
          <button
            type="button"
            className="round"
            onClick={() => add(toVisit(x))}
            aria-label={x.name + ' 일정에 추가'}
          >
            <Plus size={19} />
          </button>
        </div>
      ))}
      {feed && !items.length && <p className="hint">등록된 영문 이름, 거리명으로 다시 검색해 보세요.</p>}
      <small>
        © Wikivoyage contributors ·{' '}
        <Out to="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</Out> · 상호·주소·좌표
        추출 및 정리
      </small>
    </div>
  )
}
function ListingSheet({ tab, filter }: { tab: Guide; filter?: string }) {
  const { city, show } = useApp()
  const [q, setQ] = useState(''),
    [category, setCategory] = useState(filter || '전체')
  const list = allPlaces.filter(
    (x) =>
      x.c === city && (tab === 'see' ? ['spot', 'tour'].includes(x.p.category) : x.p.category === tab),
  )
  const filters = [
    '전체',
    ...(tab === 'see'
      ? ['관광지', '투어', '야경']
      : tab === 'food'
        ? ['미쉐린', '현지식', '후기 추천', '한국어 후기', '타베로그']
        : tab === 'stay'
          ? ['한국어 후기', '리조트', '메리어트', '힐튼', '하얏트', 'IHG', '아코르']
          : []),
  ]
  const applies = (k: string, item: Item) =>
    k === '전체' ||
    (k === '관광지'
      ? item.p.category === 'spot'
      : k === '투어'
        ? item.p.category === 'tour'
        : k === '야경'
          ? item.p.period === 'night' || item.p.tags.includes('야경')
          : tagsFor(item).includes(k))
  const shown = list.filter((item) => applies(category, item) && matchPlace(item, q))
  return (
    <div className="pad stack">
      {tab === 'shop' && (
        <div className="info-box stack-sm">
          <h3>공항 쇼핑과 면세</h3>
          <p>{city.dutyFree.text}</p>
          <Out to={city.dutyFree.url}>
            공항 매장 정보 <ExternalLink size={15} />
          </Out>
        </div>
      )}
      <Query
        placeholder={tab === 'food' ? '식당 이름, 요리, 동네 검색' : '장소 이름, 지역, 키워드 검색'}
        value={q}
        change={setQ}
      />
      {filters.length > 1 && (
        <div className="chips">
          {filters
            .filter((s) => list.some((x) => applies(s, x)))
            .map((f) => (
              <Chip key={f} active={category === f} click={() => setCategory(f)}>
                {f}
              </Chip>
            ))}
        </div>
      )}
      <div>
        <div className="row">
          <h3>모여 추천 {shown.length}</h3>
          <button
            className="textlink right"
            onClick={() =>
              show({
                kind: 'exploreMap',
                filter:
                  tab === 'see'
                    ? category === '투어'
                      ? 'tour'
                      : 'spot'
                    : (tab as 'stay' | 'shop' | 'food'),
              })
            }
          >
            <MapPin size={15} /> 지도에서 보기
          </button>
        </div>
        {shown.map((item) => (
          <PlaceRow item={item} key={item.key} />
        ))}
        {!shown.length && <p className="hint">조건에 맞는 추천 장소가 없어요.</p>}
      </div>
      {tab === 'stay' && (
        <small>
          브랜드별 대표 숙소와 독립 호텔을 함께 소개해요. 한국어 후기 표시가 있으면 상세 화면에서 후기를
          확인할 수 있어요.
        </small>
      )}
      {tab === 'food' && (
        <>
          <div className="link-list">
            {ranks[city.id] && (
              <Out to={'https://tabelog.com/kr/' + ranks[city.id] + '/rank/'}>
                타베로그 지역 랭킹
                <ArrowUpRight />
              </Out>
            )}
            <Out to={mapSearch('restaurants in ' + city.en)}>
              Google 지도에서 최신 후기 보기
              <ArrowUpRight />
            </Out>
          </div>
          {category === '전체' && <LocalFood q={q} city={city} />}
        </>
      )}
    </div>
  )
}
export function GuideSheet({ tab, filter }: { tab: Guide; filter?: string }) {
  if (tab === 'flight') return <Flights />
  if (tab === 'transport') return <Transport />
  if (tab === 'season') return <Seasons />
  return <ListingSheet tab={tab} filter={filter} />
}
