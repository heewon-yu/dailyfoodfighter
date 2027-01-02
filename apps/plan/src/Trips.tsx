import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  BusFront,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Footprints,
  GripVertical,
  Heart,
  Info,
  ListChecks,
  LockKeyhole,
  Map as MapIcon,
  MapPin,
  MoreHorizontal,
  Navigation,
  Pencil,
  Plus,
  Route,
  Send,
  Share2,
  Sparkles,
  Trash2,
  Wallet,
  X,
} from 'lucide-react'
import { allPlaces, byKey, cities, cityById, cityLabel, type Item } from './catalog'
import {
  addDays,
  clockLabel,
  dateLabel,
  directions,
  distanceText,
  download,
  durationText,
  fmt,
  id,
  isDate,
  mapSearch,
  newDay,
  numberValue,
  segments,
  timetable,
  toMinutes,
  totalSpent,
  tripEnd,
  visitOf,
  won,
  type Day,
  type Edge,
  type TravelMode,
  type Trip,
  type Visit,
} from './core'
import { finishOf, getEdges, minutesTotal, modes, orderStops } from './routing'
import { asQuery, legMode, roadFor, scheduleText, available } from './itinerary'
import { ModePicker, BudgetInput, TravelMembers, people } from './Create'
import { PlaceRow, Thumb, Query, matchPlace } from './places'
import {
  useApp,
  nights,
  Out,
  Field,
  Chip,
  Segmented,
  Blank,
  unique,
  cityImage,
  type Sheet,
} from './store'

