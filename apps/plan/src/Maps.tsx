import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Heart,
  List,
  MapPin,
  Navigation,
  Plus,
  Route,
  Search,
} from 'lucide-react'
import { byKey, cityById, allPlaces, type Item } from './catalog'
import type { Category } from './data/types'
import { categories, mapSearch, visitOf, type Point, type Visit } from './core'
import { asQuery } from './itinerary'
import { Chip, Out, useApp, Blank } from './store'
import { PlaceRow, Thumb, Save, Query, matchPlace } from './places'
import { DayRail } from './Trips'
import './maps.css'

type Marker = { key: string; name: string; point: Point; item?: Item; visit?: Visit; n: number }
function Tiles({
  pins,
  route,
  choose,
  active,
}: {
  pins: Marker[]
  route: boolean
  choose: (k: string) => void
  active: string
}) {
  const box = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null)
  const selected = useRef(active)
  const markers = useRef(new Map<string, L.Marker>())
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!box.current) return
    const m = L.map(box.current, {
      zoomControl: false,
      scrollWheelZoom: false,
      attributionControl: false,
      worldCopyJump: true,
    }).setView([22.29, 114.17], 12)
    map.current = m
    L.control.zoom({ position: 'topright' }).addTo(m)
    L.control
      .attribution({
        prefix: '<a href="https://leafletjs.com/" target="_blank" rel="noopener">Leaflet</a>',
      })
      .addTo(m)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>',
      keepBuffer: 1,
    })
      .on('tileerror', () => setError(true))
      .on('tileload', () => setError(false))
      .addTo(m)
    const observer = new ResizeObserver(() => m.invalidateSize({ pan: false }))
    observer.observe(box.current)
    return () => {
      observer.disconnect()
      m.remove()
      map.current = null
    }
  }, [])
  useEffect(() => {
    const m = map.current
    if (!m) return
    const group = L.layerGroup().addTo(m)
    const points = pins.map((p) => L.latLng(p.point.lat, p.point.lng))
    if (route && points.length > 1)
      L.polyline(points, { weight: 4, dashArray: '6 8', color: '#2468f7', opacity: 0.94 }).addTo(group)
    const locations = L.layerGroup().addTo(group)
    const draw = () => {
      locations.clearLayers()
      const known = new Map<string, L.Marker>()
      const groups: { point: L.Point; indices: number[] }[] = []
      points.forEach((p, i) => {
        const pt = m.latLngToLayerPoint(p)
        const neighbor =
          !route && m.getZoom() < 18 ? groups.find((g) => g.point.distanceTo(pt) < 36) : null
        if (neighbor) neighbor.indices.push(i)
        else groups.push({ point: pt, indices: [i] })
      })
      for (const { indices } of groups) {
        const i = indices[0],
          pin = pins[i],
          many = indices.length > 1
        const el = document.createElement('span')
        el.textContent = many ? String(indices.length) : String(pin.n)
        const icon = L.divIcon({
          className: 'pin pin-' + (many ? 'bundle' : route ? 'route' : pin.item?.p.category),
          html: el,
          iconSize: [32, 40],
          iconAnchor: [16, 36],
        })
        const name = many ? '주변 ' + indices.length + '곳 확대' : pin.name
        const marker = L.marker(points[i], { icon, keyboard: true, title: name, alt: name }).addTo(
          locations,
        )
        const label = document.createElement('span')
        label.textContent = name
        marker.bindTooltip(label, { direction: 'top', offset: [0, -32] })
        marker.on('click', () => {
          if (many) {
            const bounds = L.latLngBounds(indices.map((j) => points[j]))
            m.setView(
              bounds.getCenter(),
              Math.min(18, Math.max(m.getZoom() + 1, m.getBoundsZoom(bounds, false, L.point(70, 70)))),
            )
          } else choose(pin.key)
        })
        indices.forEach((j) => known.set(pins[j].key, marker))
        if (indices.some((j) => pins[j].key === selected.current)) {
          marker.getElement()?.classList.add('pin-on')
          marker.setZIndexOffset(500)
        }
      }
      markers.current = known
    }
    if (points.length)
      m.fitBounds(L.latLngBounds(points), { padding: [38, 40], maxZoom: 15, animate: false })
    draw()
    m.on('zoomend', draw)
    return () => {
      m.off('zoomend', draw)
      m.removeLayer(group)
    }
  }, [pins, route, choose])
  useEffect(() => {
    selected.current = active
    const target = markers.current.get(active),
      m = map.current
    for (const marker of new Set(markers.current.values())) {
      marker.getElement()?.classList.toggle('pin-on', marker === target)
      marker.setZIndexOffset(marker === target ? 500 : 0)
    }
    if (target && m) {
      const pin = pins.find((p) => p.key === active)!
      if (target.getElement()?.classList.contains('pin-bundle'))
        m.setView([pin.point.lat, pin.point.lng], Math.min(18, Math.max(15, m.getZoom() + 1)))
      else m.panInside(target.getLatLng(), { padding: [45, 55] })
    }
  }, [active, pins])
  return (
    <div className="tiles">
      <div className="tile-inner" ref={box} role="region" aria-label="여행지 지도" />
      {error && <span className="map-alert">일부 지도 타일을 불러올 수 없어요.</span>}
    </div>
  )
}
export default function Maps({
  forTrip = false,
  embedded = false,
  filter,
}: {
  forTrip?: boolean
  embedded?: boolean
  filter?: Category
}) {
  const { city, trip, dayIndex, show, model, add } = useApp()
  const [section, setSection] = useState<string>(filter || '전체'),
    [active, setActive] = useState(''),
    [query, setQuery] = useState('')
  const [route, setRoute] = useState(forTrip)
  const day = route ? trip?.days[dayIndex] : undefined
  const pins = useMemo<Marker[]>(() => {
    if (day)
      return day.visits.flatMap((v, j) =>
        v.point
          ? [
              {
                key: v.id,
                name: v.name,
                point: v.point,
                visit: v,
                item: v.key ? byKey.get(v.key) : undefined,
                n: j + 1,
              },
            ]
          : [],
      )
    return allPlaces
      .filter(
        (x) =>
          x.c === city &&
          matchPlace(x, query) &&
          (section === '전체' ||
            (section === '저장' && model.saved.includes(x.key)) ||
            section === x.p.category),
      )
      .map((item, i) => ({ key: item.key, name: item.p.name, point: item.p, item, n: i + 1 }))
  }, [city, model.saved, query, section, day])
  const current = pins.find((p) => p.key === active) || pins[0]
  const item = current?.item
  return (
    <div className={embedded ? 'map-view in-sheet' : 'page map-view'}>
      {!embedded && (
        <div className="section-head">
          <button className="page-title" onClick={() => show({ kind: route ? 'switchTrip' : 'search' })}>
            <h1>{route ? trip?.name : city.name + ' 지도'}</h1>
            <ChevronDown />
          </button>
          {trip && (
            <button
              onClick={() => {
                setActive('')
                setRoute(!route)
              }}
            >
              {route ? '도시 보기' : '일정 보기'}
              <Route size={17} />
            </button>
          )}
        </div>
      )}
      {day && trip ? (
        <DayRail t={trip} />
      ) : (
        <div className="map-controls">
          <div className="chips">
            {Object.entries({ 전체: '전체', ...categories, 저장: '저장' }).map(([id, s]) => (
              <Chip
                key={id}
                active={section === id}
                click={() => {
                  setSection(id)
                  setActive('')
                }}
              >
                {s}
              </Chip>
            ))}
          </div>
          {!embedded && <Query value={query} change={setQuery} placeholder="지도에서 장소 찾기" />}
        </div>
      )}
      {pins.length ? (
        <div className="map-layout">
          <div className="map-main">
            <Tiles pins={pins} active={active} route={route} choose={setActive} />
            {current && (
              <div className="map-selection">
                {item ? (
                  <Thumb item={item} />
                ) : (
                  <span className="pale-icon">
                    <MapPin size={20} />
                  </span>
                )}
                <div className="grow">
                  <strong>
                    {current.n}. {current.name}
                  </strong>
                  <div className="map-links">
                    {item && (
                      <button onClick={() => show({ kind: 'detail', itemKey: item.key })}>
                        상세 정보
                        <ChevronRight size={14} />
                      </button>
                    )}
                    <Out
                      to={mapSearch(
                        current.visit ? asQuery(current.visit) : item!.p.local + ', ' + city.en,
                      )}
                    >
                      Google 지도
                      <ArrowUpRight size={14} />
                    </Out>
                  </div>
                </div>
                {!route && item ? (
                  <button
                    className="round"
                    aria-label="일정에 추가"
                    onClick={() => add(visitOf(item.c, item.p))}
                  >
                    <Plus size={18} />
                  </button>
                ) : (
                  <button
                    className="round"
                    aria-label="길찾기"
                    onClick={() => show({ kind: 'directions' })}
                  >
                    <Navigation size={18} />
                  </button>
                )}
              </div>
            )}
            <small>
              {route
                ? '점선은 방문 순서예요. 실제 길찾기는 Google 지도에서 확인하세요.'
                : '둥근 숫자를 누르면 주변 장소가 펼쳐져요. 정확한 위치는 Google 지도에서 확인하세요.'}{' '}
              {day && day.visits.length !== pins.length && '좌표 없는 장소는 표시하지 않아요.'}
            </small>
          </div>
          <div className="map-list">
            <h3>
              {day ? '방문 순서' : '지도에 표시된 곳'} {pins.length}
            </h3>
            {pins.map((p) => (
              <button
                className="map-choice"
                key={p.key}
                onClick={() => setActive(p.key)}
                aria-pressed={current?.key === p.key}
              >
                <b>{p.n}</b>
                <span className="grow">
                  {p.name}
                  <small>
                    {p.item
                      ? p.item.p.area + ' · ' + categories[p.item.p.category]
                      : cityById[p.visit!.city]?.name}
                  </small>
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
        </div>
      ) : (
        <Blank icon={<MapPin />} title="표시할 장소가 없어요">
          {day
            ? '좌표가 있는 장소를 일정에 추가하세요.'
            : '다른 조건을 선택하거나 검색어를 바꿔 보세요.'}
        </Blank>
      )}
    </div>
  )
}
