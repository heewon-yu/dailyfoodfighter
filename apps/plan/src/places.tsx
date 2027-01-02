import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Coins,
  ExternalLink,
  Heart,
  MapPin,
  MapPinned,
  Plus,
  Route,
  Search,
  Sun,
  Ticket,
  X,
  ArrowUpRight,
} from 'lucide-react'
import { allPlaces, byKey, cities, cityById, norm, searchCity, type Item } from './catalog'
import {
  categories,
  durationText,
  fx,
  keyFor,
  mapSearch,
  rateText,
  timeOfDay,
  unit,
  visitOf,
  fmt,
} from './core'
import type { Category, City, Place } from './data/types'
import { useApp, Out, cityImage, Blank, Chip, nights, unique, type Guide } from './store'
import { guides, Illustration } from './Icons'
import { buildPlan, defaults, visitWindows, type Style } from './itinerary'
import photos from './data/photos.json'
import reviews from './data/reviews.json'
import table from './data/tabelog.json'
const photoMap: Record<string, string> = photos
const clips: Record<string, { channel: string; id: string; title: string }> = reviews
const links: Record<string, string> = table
export const picture = (key: string) => (photoMap[key] ? cityImage(photoMap[key]) : '')
export const tagsFor = (item: Item) =>
  unique([
    ...item.p.tags,
    ...(clips[item.key] ? ['한국어 후기'] : []),
    ...(links[item.key] ? ['타베로그'] : []),
  ])
export const matchPlace = (item: Item, q: string) =>
  norm(
    [item.p.name, item.p.local, item.p.area, categories[item.p.category], ...tagsFor(item)].join(' '),
  ).includes(norm(q.replace('미슐랭', '미쉐린')))