export function withDay(t: Trip, i: number, d: Day) {
  return { ...t, days: t.days.map((day, j) => (j === i ? d : day)) }
}
const activeCity = (t: Trip, i: number) => t.days[i].city || t.days[i].visits[0]?.city || t.cities[0]
function rearrange(day: Day, visits: Visit[]): Day {
  return {
    ...day,
    visits: visits.map((v, i) => {
      const prev = day.visits.findIndex((s) => s.id === v.id)
      return v.legMinutes !== undefined && (prev <= 0 || day.visits[prev - 1]?.id !== visits[i - 1]?.id)
        ? { ...v, legMinutes: undefined }
        : v
    }),
    route: undefined,
  }
}
function TripSummary({ trip: t }: { trip: Trip }) {
  const { show, go } = useApp(),
    count = t.checklist.filter((x) => x.done).length
  return (
    <div className="trip-summary">
      <div className="row trip-name">
        <div className="grow">
          <button className="page-title" onClick={() => show({ kind: 'switchTrip' })}>
            <h1>{t.name}</h1>
            <ChevronDown />
          </button>
          <p>
            {dateLabel(t.start, true)} – {dateLabel(tripEnd(t))} · {nights(t.days.length)}
          </p>
        </div>
        <button className="icon-btn" aria-label="일정 공유" onClick={() => show({ kind: 'export' })}>
          <Share2 />
        </button>
        <button className="icon-btn" aria-label="여행 설정" onClick={() => show({ kind: 'tripEdit' })}>
          <MoreHorizontal />
        </button>
      </div>
      <div className="trip-tools">
        <button onClick={() => show({ kind: 'checklist' })}>
          <ListChecks />
          준비물{' '}
          <span>
            {count}/{t.checklist.length}
          </span>
        </button>
        <button onClick={() => go('budget')}>
          <Wallet />
          가계부 <span>{won(totalSpent(t.expenses))}</span>
        </button>
        <button onClick={() => show({ kind: 'create' })}>
          <Plus />새 여행
        </button>
      </div>
    </div>
  )
}
export function DayRail({ t }: { t: Trip }) {
  const { dayIndex, setDay } = useApp()
  const rail = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = rail.current?.children[dayIndex] as HTMLElement | undefined
    if (el && rail.current) {
      const left = el.offsetLeft
      if (
        left < rail.current.scrollLeft ||
        left + el.offsetWidth > rail.current.scrollLeft + rail.current.clientWidth
      )
        rail.current.scrollLeft = left - 8
    }
  }, [dayIndex])
  return (
    <div className="day-rail" ref={rail}>
      {t.days.map((d, i) => (
        <button key={d.id} aria-pressed={dayIndex === i} onClick={() => setDay(i)}>
          <strong>{i + 1}일차</strong>
          <small>{dateLabel(addDays(t.start, i))}</small>
        </button>
      ))}
    </div>
  )
}
function TransportLeg({ a, b, edge, mode }: { a: Visit; b: Visit; edge: Edge; mode: TravelMode }) {
  return (
    <div className="leg">
      <Out to={directions([asQuery(a), asQuery(b)], legMode(mode, edge))} className="leg-link">
        {edge.via.startsWith('도보') ? <Footprints size={15} /> : <BusFront size={15} />}
        <span>
          {edge.via} · {edge.source === 'personal' ? '' : '약 '}
          {durationText(edge.min)}
          {edge.source === 'osrm' ? ' · ' + distanceText(edge.km) : ''}
        </span>
        <ArrowUpRight size={14} />
      </Out>
    </div>
  )
}
function DayTimeline({ t, d, i }: { t: Trip; d: Day; i: number }) {
  const { show, update, notify } = useApp()
  const mode = d.mode || 'transit',
    edges = getEdges(d),
    times = timetable(d, edges),
    minutes = minutesTotal(edges),
    finish = finishOf(d)
  const move = (pos: number, delta: number) => {
    const list = [...d.visits],
      to = pos + delta
    if (to < 0 || to >= list.length) return
    if (list[pos].pinned || list[to].pinned || list[pos].time || list[to].time)
      return notify('고정된 장소의 편집 화면에서 시간이나 순서 고정을 해제해 주세요.')
    list.splice(to, 0, ...list.splice(pos, 1))
    update(withDay(t, i, rearrange(d, list)))
  }
  return (
    <div className="timeline">
      <div className="day-heading">
        <div className="grow">
          <h2>
            {i + 1}일차 · {cityById[activeCity(t, i)].name}
          </h2>
          <small>
            {d.start} 시작{d.visits.length ? ' · ' + clockLabel(finish) + ' 종료 예상' : ''}
          </small>
        </div>
        <button className="outline sm" onClick={() => show({ kind: 'dayEdit' })}>
          <Pencil size={14} />
          하루 설정
        </button>
      </div>
      {d.note && <p className="day-note">{d.note}</p>}
      {d.visits.length > 0 && (
        <>
          <div className="timeline-options">
            <button onClick={() => show({ kind: 'guidance' })}>
              <Info size={15} />
              {modes[mode]} · 이동 약 {durationText(minutes)}
            </button>
            <button
              className="textlink"
              disabled={d.visits.length < 2}
              onClick={() => show({ kind: 'optimize' })}
            >
              <Route size={17} />
              동선 최적화
            </button>
          </div>
          {d.until && finish > toMinutes(d.until) && (
            <p className="warn">예상 종료가 {d.until}을 넘어요. 방문 시간이나 장소 수를 조정하세요.</p>
          )}
          {d.visits.map((v, j) => {
            const item = v.key ? byKey.get(v.key) : undefined,
              row = times[j],
              prev = times[j - 1]
            const wait = prev ? row.start - prev.end - row.buffer : row.start - toMinutes(d.start)
            return (
              <div className="stop" key={v.id}>
                {j > 0 && <TransportLeg a={d.visits[j - 1]} b={v} edge={edges[j - 1]} mode={mode} />}
                {wait > 15 && <div className="gap-label">자유 시간 {durationText(wait)}</div>}
                <div className="stop-row">
                  <div className="stop-when">
                    <b>{clockLabel(row.start)}</b>
                    <span>{j + 1}</span>
                  </div>
                  <div className="stop-card">
                    <button className="row-main" onClick={() => show({ kind: 'visit', id: v.id })}>
                      {item ? (
                        <Thumb item={item} />
                      ) : (
                        <span className="thumb custom">
                          <MapPin />
                        </span>
                      )}
                      <span className="grow">
                        <strong>
                          {v.name}
                          {(v.pinned || v.time) && <LockKeyhole size={14} />}
                        </strong>
                        <small>
                          {item ? item.p.area + ' · ' : ''}
                          {v.duration ? durationText(v.duration) + ' 머무름' : '이동 지점'}
                          {v.time ? ' · 시간 고정' : ''}
                        </small>
                      </span>
                    </button>
                    <div className="move-pair">
                      <button disabled={!j} aria-label={v.name + ' 위로'} onClick={() => move(j, -1)}>
                        <ArrowUp size={16} />
                      </button>
                      <button
                        disabled={j === d.visits.length - 1}
                        aria-label={v.name + ' 아래로'}
                        onClick={() => move(j, 1)}
                      >
                        <ArrowDown size={16} />
                      </button>
                    </div>
                  </div>
                </div>
                {v.note && <div className="stop-note">{v.note}</div>}
                {v.key && !available(v.key, addDays(t.start, i)) && (
                  <div className="stop-note warn">
                    평소 운영 요일과 달라요. 방문 가능 여부를 확인하세요.
                  </div>
                )}
                {row.conflict && (
                  <div className="stop-note warn">앞 일정과 이동 시간을 고려하면 도착이 늦어요.</div>
                )}
              </div>
            )
          })}
        </>
      )}
      <button className="outline wide add-stop" onClick={() => show({ kind: 'visits' })}>
        <Plus size={17} />
        장소 추가
      </button>
      {d.visits.length > 0 && (
        <div className="stack-sm">
          <button className="plain-link" onClick={() => show({ kind: 'directions' })}>
            <Navigation size={17} />
            Google 지도 길찾기
            <ChevronRight size={16} />
          </button>
          <small>시각과 경로는 계획용 추정치예요. 각 이동 구간을 눌러 실제 경로를 확인하세요.</small>
          {edges.some((e) => e.source === 'osrm') && <Credits />}
        </div>
      )}
    </div>
  )
}
function Credits() {
  return (
    <small>
      <Out to="https://routing.openstreetmap.de/">OSRM</Out> ·{' '}
      <Out to="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</Out> ·{' '}
      <Out to="https://www.openstreetmap.org/fixthemap">지도 수정</Out>
    </small>
  )
}
function AllDays({ t }: { t: Trip }) {
  const { dayIndex, setDay, show } = useApp()
  return (
    <aside className="panel stack-sm trip-overview">
      <div className="section-head">
        <h3>전체 일정</h3>
        <button onClick={() => show({ kind: 'tripMap' })}>
          <MapIcon size={16} /> 지도 보기
        </button>
      </div>
      {t.days.map((d, i) => (
        <button
          className="day-row"
          key={d.id}
          onClick={() => {
            setDay(i)
            document.getElementById('day-select')?.scrollIntoView({ block: 'start' })
          }}
          aria-pressed={i === dayIndex}
        >
          <div className="row">
            <b>
              {i + 1}일차 · {cityById[activeCity(t, i)].name}
            </b>
            <small>{d.visits.length}곳</small>
          </div>
          <span>{d.visits.map((v) => v.name).join(' → ') || '자유 일정'}</span>
        </button>
      ))}
    </aside>
  )
}
export function Trips() {
  const { trip: t, dayIndex: i, show } = useApp()
  if (!t)
    return (
      <div className="narrow page">
        <div className="section-head">
          <h1>내 여행</h1>
        </div>
        <Blank
          icon={<CalendarDays />}
          title="몇 박 며칠 떠나세요?"
          action={
            <button className="primary" onClick={() => show({ kind: 'create' })}>
              <Sparkles size={18} />
              일정 만들기
            </button>
          }
        >
          도시와 기간을 고르면 머무를 시간과 이동수단에 맞춰
          <br />
          하루씩 코스를 짜 드려요.
        </Blank>
      </div>
    )
  return (
    <div className="page">
      <TripSummary trip={t} />
      <div className="trip-layout">
        <div id="day-select">
          <DayRail t={t} />
          <button className="outline wide mobile-map" onClick={() => show({ kind: 'tripMap' })}>
            <MapIcon size={17} />
            일정 지도 보기
          </button>
          <DayTimeline t={t} d={t.days[i]} i={i} />
        </div>
        <AllDays t={t} />
      </div>
    </div>
  )
}
function TripsList() {
  const { model, selectTrip, page, show } = useApp()
  return (
    <div className="pad stack">
      <div>
        {model.trips.map((t) => (
          <button
            className="trip-row row"
            key={t.id}
            onClick={() => selectTrip(t, page === 'budget' ? 'budget' : 'trips')}
          >
            <img alt="" className="thumb" src={cityImage(t.cities[0], true)} />
            <div className="grow">
              <strong>{t.name}</strong>
              <small>
                {dateLabel(t.start, true)} · {nights(t.days.length)}
              </small>
            </div>
            {t.id === model.active ? <Check size={19} /> : <ChevronRight size={19} />}
          </button>
        ))}
      </div>
      <button className="primary" onClick={() => show({ kind: 'create' })}>
        <Plus size={19} />새 여행 만들기
      </button>
    </div>
  )
}
function Checklist({ t }: { t: Trip }) {
  const { update } = useApp()
  const [text, setText] = useState('')
  return (
    <div className="pad stack">
      <h3>
        {t.checklist.filter((x) => x.done).length} / {t.checklist.length} 완료
      </h3>
      <div>
        {t.checklist.map((x) => (
          <div key={x.id} className="todo-row">
            <label>
              <input
                type="checkbox"
                checked={x.done}
                onChange={() =>
                  update({
                    ...t,
                    checklist: t.checklist.map((c) => (c === x ? { ...x, done: !x.done } : c)),
                  })
                }
              />
              <span>{x.title}</span>
            </label>
            <button
              className="icon-btn"
              aria-label={x.title + ' 삭제'}
              onClick={() => update({ ...t, checklist: t.checklist.filter((c) => c !== x) })}
            >
              <X size={17} />
            </button>
          </div>
        ))}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          if (!text.trim() || t.checklist.length >= 500) return
          update({ ...t, checklist: [...t.checklist, { id: id(), title: text.trim(), done: false }] })
          setText('')
        }}
      >
        <input
          placeholder="준비물 추가"
          aria-label="준비물 추가"
          value={text}
          maxLength={130}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="primary sm" disabled={!text.trim()}>
          추가
        </button>
      </form>
    </div>
  )
}
function Share({ t }: { t: Trip }) {
  const { notify } = useApp()
  const text = scheduleText(t.name, t.start, t.days)
  return (
    <div className="pad stack">
      <small>일정과 메모만 포함돼요. 공유하기 전에 개인 정보가 없는지 확인하세요.</small>
      <textarea
        rows={14}
        value={text}
        aria-label="공유할 일정"
        readOnly
        onFocus={(e) => e.target.select()}
      />
      <div className="row stretch">
        <button
          className="outline"
          onClick={() => download(t.name + '-일정.txt', text, 'text/plain;charset=utf-8')}
        >
          <Download size={16} />
          저장
        </button>
        <button
          className="primary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text)
              notify('일정을 복사했어요.')
            } catch {
              notify('일정 내용을 길게 눌러 복사해 주세요.')
            }
          }}
        >
          <Copy size={16} />
          복사
        </button>
      </div>
      {typeof navigator.share === 'function' && (
        <button
          className="outline"
          onClick={() => void navigator.share({ title: t.name, text }).catch(() => {})}
        >
          <Share2 size={17} />
          공유하기
        </button>
      )}
    </div>
  )
}
function EditTrip({ t }: { t: Trip }) {
  const { dayIndex, update, setDay, notify, back, show } = useApp()
  const [name, setName] = useState(t.name),
    [budget, setBudget] = useState(String(t.budget || '')),
    [start, setStart] = useState(t.start),
    [party, setParty] = useState(t.members.join(', ')),
    [length, setLength] = useState(t.days.length)
  const members = people(party)
  const [confirm, setConfirm] = useState(false)
  const lost = t.days.slice(length).filter((d) => d.visits.length || d.note).length
  const save = () => {
    if (!name.trim() || !isDate(start) || !isDate(addDays(start, length - 1)))
      return notify('여행 이름과 날짜를 확인해 주세요.')
    if (!members.length || members.length > 40 || members.some((s) => s.length > 60))
      return notify('동행 이름은 1~40명, 한 사람당 60자까지 적어 주세요.')
    const missing = t.members.filter(
      (p) => !members.includes(p) && t.expenses.some((e) => e.payer === p || e.split.includes(p)),
    )
    if (missing.length) return notify('지출 내역에 있는 이름을 유지해 주세요. ' + missing.join(', '))
    if (lost && !confirm) {
      setConfirm(true)
      return
    }
    const days = t.days.slice(0, length)
    while (days.length < length)
      days.push({
        ...newDay(),
        city: activeCity(t, t.days.length - 1),
        mode: t.days.at(-1)?.mode || 'transit',
      })
    update({ ...t, name: name.trim(), start, days, members, budget: numberValue(budget) })
    setDay(Math.min(dayIndex, length - 1))
    back()
    notify('여행 설정을 저장했어요.')
  }
  return (
    <div className="pad stack">
      <Field label="여행 이름">
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="fields">
        <Field label="출발일">
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field label="여행 기간">
          <select
            value={length}
            onChange={(e) => {
              setLength(+e.target.value)
              setConfirm(false)
            }}
          >
            {Array.from({ length: 60 }, (_, i) => (
              <option value={i + 1} key={i}>
                {nights(i + 1)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {isDate(start) && (
        <small>귀국일 {dateLabel(addDays(start, length - 1), true)} · 기존 지출 날짜는 유지해요.</small>
      )}
      {!!lost && <p className="warn">기간을 줄이면 마지막 {lost}일의 일정과 메모가 삭제됩니다.</p>}
      <BudgetInput raw={budget} change={setBudget} />
      <TravelMembers raw={party} change={setParty} />
      <button className="primary" onClick={save}>
        {lost && confirm ? '마지막 일정 삭제하고 저장' : '설정 저장'}
      </button>
      <button className="danger-link" onClick={() => show({ kind: 'removeTrip' })}>
        <Trash2 size={16} />
        여행 삭제
      </button>
    </div>
  )
}
function RemoveTrip({ t }: { t: Trip }) {
  const { model, patch, setDay, back, go, notify } = useApp()
  return (
    <div className="pad stack">
      <h3>‘{t.name}’을 삭제할까요?</h3>
      <p>일정, 준비물, 지출 {t.expenses.length}건을 모두 지워요. 삭제한 여행은 되돌릴 수 없어요.</p>
      <div className="row stretch">
        <button className="outline" onClick={back}>
          취소
        </button>
        <button
          className="danger-btn"
          onClick={() => {
            const trips = model.trips.filter((x) => x.id !== t.id)
            patch({ trips, active: trips[0]?.id || '' })
            setDay(0)
            go('trips')
            notify('여행을 삭제했어요.')
          }}
        >
          여행 삭제
        </button>
      </div>
    </div>
  )
}
function DayEdit({ t, i }: { t: Trip; i: number }) {
  const { update, back, notify } = useApp()
  const d = t.days[i]
  const [city, setCity] = useState(activeCity(t, i)),
    [start, setStart] = useState(d.start),
    [until, setUntil] = useState(d.until || ''),
    [mode, setMode] = useState<TravelMode>(d.mode || 'transit'),
    [note, setNote] = useState(d.note)
  const save = () => {
    if (!start || (until && until <= start))
      return notify('종료 시간은 시작 시간보다 늦게 설정해 주세요.')
    const next = {
      ...d,
      city,
      start,
      until: until || undefined,
      mode,
      note: note.trim(),
      route: mode === d.mode ? d.route : undefined,
    }
    const trip = withDay(t, i, next)
    update({ ...trip, cities: unique([...t.cities, city]) })
    back()
    notify('하루 일정을 수정했어요.')
  }
  return (
    <div className="pad stack">
      <h3>
        {i + 1}일차 · {dateLabel(addDays(t.start, i))}
      </h3>
      <Field label="기준 도시" hint="이미 추가한 장소는 그대로 유지해요.">
        <select value={city} onChange={(e) => setCity(e.target.value)}>
          {cities.map((c) => (
            <option value={c.id} key={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="fields">
        <Field label="시작">
          <input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field label="마칠 시간">
          <input type="time" value={until} onChange={(e) => setUntil(e.target.value)} />
        </Field>
      </div>
      <ModePicker value={mode} change={setMode} />
      <Field label="메모">
        <textarea
          maxLength={3500}
          rows={4}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="공항 도착 시각, 예약 번호 등"
        />
      </Field>
      <button onClick={save} className="primary">
        저장하기
      </button>
    </div>
  )
}
function AddVisit({ t, i, v }: { t: Trip; i: number; v: Visit }) {
  const { model, selectTrip, notify } = useApp()
  const [which, setWhich] = useState(t)
  const [day, setDay] = useState(
    t.days[i].city === v.city
      ? i
      : Math.max(
          0,
          t.days.findIndex((d) => d.city === v.city),
        ),
  )
  const [time, setTime] = useState('')
  const d = which.days[day]
  const save = () => {
    if (d.visits.length >= 100) return notify('하루에는 최대 100곳까지 추가할 수 있어요.')
    const index = d.visits.at(-1)?.note === '숙소 복귀' ? d.visits.length - 1 : d.visits.length
    const visits = [...d.visits]
    visits.splice(index, 0, { ...v, time })
    const next = withDay(which, day, rearrange(d, visits))
    selectTrip({ ...next, cities: unique([...next.cities, v.city]) }, 'trips', day)
    notify(day + 1 + '일차에 추가했어요.')
  }
  return (
    <div className="pad stack">
      <h3>{v.name}</h3>
      <Field label="여행">
        <select
          value={which.id}
          onChange={(e) => {
            setWhich(model.trips.find((x) => x.id === e.target.value)!)
            setDay(0)
          }}
        >
          {model.trips.map((trip) => (
            <option value={trip.id} key={trip.id}>
              {trip.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="방문할 날짜">
        <select value={day} onChange={(e) => setDay(+e.target.value)}>
          {which.days.map((d, k) => (
            <option key={d.id} value={k}>
              {k + 1}일차 · {dateLabel(addDays(which.start, k))} · {cityById[activeCity(which, k)].name}
            </option>
          ))}
        </select>
      </Field>
      {activeCity(which, day) !== v.city && (
        <p className="warn">다른 도시의 장소예요. 도시 간 이동 시간을 확인하세요.</p>
      )}
      <Field label="예약 시간" hint="비워 두면 앞 일정에 맞춰 시간을 계산해요.">
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
      </Field>
      <button className="primary" onClick={save}>
        {day + 1}일차에 추가
      </button>
    </div>
  )
}
function Picker({ t, i }: { t: Trip; i: number }) {
  const { model, show } = useApp()
  const [q, setQ] = useState(''),
    [city, setCity] = useState(activeCity(t, i)),
    [filter, setFilter] = useState('전체')
  const list = allPlaces.filter(
    (x) =>
      x.c.id === city &&
      matchPlace(x, q) &&
      (filter === '전체' ||
        (filter === '저장' && model.saved.includes(x.key)) ||
        filter === x.p.category),
  )
  return (
    <div className="pad stack">
      <div className="row">
        <select aria-label="도시 선택" value={city} onChange={(e) => setCity(e.target.value)}>
          {cities.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <button
          className="outline sm"
          onClick={() =>
            show({
              kind: 'visit',
              draft: {
                id: id(),
                city,
                name: q,
                local: '',
                time: '',
                duration: 60,
                note: '',
                pinned: false,
              },
            })
          }
        >
          <Plus size={16} />
          직접 추가
        </button>
      </div>
      <Query value={q} change={setQ} placeholder="원하는 장소를 검색해 보세요" />
      <div className="chips">
        {Object.entries({
          전체: '전체',
          저장: '저장',
          spot: '명소',
          tour: '투어',
          food: '맛집',
          stay: '숙소',
          shop: '쇼핑',
        }).map(([k, v]) => (
          <Chip key={k} active={filter === k} click={() => setFilter(k)}>
            {v}
          </Chip>
        ))}
      </div>
      <div>
        {list.map((x) => (
          <PlaceRow
            key={x.key}
            item={x}
            extra={
              <button
                className="round"
                aria-label={x.p.name + ' 일정에 추가'}
                onClick={() => show({ kind: 'add', visit: visitOf(x.c, x.p) })}
              >
                <Plus size={18} />
              </button>
            }
          />
        ))}
        {!list.length && <p className="hint">원하는 장소가 없으면 직접 추가해 보세요.</p>}
      </div>
    </div>
  )
}
function EditVisit({ t, i, draft, editId }: { t: Trip; i: number; draft?: Visit; editId?: string }) {
  const { update, notify, setDay, show, close } = useApp(),
    d = t.days[i]
  const old = d.visits.find((v) => v.id === editId),
    s = old || draft!
  const [target, setTarget] = useState(i),
    [name, setName] = useState(s.name),
    [local, setLocal] = useState(s.local),
    [pinned, setPinned] = useState(s.pinned),
    [note, setNote] = useState(s.note)
  const [stay, setStay] = useState(String(s.duration)),
    [time, setTime] = useState(s.time),
    [earliest, setEarliest] = useState(s.earliest || ''),
    [leg, setLeg] = useState(String(s.legMinutes ?? ''))
  const [lat, setLat] = useState(String(s.point?.lat ?? '')),
    [lng, setLng] = useState(String(s.point?.lng ?? '')),
    [remove, setRemove] = useState(false)
  const shift = target !== i,
    canLeg = old && !shift && d.visits[0] !== old
  const save = () => {
    if (!name.trim()) return notify('장소 이름을 적어 주세요.')
    if (!/^\d{1,4}$/.test(stay) || +stay > 1440 || (leg && (!/^\d{1,4}$/.test(leg) || +leg > 1440)))
      return notify('시간은 0~1,440분으로 입력해 주세요.')
    if (
      (lat || lng) &&
      (!lat.trim() || !lng.trim() || !(Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180))
    )
      return notify('위도와 경도를 모두 확인해 주세요.')
    const visit: Visit = {
      ...s,
      name: name.trim(),
      local: local.trim(),
      duration: +stay,
      point: lat && lng ? { lat: Number(lat), lng: Number(lng) } : undefined,
      pinned,
      note: note.trim(),
      time,
      earliest: !time && earliest ? earliest : undefined,
      legMinutes: canLeg && leg ? Number(leg) : undefined,
    }
    let next = t
    if (shift && old)
      next = withDay(
        t,
        i,
        rearrange(
          d,
          d.visits.filter((x) => x !== old),
        ),
      )
    const dest = next.days[target],
      insert = shift || !old
    if (dest.visits.length >= 100 && insert)
      return notify('이 날짜에는 더 이상 장소를 추가할 수 없어요.')
    const visits = insert ? [...dest.visits, visit] : dest.visits.map((v) => (v === old ? visit : v))
    next = withDay(next, target, rearrange(dest, visits))
    update({ ...next, cities: unique([...next.cities, s.city]) })
    setDay(target)
    close()
    notify('일정을 저장했어요.')
  }
  return (
    <>
      <div className="pad stack">
        {s.key ? (
          <div className="row">
            <h3 className="grow">{s.name}</h3>
            <button className="textlink" onClick={() => show({ kind: 'detail', itemKey: s.key! })}>
              장소 정보
              <ChevronRight size={16} />
            </button>
          </div>
        ) : (
          <>
            <Field label="장소 이름">
              <input
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="예) 숙소, 예약한 식당"
              />
            </Field>
            <Field label="주소 또는 Google 지도 검색어">
              <input value={local} maxLength={320} onChange={(e) => setLocal(e.target.value)} />
            </Field>
            <details open={!s.point || undefined}>
              <summary>지도 좌표</summary>
              <div className="fields">
                <Field label="위도">
                  <input
                    value={lat}
                    inputMode="decimal"
                    placeholder="22.293"
                    onChange={(e) => setLat(e.target.value)}
                  />
                </Field>
                <Field label="경도">
                  <input
                    value={lng}
                    inputMode="decimal"
                    placeholder="114.174"
                    onChange={(e) => setLng(e.target.value)}
                  />
                </Field>
              </div>
              <small>좌표가 없으면 순서를 유지하고 이동 시간은 20분으로 가정해요.</small>
            </details>
          </>
        )}
        <Out to={mapSearch(local || name + ', ' + cityById[s.city].en)}>
          <MapPin size={16} />
          Google 지도에서 확인
          <ArrowUpRight size={15} />
        </Out>
        <Field label="방문일">
          <select value={target} onChange={(e) => setTarget(+e.target.value)}>
            {t.days.map((d, i) => (
              <option key={d.id} value={i}>
                {i + 1}일차 · {dateLabel(addDays(t.start, i))}
              </option>
            ))}
          </select>
        </Field>
        <div className="fields">
          <Field label="머무는 시간 (분)">
            <input inputMode="numeric" value={stay} onChange={(e) => setStay(e.target.value)} />
          </Field>
          <Field label="예약 시간 고정">
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
        </div>
        {!time && (
          <Field label="이 시각 이후 방문" hint="야경, 식사, 입장 가능한 시간 등을 지정해요.">
            <input type="time" value={earliest} onChange={(e) => setEarliest(e.target.value)} />
          </Field>
        )}
        {canLeg && (
          <Field
            label="직전 장소에서 이동 (분)"
            hint="비워 두면 자동으로 계산해요. 직접 적으면 앞뒤 두 장소의 순서가 고정돼요."
          >
            <input
              inputMode="numeric"
              placeholder="자동"
              value={leg}
              onChange={(e) => setLeg(e.target.value)}
            />
          </Field>
        )}
        <label className="check-line">
          <input
            type="checkbox"
            checked={pinned || !!time}
            disabled={!!time}
            onChange={(e) => setPinned(e.target.checked)}
          />
          동선 최적화 시 이 순서 고정
        </label>
        <Field label="메모">
          <textarea rows={2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {old && (
          <button
            className="danger-link"
            onClick={() => {
              if (!remove) {
                setRemove(true)
                return
              }
              update(
                withDay(
                  t,
                  i,
                  rearrange(
                    d,
                    d.visits.filter((v) => v !== old),
                  ),
                ),
              )
              close()
              notify('일정에서 뺐어요.')
            }}
          >
            <Trash2 size={16} />
            {remove ? '확인하고 삭제' : '일정에서 삭제'}
          </button>
        )}
      </div>
      <div className="actions">
        <button className="primary" onClick={save}>
          일정 저장
        </button>
      </div>
    </>
  )
}
function Guidance() {
  return (
    <div className="pad stack">
      <h3>이동 시간은 계획용 예상치예요</h3>
      <p>
        대중교통은 일부 도시의 주요 지하철·철도·페리 노선에 걷는 거리와 환승 여유를 더해 계산해요. 근처
        노선을 찾지 못하면 거리와 지역 특성으로 추정해요. 열차 운행 시각이나 교통 정체는 반영하지 않아요.
      </p>
      <p>
        도보·차량은 동선을 계산할 때 경유지 좌표를 OSRM에 보내 도로망에서 시간을 구해요. 요청이
        실패하거나 경유지가 너무 많으면 위치 간 거리로 추정해요. 차량은 승하차 시간도 포함해요.
      </p>
      <p>
        도시 이동일에는 시내 체류 시간 일부를 비워 둬요. 항공·철도·선박 예약 시간과 출입경 소요 시간은
        직접 확인해 주세요.
      </p>
      <p>지도의 직선은 방문 순서를 나타내요. 실시간 경로와 노선은 Google 지도 길찾기에서 확인하세요.</p>
      <Credits />
    </div>
  )
}
function Directions({ d }: { d: Day }) {
  const mode = d.mode || 'transit',
    edges = getEdges(d)
  const sections = segments(d.visits, mode)
  return (
    <div className="pad stack">
      <p>
        대중교통은 구간별로, 도보와 차량은 모바일에서 경유지 3곳까지 묶어 열어요. 지도에서 출발 시간과
        실제 입구를 확인하세요.
      </p>
      <div className="link-list">
        {sections.map((group, i) => (
          <Out
            to={directions(group.map(asQuery), mode === 'transit' ? legMode(mode, edges[i]) : mode)}
            key={i}
          >
            <span>
              {i + 1}. {group[0].name} → {group.at(-1)!.name}
              {group.length > 2 && (
                <small>
                  경유{' '}
                  {group
                    .slice(1, -1)
                    .map((v) => v.name)
                    .join(', ')}
                </small>
              )}
            </span>
            <ExternalLink />
          </Out>
        ))}
        {d.visits.length === 1 && (
          <Out to={mapSearch(asQuery(d.visits[0]))}>
            {d.visits[0].name}
            <ExternalLink />
          </Out>
        )}
      </div>
    </div>
  )
}
function Optimize({ t, i }: { t: Trip; i: number }) {
  const { update, show, notify, back } = useApp(),
    d = t.days[i]
  const [mode, setMode] = useState<TravelMode>(d.mode || 'transit'),
    [lockStart, setStart] = useState(true),
    [lockEnd, setEnd] = useState(false),
    [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false),
    [preview, setPreview] = useState<ReturnType<typeof orderStops>[]>()
  const ctrl = useRef<AbortController | null>(null)
  useEffect(() => () => ctrl.current?.abort(), [])
  const compute = async () => {
    if (busy) return
    const controller = new AbortController()
    ctrl.current = controller
    setBusy(true)
    try {
      const days = all ? t.days : [d],
        result: ReturnType<typeof orderStops>[] = []
      const byCity = unique(days.map((x) => x.city || x.visits[0]?.city || t.cities[0]))
      const roads = new Map<string, Awaited<ReturnType<typeof roadFor>>>()
      for (const cid of byCity) {
        const stops = days
          .filter((x) => (x.city || x.visits[0]?.city || t.cities[0]) === cid)
          .flatMap((d) => d.visits)
        const table = await roadFor(stops, mode, controller.signal)
        if (controller.signal.aborted) return
        if (!table && mode !== 'transit' && stops.length >= 2) break
        roads.set(cid, table)
      }
      for (const x of days) {
        const table = roads.get(x.city || x.visits[0]?.city || t.cities[0])
        result.push(orderStops({ ...x, mode }, lockStart, lockEnd, table?.(x.visits)))
      }
      setPreview(result)
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  const apply = () => {
    if (!preview) return
    update(all ? { ...t, days: preview.map((r) => r.result) } : withDay(t, i, preview[0].result))
    back()
    notify('동선을 적용했어요.')
  }
  const saved = preview?.reduce((a, x) => a + x.saved, 0) || 0
  return (
    <>
      <div className="pad stack">
        {preview ? (
          <>
            <div className="info-box stack-sm">
              <h3>
                {saved > 0 ? '이동 약 ' + durationText(saved) + ' 단축' : '기존 순서가 효율적이에요'}
              </h3>
              <small>
                {modes[mode]} 기준 ·{' '}
                {preview.some((r) => r.after.some((e) => e.source === 'osrm'))
                  ? '도로망 계산 포함'
                  : '노선·거리 기반 추정'}
              </small>
            </div>
            {preview.map(({ result, before, after, conflicts }) => (
              <div className="stack-sm" key={result.id}>
                <div className="split-line">
                  <strong>{t.days.findIndex((d) => d.id === result.id) + 1}일차</strong>
                  <span>
                    {durationText(minutesTotal(before))} → {durationText(minutesTotal(after))}
                  </span>
                </div>
                <p>{result.visits.map((v) => v.name).join(' → ') || '자유 일정'}</p>
                {(conflicts || (result.until && finishOf(result) > toMinutes(result.until))) && (
                  <span className="warn">
                    고정 시각이나 종료 시간에 맞추기 어려워요. 적용 전 시간을 확인하세요.
                  </span>
                )}
              </div>
            ))}
            <Credits />
          </>
        ) : (
          <fieldset className="stack" disabled={busy}>
            <Segmented
              label="적용 범위"
              data={{ day: i + 1 + '일차', all: '여행 전체' }}
              value={all ? 'all' : 'day'}
              change={(s) => setAll(s === 'all')}
            />
            <ModePicker value={mode} change={setMode} />
            <label className="check-line">
              <input checked={lockStart} onChange={(e) => setStart(e.target.checked)} type="checkbox" />
              첫 장소 고정
            </label>
            <label className="check-line">
              <input checked={lockEnd} onChange={(e) => setEnd(e.target.checked)} type="checkbox" />
              마지막 장소 고정
            </label>
            <p>
              날짜는 유지하고 하루 안에서 이동 시간을 줄여요. 예약 시간이나 순서가 고정된 장소는 그대로
              둬요.
            </p>
            <button className="textlink" onClick={() => show({ kind: 'guidance' })}>
              <Info size={15} />
              이동 시간 계산 기준
            </button>
            {mode !== 'transit' && (
              <small>
                동선을 계산할 때 장소 좌표를 OSRM에 보내요. 길찾기가 어려우면 거리로 추정해요.
              </small>
            )}
          </fieldset>
        )}
      </div>
      <div className="actions">
        {preview ? (
          <>
            <button className="outline" onClick={() => setPreview(undefined)}>
              다시 설정
            </button>
            <button className="primary" onClick={apply}>
              동선 적용
            </button>
          </>
        ) : (
          <button className="primary" disabled={busy} onClick={compute}>
            <Route size={18} />
            {busy ? '이동 시간 계산 중…' : '최적 동선 계산'}
          </button>
        )}
      </div>
    </>
  )
}
export function TripSheet({ sheet: s }: { sheet: Sheet }) {
  const { trip: t, dayIndex: i } = useApp()
  if (s.kind === 'switchTrip') return <TripsList />
  if (s.kind === 'guidance') return <Guidance />
  if (!t) return null
  switch (s.kind) {
    case 'checklist':
      return <Checklist t={t} />
    case 'export':
      return <Share t={t} />
    case 'tripEdit':
      return <EditTrip t={t} />
    case 'removeTrip':
      return <RemoveTrip t={t} />
    case 'dayEdit':
      return <DayEdit t={t} i={i} />
    case 'visits':
      return <Picker t={t} i={i} />
    case 'visit':
      return <EditVisit t={t} i={i} draft={s.draft} editId={s.id} />
    case 'add':
      return <AddVisit t={t} i={i} v={s.visit} />
    case 'directions':
      return <Directions d={t.days[i]} />
    case 'optimize':
      return <Optimize t={t} i={i} />
    default:
      return null
  }
}
