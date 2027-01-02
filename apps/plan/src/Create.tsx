import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  BusFront,
  Car,
  Check,
  ChevronDown,
  ChevronRight,
  Footprints,
  Heart,
  Hotel,
  MapPin,
  Minus,
  Plus,
  Route,
  Sparkles,
  X,
} from 'lucide-react'
import { allPlaces, byKey, cities, cityById, cityLabel } from './catalog'
import {
  buildPlan,
  defaults,
  distribute,
  paceLabels,
  planRoads,
  styles,
  suggestCities,
  type Style,
} from './itinerary'
import {
  addDays,
  countDays,
  id,
  isDate,
  newChecklist,
  newDay,
  numberValue,
  toMinutes,
  ymd,
  type TravelMode,
  type Trip,
} from './core'
import { nights, Chip, Field, flip, useApp, unique, Segmented, cityImage, type Sheet } from './store'
import { Query, matchPlace } from './places'
import { modes } from './routing'
export function ModePicker({ value, change }: { value: TravelMode; change: (v: TravelMode) => void }) {
  return (
    <Segmented
      label="이동수단"
      data={{
        transit: (
          <>
            <BusFront size={16} />
            {modes.transit}
          </>
        ),
        walking: (
          <>
            <Footprints size={16} />
            {modes.walking}
          </>
        ),
        driving: (
          <>
            <Car size={16} />
            {modes.driving}
          </>
        ),
      }}
      value={value}
      change={change}
    />
  )
}
export function TravelMembers({ raw, change }: { raw: string; change: (s: string) => void }) {
  return (
    <Field label="동행자 이름" hint="정산할 사람을 쉼표로 나눠 적어 주세요. 본인도 포함해요.">
      <input
        value={raw}
        placeholder="나, 친구"
        maxLength={400}
        onChange={(e) => change(e.target.value)}
      />
    </Field>
  )
}
export const people = (s: string) =>
  unique(
    s
      .split(/[,，]/)
      .map((m) => m.trim())
      .filter(Boolean),
  )