export function Save({ item, plain = false }: { item: Item; plain?: boolean }) {
  const { toggle, model } = useApp()
  const on = model.saved.includes(item.key)
  return (
    <button
      type="button"
      className={'save' + (plain ? ' plain' : '') + (on ? ' on' : '')}
      aria-label={item.p.name + (on ? ' 저장 해제' : ' 저장')}
      aria-pressed={on}
      onClick={() => toggle(item.key)}
    >
      <Heart fill={on ? 'currentColor' : plain ? 'none' : '#17213335'} size={22} strokeWidth={2} />
    </button>
  )
}
export function Thumb({ item, hero = false }: { item: Item; hero?: boolean }) {
  const pic = picture(item.key)
  return pic ? (
    <img className={hero ? 'detail-hero' : 'thumb'} src={pic} alt="" loading="lazy" />
  ) : (
    <div className={'thumb icon-thumb ' + item.p.category}>
      <Illustration
        type={item.p.category === 'spot' || item.p.category === 'tour' ? 'see' : item.p.category}
      />
    </div>
  )
}
export function PlaceRow({
  item,
  choose,
  extra,
  full = false,
}: {
  item: Item
  choose?: (item: Item) => void
  extra?: React.ReactNode
  full?: boolean
}) {
  const { show } = useApp(),
    { c, p, key } = item
  return (
    <div className="place-row">
      <button
        type="button"
        className="row-main"
        onClick={() => (choose ? choose(item) : show({ kind: 'detail', itemKey: key }))}
      >
        <Thumb item={item} />
        <span className="grow">
          <strong>{p.name}</strong>
          <small>
            {full ? c.name + ' · ' : ''}
            {p.area} · {categories[p.category]}
            {p.category !== 'stay' ? ' · ' + durationText(p.minutes) : ''}
          </small>
          <span className="tags">
            {tagsFor(item)
              .slice(0, 3)
              .map((s) => (
                <span key={s}>{s}</span>
              ))}
          </span>
        </span>
      </button>
      {extra || <Save item={item} plain />}
    </div>
  )
}
function TravelCard({ item }: { item: Item }) {
  const { show } = useApp()
  return (
    <article className="travel-card">
      <button onClick={() => show({ kind: 'detail', itemKey: item.key })}>
        <span className="travel-pic">
          <img loading="lazy" alt="" src={picture(item.key)} />
        </span>
        <strong>{item.p.name}</strong>
        <small>
          {item.p.area} · {item.p.tags[0]}
        </small>
      </button>
      <Save item={item} />
    </article>
  )
}
export function Query({
  value,
  change,
  placeholder,
  focus = false,
}: {
  value: string
  change: (q: string) => void
  placeholder: string
  focus?: boolean
}) {
  return (
    <div className="query">
      <Search size={20} />
      <input
        type="search"
        placeholder={placeholder}
        aria-label={placeholder}
        value={value}
        autoFocus={focus}
        onChange={(e) => change(e.target.value)}
      />
      {value && (
        <button type="button" aria-label="검색어 지우기" onClick={() => change('')}>
          <X size={18} />
        </button>
      )}
    </div>
  )
}
function Hero() {
  const { model, city, selectCity, show, live } = useApp()
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000)
    return () => clearInterval(t)
  }, [])
  const c = city.currency,
    scale = unit(c),
    r = fx(c, live.quote.rates, model.manual)
  const index = cities.indexOf(city)
  const move = (d: number) => selectCity(cities[(index + d + cities.length) % cities.length].id)
  return (
    <section className="hero" aria-label={city.name + ' 여행'}>
      <img key={city.id} src={cityImage(city.id)} fetchPriority="high" alt={city.name + ' 풍경'} />
      <div className="hero-info">
        <div className="hero-title">
          <h1>
            <button onClick={() => show({ kind: 'search' })} aria-label={city.name + ' 여행지 변경'}>
              {city.name}
              <ChevronDown size={32} strokeWidth={2.4} />
            </button>
          </h1>
          <span lang="en">{city.en}</span>
        </div>
        <div className="hero-meta">
          <span>
            <Clock3 size={17} />
            현지 {timeOfDay(city, now)}
          </span>
          <i />
          <button onClick={() => show({ kind: 'browse', tab: 'exchange' })}>
            <Coins size={18} />
            {fmt(scale)} {c} ≈ {rateText(r * scale)}원
          </button>
        </div>
        <button className="hero-cta" onClick={() => show({ kind: 'create' })}>
          <CalendarPlus size={19} strokeWidth={2.3} />
          일정 만들기
        </button>
      </div>
      <div className="hero-controls">
        <button onClick={() => move(-1)} aria-label="이전 도시">
          <ChevronLeft />
        </button>
        <button onClick={() => move(1)} aria-label="다음 도시">
          <ChevronRight />
        </button>
      </div>
    </section>
  )
}
function Course({
  city,
  style,
  count,
  label,
}: {
  city: City
  style: Style
  count: number
  label: string
}) {
  const { show } = useApp()
  const plan = useMemo(() => buildPlan({ ...defaults(city.id, count), style }), [city, style, count])
  const samples = plan.days
    .map(
      (d) =>
        d.visits.find(
          (v) => byKey.get(v.key || '')?.p.category === (style === 'food' ? 'food' : 'spot'),
        ) || d.visits[0],
    )
    .filter(Boolean)
  return (
    <button className="sample" onClick={() => show({ kind: 'create', style, days: count })}>
      <div className="row">
        <span className="pale-icon">
          <Route size={20} />
        </span>
        <span className="eyebrow">{nights(count)}</span>
        <ChevronRight className="right" size={19} />
      </div>
      <strong>{label}</strong>
      <span className="course-track">
        {samples.slice(0, 3).map((v, i) => (
          <span key={v.id}>
            {i > 0 && <ChevronRight size={13} />}
            {v.name}
          </span>
        ))}
      </span>
    </button>
  )
}
export function Home() {
  const { city, show, trip, go } = useApp()
  const priorities: Record<string, string[]> = {
    'hong-kong': ['tram', 'sail', 'ngong', 'chilin'],
    macau: ['paul', 'paris', 'senado', 'taipa'],
    tokyo: ['sensoji', 'shibuya-crossing', 'skytree', 'gyoen'],
    bangkok: ['grand-palace', 'wat-arun', 'yaowarat', 'river-boat'],
    'da-nang': ['ba-na-hills', 'my-khe', 'dragon-bridge', 'marble-mountains'],
  }
  const set = priorities[city.id] || []
  const featured = allPlaces
    .filter((item) => item.c === city && ['spot', 'tour'].includes(item.p.category) && picture(item.key))
    .sort(
      (a, b) =>
        (set.includes(a.p.id) ? set.indexOf(a.p.id) : 100) -
        (set.includes(b.p.id) ? set.indexOf(b.p.id) : 100),
    )
    .slice(0, 4)
  return (
    <div className="home">
      <Hero />
      <section className="quick" aria-label="여행 정보">
        {(Object.keys(guides) as Guide[]).map((tab) => (
          <button key={tab} onClick={() => show({ kind: 'browse', tab })}>
            <Illustration type={tab} />
            {guides[tab]}
          </button>
        ))}
      </section>
      {trip?.cities.includes(city.id) && (
        <button className="continue" onClick={() => go('trips')}>
          <CalendarPlus size={19} />
          <span>{trip.name}</span> 이어서 보기
          <ChevronRight size={17} />
        </button>
      )}
      <section className="block featured">
        <div className="section-head">
          <h2>{city.name}에서 꼭 가볼 곳</h2>
          <button onClick={() => show({ kind: 'browse', tab: 'see' })}>
            전체 보기
            <ChevronRight size={17} />
          </button>
        </div>
        <div className="cards">
          {featured.map((item) => (
            <TravelCard key={item.key} item={item} />
          ))}
        </div>
      </section>
      <section className="block">
        <div className="section-head">
          <h2>이렇게 다녀와 보세요</h2>
          <button onClick={() => show({ kind: 'create' })}>
            맞춤 일정
            <ChevronRight size={17} />
          </button>
        </div>
        <div className="course-grid">
          <Course city={city} style="balanced" count={3} label={'처음 만나는 ' + city.name} />
          <Course city={city} style="food" count={2} label="현지 맛집 따라 걷기" />
          <Course city={city} style="sights" count={4} label="명소와 투어를 한 번에" />
        </div>
      </section>
      <section className="block">
        <div className="section-head">
          <h2>다음 여행지 찾기</h2>
          <button onClick={() => show({ kind: 'search' })}>
            모든 도시
            <ChevronRight size={17} />
          </button>
        </div>
        <CityTiles
          list={['hong-kong', 'macau', 'tokyo', 'osaka', 'bangkok', 'da-nang', 'phuket']
            .filter((id) => id !== city.id)
            .slice(0, 6)
            .map((k) => cityById[k])}
        />
      </section>
    </div>
  )
}
export function CityTiles({ list, choose }: { list: City[]; choose?: (c: City) => void }) {
  const { selectCity, city } = useApp()
  return (
    <div className="city-tiles">
      {list.map((c) => (
        <button
          type="button"
          key={c.id}
          onClick={() => (choose ? choose(c) : selectCity(c.id))}
          aria-pressed={c === city}
        >
          <img loading="lazy" src={cityImage(c.id, true)} alt="" />
          <strong>{c.name}</strong>
          {c === city && (
            <span className="check">
              <Check size={14} strokeWidth={3} />
            </span>
          )}
        </button>
      ))}
    </div>
  )
}
export function SearchSheet() {
  const { selectCity } = useApp(),
    [q, setQ] = useState(''),
    [country, setCountry] = useState('전체')
  const hits = cities.filter(
    (c) =>
      (country === '전체' ||
        (country === '홍콩·마카오' ? ['홍콩', '마카오'].includes(c.name) : c.country === country)) &&
      searchCity(c, q),
  )
  const items = q.trim() ? allPlaces.filter((item) => matchPlace(item, q)) : []
  return (
    <div className="pad stack">
      <Query
        value={q}
        change={(v) => {
          setQ(v)
          setCountry('전체')
        }}
        placeholder="도시, 국가, 공항 코드 또는 장소 검색"
        focus
      />
      {!q && (
        <div className="chips">
          {['전체', '홍콩·마카오', '일본', '태국', '베트남'].map((s) => (
            <Chip key={s} active={s === country} click={() => setCountry(s)}>
              {s}
            </Chip>
          ))}
        </div>
      )}
      {hits.length > 0 && <CityTiles list={hits} choose={(c) => selectCity(c.id)} />}
      {items.length > 0 && (
        <div>
          <h3>장소 {items.length}</h3>
          {items.map((item) => (
            <PlaceRow key={item.key} item={item} full />
          ))}
        </div>
      )}
      {!hits.length && !items.length && (
        <Blank title="검색 결과가 없어요" icon={<Search />}>
          도시 이름이나 다른 키워드로 찾아보세요.
        </Blank>
      )}
    </div>
  )
}
export function PlaceDetail({ itemKey }: { itemKey: string }) {
  const { show, add, city, selectCity } = useApp()
  const item = byKey.get(itemKey)!
  const { c, p } = item,
    clip = clips[itemKey]
  const window = visitWindows[item.key]
  const query = p.local + ', ' + c.en
  return (
    <>
      <div className="pad stack">
        {picture(itemKey) && <Thumb item={item} hero />}
        <div className="row">
          <div className="grow">
            <div className="sub">
              {c.name} · {p.area} · {categories[p.category]}
            </div>
            <h2>{p.name}</h2>
            <small>{p.local}</small>
          </div>
          <Save item={item} plain />
        </div>
        <div className="tags">
          {tagsFor(item).map((x) => (
            <span key={x}>{x}</span>
          ))}
        </div>
        <p>{p.note}</p>
        {window && (
          <div className="hint">
            {window.tip}{' '}
            {window.link && (
              <Out to={window.link}>
                운영 안내 <ExternalLink size={14} />
              </Out>
            )}
          </div>
        )}
        {p.category !== 'stay' && (
          <div className="meta">
            <Clock3 size={17} />
            추천 {durationText(p.minutes)}
            <span>·</span>
            {p.period === 'night' ? '저녁에 추천' : p.period === 'day' ? '낮에 추천' : '낮·저녁'}
          </div>
        )}
        <div className="link-list">
          <Out to={mapSearch(query)}>
            <MapPin size={18} />
            Google 지도에서 위치와 후기 보기
            <ArrowUpRight />
          </Out>
          {p.source && (
            <Out to={p.source[1]}>
              {p.source[0]}
              <ExternalLink />
            </Out>
          )}
          {links[itemKey] && (
            <Out to={links[itemKey]}>
              타베로그에서 메뉴와 평가 보기
              <ArrowUpRight />
            </Out>
          )}
          {clip && (
            <Out to={'https://www.youtube.com/watch?v=' + clip.id}>
              한국어 후기 · {clip.channel}
              <ArrowUpRight />
            </Out>
          )}
          {c !== city && (
            <button onClick={() => selectCity(c.id)}>
              {c.name} 여행 정보 보기
              <ChevronRight />
            </button>
          )}
        </div>
      </div>
      <div className="actions">
        {p.category === 'stay' && (
          <button
            className="outline"
            onClick={() => show({ kind: 'create', cities: [c.id], must: [itemKey] })}
          >
            숙소로 일정 만들기
          </button>
        )}
        <button className="primary" onClick={() => add(visitOf(c, p))}>
          <Plus size={18} />
          일정에 추가
        </button>
      </div>
    </>
  )
}
export function Saved() {
  const { model, go, show } = useApp()
  const [cid, setCid] = useState(''),
    [type, setType] = useState('')
  const items = model.saved.map((k) => byKey.get(k)).filter((s): s is Item => !!s)
  const available = unique(items.map((x) => x.c.id))
  const selected = available.includes(cid) ? cid : ''
  const shown = items.filter(
    (x) => (!selected || x.c.id === selected) && (!type || type === x.p.category),
  )
  return (
    <div className="narrow page">
      <div className="section-head">
        <h1>
          저장한 장소 <em>{items.length}</em>
        </h1>
        {!!shown.length && (
          <button
            onClick={() =>
              show({
                kind: 'create',
                cities: unique(shown.map((x) => x.c.id)),
                must: shown.map((x) => x.key),
              })
            }
          >
            일정 만들기
            <ArrowRight size={17} />
          </button>
        )}
      </div>
      {items.length ? (
        <>
          <div className="row">
            <select aria-label="도시별 보기" value={selected} onChange={(e) => setCid(e.target.value)}>
              <option value="">모든 도시</option>
              {available.map((id) => (
                <option key={id} value={id}>
                  {cityById[id].name}
                </option>
              ))}
            </select>
            <select aria-label="종류별 보기" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">모든 종류</option>
              {Object.entries(categories).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            {shown.map((item) => (
              <PlaceRow item={item} key={item.key} full />
            ))}
            {!shown.length && <p className="hint">조건에 맞는 장소가 없어요.</p>}
          </div>
        </>
      ) : (
        <Blank
          title="마음에 드는 곳을 모아 보세요"
          icon={<Heart />}
          action={
            <button className="primary" onClick={() => go('home')}>
              여행지 둘러보기
            </button>
          }
        >
          하트를 누른 장소로 나만의 코스를 만들 수 있어요.
        </Blank>
      )}
    </div>
  )
}