export function BudgetInput({ raw, change }: { raw: string; change: (s: string) => void }) {
  return (
    <Field label="총예산">
      <div className="unit-input">
        <input
          inputMode="numeric"
          placeholder="선택"
          value={raw}
          onChange={(e) => {
            const s = e.target.value.replace(/[, ]/g, '')
            if (/^\d{0,13}$/.test(s)) change(s)
          }}
        />
        <span>원</span>
      </div>
    </Field>
  )
}
type CreateProps = { config: Extract<Sheet, { kind: 'create' }> }
export function CreateTrip({ config }: CreateProps) {
  const { model, city, selectTrip, notify, unsafe } = useApp()
  const initial = config.cities?.length ? config.cities : [city.id],
    mins = Math.max(initial.length, config.days ?? 3)
  const [groups, setGroups] = useState(initial),
    [schedule, setSchedule] = useState(distribute(initial, mins))
  const [start, setStart] = useState(addDays(ymd(), 14)),
    [name, setName] = useState(''),
    [budget, setBudget] = useState(''),
    [members, setMembers] = useState('나')
  const [mode, setMode] = useState<TravelMode>('transit'),
    [pace, setPace] = useState(1)
  const [style, setStyle] = useState<Style>(config.style || 'balanced')
  const [arrival, setArrival] = useState(defaults('', mins).arrival),
    [leave, setLeave] = useState(defaults('', mins).leave)
  const [hotels, setHotels] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      (config.must || [])
        .filter((k) => byKey.get(k)?.p.category === 'stay')
        .map((k) => [byKey.get(k)!.c.id, k]),
    ),
  )
  const [must, setMust] = useState(
    (config.must || []).filter((k) => byKey.get(k)?.p.category !== 'stay'),
  )
  const [q, setQ] = useState(''),
    [citiesOpen, setCitiesOpen] = useState(false),
    [choose, setChoose] = useState(false),
    [blank, setBlank] = useState(false),
    [busy, setBusy] = useState(false)
  const task = useRef<AbortController | null>(null)
  useEffect(() => () => task.current?.abort(), [])
  const days = schedule.length,
    selected = cityById[groups[0]],
    end = isDate(start) ? addDays(start, days - 1) : ''
  const proposed =
    groups.length > 3
      ? selected.name + ' 외 ' + (groups.length - 1) + '곳 여행'
      : cityLabel(groups) + ' 여행'
  const after = (ids: string[], n = days) => {
    if (!ids.length || ids.length > 23) return
    setGroups(ids)
    setSchedule(distribute(ids, Math.max(ids.length, n)))
    setMust((m) => m.filter((k) => ids.includes(byKey.get(k)!.c.id)))
  }
  const resize = (n: number) => {
    if (n < groups.length) {
      notify('도시마다 하루 이상이 필요해요.')
      return
    }
    if (n < 1 || n > 31) {
      notify('당일치기부터 30박 31일까지 선택할 수 있어요.')
      return
    }
    if (n === 1 || days === 1) {
      const d = defaults('', n)
      setArrival(d.arrival)
      setLeave(d.leave)
    }
    setSchedule(distribute(groups, n))
  }
  const adjust = (cid: string, diff: number) => {
    const list = [...schedule]
    if (diff > 0 && days < 31) list.splice(list.lastIndexOf(cid), 0, cid)
    else if (diff < 0 && list.filter((k) => k === cid).length > 1) list.splice(list.lastIndexOf(cid), 1)
    setSchedule(list)
  }
  const saved = model.saved.filter(
    (k) => groups.includes(byKey.get(k)!.c.id) && byKey.get(k)!.p.category !== 'stay',
  )
  const options = allPlaces
    .filter((x) => groups.includes(x.c.id) && x.p.category !== 'stay' && matchPlace(x, q))
    .sort((a, b) => Number(saved.includes(b.key)) - Number(saved.includes(a.key)))
  const generate = async () => {
    if (busy) return
    if (!isDate(start) || !isDate(end)) return notify('출발 날짜를 확인해 주세요.')
    if (
      !arrival ||
      !leave ||
      (!blank &&
        (days === 1
          ? toMinutes(arrival) >= toMinutes(leave)
          : toMinutes(arrival) >= 1260 || toMinutes(leave) <= 540))
    )
      return notify('도시에서 보낼 시작·종료 시간을 확인해 주세요.')
    const party = people(members || '나')
    if (!party.length || party.length > 40 || party.some((m) => m.length > 60))
      return notify('동행자는 1~40명, 1인당 60자까지 입력할 수 있어요.')
    setBusy(true)
    const options = {
      cities: schedule,
      startDate: start,
      mode,
      pace,
      arrival,
      leave,
      hotels,
      must,
      style,
    }
    const controller = new AbortController()
    task.current = controller
    try {
      const roads = blank ? undefined : await planRoads(options, controller.signal)
      if (controller.signal.aborted) return
      const result = blank
        ? { days: schedule.map((cid) => ({ ...newDay(), mode, city: cid })), skipped: [] }
        : buildPlan(options, roads)
      if (config.pending) result.days[0].visits.push(config.pending)
      const t: Trip = {
        id: id(),
        name: name.trim() || proposed,
        start,
        budget: numberValue(budget),
        days: result.days,
        cities: groups,
        members: party,
        expenses: [],
        checklist: newChecklist(),
      }
      if (result.skipped.length) {
        const note = result.skipped.map((k) => byKey.get(k)!.p.name).join(', ')
        t.checklist.unshift({ id: id(), title: '일정에 추가 검토 · ' + note.slice(0, 123), done: false })
        t.days[0].note = '방문 요일이나 시간 때문에 제외된 곳 · ' + note.slice(0, 3200)
      }
      selectTrip(t, 'trips')
      notify(
        result.skipped.length
          ? result.skipped.length + '곳은 첫날 메모에서 확인하세요.'
          : nights(days) + ' 일정을 만들었어요.',
      )
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  return (
    <>
      <div className="pad stack creation">
        <fieldset disabled={busy} className="stack">
          <div className="row city-summary">
            <img className="thumb" src={cityImage(selected.id, true)} alt="" />
            <div className="grow">
              <strong>{cityLabel(groups)}</strong>
              <small>{unsafe ? '저장 공간을 확인하세요' : '로그인 없이 이 기기에 저장'}</small>
            </div>
            <button className="textlink" onClick={() => setCitiesOpen(!citiesOpen)}>
              {citiesOpen ? '완료' : '변경·추가'}
              <ChevronDown size={16} />
            </button>
          </div>
          {citiesOpen && (
            <div className="stack-sm info-box">
              {groups.map((cid) => (
                <div className="row" key={cid}>
                  <b className="grow">{cityById[cid].name}</b>
                  <button
                    className="round"
                    aria-label={cid + ' 하루 줄이기'}
                    onClick={() => adjust(cid, -1)}
                    disabled={schedule.filter((x) => x === cid).length === 1}
                  >
                    <Minus size={15} />
                  </button>
                  <span>{schedule.filter((x) => x === cid).length}일</span>
                  <button
                    className="round"
                    aria-label={cid + ' 하루 늘리기'}
                    onClick={() => adjust(cid, 1)}
                    disabled={days === 31}
                  >
                    <Plus size={15} />
                  </button>
                  <button
                    className="round"
                    aria-label={cid + ' 삭제'}
                    disabled={groups.length < 2 || (!!config.pending && config.pending.city === cid)}
                    onClick={() => after(groups.filter((x) => x !== cid))}
                  >
                    <X size={16} />
                  </button>
                </div>
              ))}
              {groups.length === 1 && !config.pending && (
                <Field label="여행지 변경">
                  <select value={groups[0]} onChange={(e) => after([e.target.value])}>
                    {cities.map((c) => (
                      <option value={c.id} key={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <select
                value=""
                aria-label="도시 추가"
                onChange={(e) => {
                  if (e.target.value) after([...groups, e.target.value])
                }}
              >
                <option value="">＋ 다른 도시 추가</option>
                {unique([...suggestCities(groups.at(-1)!), ...cities.map((c) => c.id)])
                  .filter((cid) => !groups.includes(cid))
                  .map((cid) => (
                    <option value={cid} key={cid}>
                      {cityById[cid].name}
                    </option>
                  ))}
              </select>
              <small>
                선택한 도시 순서대로 일정을 배분해요. 이동일에는 시내 간 이동 시간을 비워 둬요.
              </small>
            </div>
          )}
          <div className="duration-box">
            <button
              className="round"
              disabled={days <= groups.length}
              aria-label="하루 줄이기"
              onClick={() => resize(days - 1)}
            >
              <Minus size={20} />
            </button>
            <div>
              <small>여행 기간</small>
              <strong>{nights(days)}</strong>
            </div>
            <button
              className="round"
              disabled={days >= 31}
              aria-label="하루 늘리기"
              onClick={() => resize(days + 1)}
            >
              <Plus size={20} />
            </button>
          </div>
          <div className="chips presets">
            {[1, 2, 3, 4, 5].map((n) => (
              <Chip key={n} active={days === n} disabled={n < groups.length} click={() => resize(n)}>
                {nights(n)}
              </Chip>
            ))}
          </div>
          <div className="fields">
            <Field label="출발일">
              <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="귀국일">
              <input
                type="date"
                min={start}
                max={isDate(start) ? addDays(start, 30) : undefined}
                value={end}
                onChange={(e) => {
                  if (isDate(e.target.value) && isDate(start)) resize(countDays(start, e.target.value))
                }}
              />
            </Field>
          </div>
          <Segmented
            label="일정 구성"
            data={{ auto: '자동 코스 추천', blank: '빈 일정으로 시작' }}
            value={blank ? 'blank' : 'auto'}
            change={(v) => setBlank(v === 'blank')}
          />
          {!blank && (
            <>
              <div className="stack-sm">
                <strong>이동수단</strong>
                <ModePicker value={mode} change={setMode} />
              </div>
              <div className="stack-sm">
                <strong>하루 일정</strong>
                <Segmented
                  data={{ 0: paceLabels[0], 1: paceLabels[1], 2: paceLabels[2] }}
                  label="하루 일정"
                  value={String(pace)}
                  change={(v) => setPace(+v)}
                />
              </div>
              <div className="stack-sm">
                <strong>여행 스타일</strong>
                <div className="chips">
                  {Object.entries(styles).map(([k, s]) => (
                    <Chip key={k} active={k === style} click={() => setStyle(k as Style)}>
                      {s}
                    </Chip>
                  ))}
                </div>
              </div>
              <div className="stack-sm">
                {groups.map((cid) => (
                  <Field key={cid} label={(groups.length > 1 ? cityById[cid].name + ' ' : '') + '숙소'}>
                    <select
                      value={hotels[cid] || ''}
                      onChange={(e) => setHotels({ ...hotels, [cid]: e.target.value })}
                    >
                      <option value="">아직 정하지 않았어요</option>
                      {allPlaces
                        .filter((x) => x.c.id === cid && x.p.category === 'stay')
                        .map((t) => (
                          <option key={t.key} value={t.key}>
                            {t.p.name}
                          </option>
                        ))}
                    </select>
                  </Field>
                ))}
                <small>숙소를 고르면 매일 숙소에서 출발해 돌아오는 코스로 짜요.</small>
              </div>
              <div className="stack-sm">
                <button className="choose-btn" onClick={() => setChoose(!choose)}>
                  <MapPin size={18} />꼭 갈 곳 {must.length || ''}
                  <ChevronDown className="right" size={17} />
                </button>
                {!!must.length && (
                  <div className="chips">
                    {must.map((k) => (
                      <Chip key={k} active click={() => setMust(flip(must, k))}>
                        {byKey.get(k)!.p.name} <X size={14} />
                      </Chip>
                    ))}
                  </div>
                )}
                {!!saved.length && (
                  <button className="textlink" onClick={() => setMust(unique([...must, ...saved]))}>
                    <Heart size={16} />
                    저장한 {saved.length}곳 먼저 넣기
                  </button>
                )}
                {choose && (
                  <>
                    <Query placeholder="관광지, 맛집, 투어 찾기" value={q} change={setQ} />
                    <div className="pick-list">
                      {options.map(({ key, c, p }) => (
                        <button
                          key={key}
                          onClick={() => setMust(flip(must, key))}
                          aria-pressed={must.includes(key)}
                        >
                          <span>
                            {p.name}
                            <small>
                              {c.name} · {p.area}
                            </small>
                          </span>
                          {must.includes(key) ? <Check size={18} /> : <Plus size={18} />}
                        </button>
                      ))}
                      {!options.length && <small>검색 결과가 없어요.</small>}
                    </div>
                  </>
                )}
              </div>
              <details>
                <summary>첫날과 마지막 날 시간</summary>
                <div className="stack-sm">
                  <div className="fields">
                    <Field label="첫날 시내 도착">
                      <input type="time" value={arrival} onChange={(e) => setArrival(e.target.value)} />
                    </Field>
                    <Field label="마지막 날 시내 출발">
                      <input type="time" value={leave} onChange={(e) => setLeave(e.target.value)} />
                    </Field>
                  </div>
                  <small>
                    공항·숙소 이동과 수속 시간을 제외하고 시내에서 여행할 수 있는 현지 시각으로 입력해
                    주세요.
                  </small>
                </div>
              </details>
            </>
          )}
          <details>
            <summary>여행 이름 · 예산 · 동행자</summary>
            <div className="stack">
              <Field label="여행 이름">
                <input
                  maxLength={70}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={proposed}
                />
              </Field>
              <BudgetInput raw={budget} change={setBudget} />
              <TravelMembers raw={members} change={setMembers} />
            </div>
          </details>
          {!blank && (
            <small>
              {mode === 'transit'
                ? '주요 노선과 환승·도보 시간을 바탕으로 이동 시간을 추정해요.'
                : 'OSRM에 장소 좌표를 보내 이동 시간을 계산하고, 연결이 어려우면 거리로 추정해요.'}{' '}
              운행 시각과 영업일은 출발 전에 확인해 주세요.
            </small>
          )}
        </fieldset>
      </div>
      <div className="actions">
        <button disabled={busy} className="primary" onClick={generate}>
          {!blank && <Sparkles size={18} />}
          {busy ? '이동 경로 계산 중…' : nights(days) + ' 일정 만들기'}
        </button>
      </div>
    </>
  )
}
