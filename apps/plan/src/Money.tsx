import { useState, type ReactNode } from 'react'
import {
  ArrowDownUp,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Coins,
  CreditCard,
  Download,
  Layers3,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react'
import { currencies, type Currency } from './data/types'
import { cityById } from './catalog'
import {
  fmt,
  currencyNames,
  fx,
  inWon,
  won,
  unit,
  rateText,
  price,
  numberValue,
  settlement,
  totalSpent,
  ymd,
  addDays,
  tripEnd,
  csvOf,
  download,
  spendCats,
  payments,
  id,
  isDate,
  dateLabel,
  type Trip,
  type Expense,
  type Payment,
  type SpendCat,
} from './core'
import { updated, rateBasis } from './rates'
import { useApp, Field, Blank, Out, Segmented, Chip, flip, unique } from './store'

type Side = 'local' | 'won'
type Pair = { side: Side; text: string }
const currencyDigits = (c: Currency) => (c === 'KRW' ? 0 : 2)
export function sanitize(raw: string, d = 2) {
  const v = raw.replace(/[,\s]/g, '')
  if (!/^\d{0,14}(\.\d*)?$/.test(v)) return
  if (!v.includes('.')) return v
  if (!d) return v.split('.')[0]
  return (v.split('.')[0] || '0') + '.' + v.split('.')[1].slice(0, d)
}
export function paired(entry: Pair, rate: number, c: Currency) {
  const raw = numberValue(entry.text)
  const krw = c === 'KRW' || entry.side === 'won' ? Math.round(raw) : Math.round(raw * rate)
  const local = entry.side === 'local' || c === 'KRW' ? raw : raw / rate
  return { local, krw }
}
function CurrencyPick({ value, onChange }: { value: Currency; onChange: (c: Currency) => void }) {
  const { trip, city } = useApp()
  const options = unique([
    city.currency,
    ...(trip?.cities.map((id) => cityById[id].currency) || []),
    ...currencies,
  ])
  return (
    <select
      aria-label="결제 통화"
      className="currency-pick"
      value={value}
      onChange={(e) => onChange(e.target.value as Currency)}
    >
      {options.map((k) => (
        <option key={k} value={k}>
          {k} · {currencyNames[k]}
        </option>
      ))}
    </select>
  )
}
function PairInputs({
  c,
  rate,
  entry,
  change,
  setC,
}: {
  c: Currency
  rate: number
  entry: Pair
  change: (p: Pair) => void
  setC: (c: Currency) => void
}) {
  const { krw, local } = paired(entry, rate, c),
    one = c === 'KRW',
    focus = useState<Side | null>(null)
  const input = (side: Side, label: string, currency: Currency, n: number) => (
    <div className={'amount-line' + (side === 'won' ? ' won-line' : '')}>
      {side === 'local' ? <CurrencyPick value={c} onChange={setC} /> : <span>KRW · 대한민국 원</span>}
      <label className="amount-entry">
        <input
          inputMode={currency === 'KRW' ? 'numeric' : 'decimal'}
          aria-label={label}
          placeholder="0"
          autoComplete="off"
          value={
            !entry.text
              ? ''
              : entry.side === side && focus[0] === side
                ? entry.text
                : Number.isFinite(n)
                  ? fmt(n, currencyDigits(currency))
                  : ''
          }
          onChange={(e) => {
            const value = sanitize(e.target.value, currencyDigits(currency))
            if (value !== undefined) {
              focus[1](side)
              change({ side, text: value })
            }
          }}
          onFocus={(e) => e.target.select()}
          onBlur={() => focus[1](null)}
        />
        <b>{currency === 'KRW' ? '원' : currency}</b>
      </label>
    </div>
  )
  return (
    <div className="pair">
      {input('local', one ? '원화 금액' : '현지 금액', c, local)}
      {!one && (
        <>
          <span className="pair-sign">
            <ArrowDownUp size={17} />
          </span>
          {input('won', '원화 금액', 'KRW', krw)}
        </>
      )}
    </div>
  )
}
function RateInfo({ c }: { c: Currency }) {
  const { live } = useApp(),
    { quote, busy, refresh, failed } = live
  if (c === 'KRW') return null
  return (
    <div className="rate-info">
      <div className="grow">
        <strong>
          {fmt(unit(c))} {c} ≈ {rateText(quote.rates[c].won * unit(c))}원
        </strong>
        <small>
          {busy ? (
            '최신 환율 조회 중…'
          ) : (
            <>
              <Out
                to={
                  quote.origin === 'FXRatesAPI' ? 'https://fxratesapi.com/' : 'https://frankfurter.dev/'
                }
              >
                {quote.origin}
              </Out>{' '}
              · {updated(quote, c)} 기준
            </>
          )}
        </small>
        {failed && (
          <small className="warn">실시간 조회가 어려워 마지막으로 확인한 참고 환율을 표시해요.</small>
        )}
      </div>
      <button
        type="button"
        className="round"
        disabled={busy}
        aria-label="환율 새로고침"
        onClick={() => void refresh(true)}
      >
        <RefreshCw className={busy ? 'spin' : ''} size={18} />
      </button>
    </div>
  )
}
function ManualEntry({ c, value, set }: { c: Currency; value: string; set: (v: string) => void }) {
  return (
    <Field label={fmt(unit(c)) + ' ' + c + '당 원화 환율'}>
      <div className="unit-input">
        <input
          aria-label="직접 입력 환율"
          inputMode="decimal"
          value={value}
          onChange={(e) => {
            const s = sanitize(e.target.value, 7)
            if (s !== undefined) set(s)
          }}
        />
        <span>원</span>
      </div>
    </Field>
  )
}
export function RateDialog({ currency: c }: { currency: Currency }) {
  const { model, live, patch, back, notify } = useApp()
  const [mode, setMode] = useState(model.manual[c] ? 'custom' : 'auto')
  const [raw, setRaw] = useState(
    String(+((model.manual[c] ?? live.quote.rates[c].won) * unit(c)).toFixed(6)),
  )
  const save = () => {
    const manual = { ...model.manual }
    if (mode === 'custom') {
      const r = numberValue(raw) / unit(c)
      if (!Number.isFinite(r) || r <= 0 || r > 1e8) {
        notify('0보다 큰 환율을 확인해 주세요.')
        return
      }
      manual[c] = r
    } else delete manual[c]
    patch({ manual })
    back()
    notify(mode === 'custom' ? '직접 입력한 환율을 적용했어요.' : '조회한 환율을 적용했어요.')
  }
  return (
    <div className="pad stack">
      <h3>
        {currencyNames[c]} · {c}
      </h3>
      <Segmented
        label="환율 방식"
        data={{ auto: '실시간 조회', custom: '직접 입력' }}
        value={mode}
        change={(s) => {
          setMode(s)
          if (s === 'auto') void live.refresh(true)
        }}
      />
      {mode === 'custom' && <ManualEntry c={c} value={raw} set={setRaw} />}
      <RateInfo c={c} />
      <p className="hint">새 지출과 계산기에 적용돼요. 이미 기록한 지출의 환율은 그대로 유지해요.</p>
      <button className="primary" onClick={save}>
        환율 적용
      </button>
    </div>
  )
}
export function Exchange({ card = false }: { card?: boolean }) {
  const { model, city, trip, dayIndex, live, show } = useApp()
  const [c, setC] = useState<Currency>(
    card && trip ? cityById[trip.days[dayIndex].city || trip.cities[0]].currency : city.currency,
  )
  const [entry, setEntry] = useState<Pair>({
    side: 'local',
    text: String(c === 'VND' ? 100000 : c === 'JPY' ? 1000 : 100),
  })
  const rate = fx(c, live.quote.rates, model.manual)
  return (
    <section className={card ? 'panel stack' : 'pad stack'}>
      {card && (
        <h3 className="row">
          <Coins size={20} />
          환율 계산기
        </h3>
      )}
      <PairInputs
        c={c}
        rate={rate}
        entry={entry}
        change={setEntry}
        setC={(v) => {
          setC(v)
          if (v === 'KRW') setEntry({ side: 'local', text: String(paired(entry, rate, c).krw) })
        }}
      />
      {c !== 'KRW' && (
        <>
          <button className="rate-btn" onClick={() => show({ kind: 'rate', currency: c })}>
            <span>
              {model.manual[c]
                ? '직접 입력'
                : live.quote.origin === 'FXRatesAPI'
                  ? '자동 환율'
                  : '참고 환율'}{' '}
              · {fmt(unit(c))} {c} = {rateText(rate * unit(c))}원
            </span>
            <span>
              변경 <ChevronRight size={16} />
            </span>
          </button>
          <RateInfo c={c} />
          <small>
            양쪽 금액을 모두 입력할 수 있어요. 자동 환율은 앱을 보고 있을 때 5분마다 다시 조회해요. 실제
            카드 청구액과는 차이가 있을 수 있어요.
          </small>
        </>
      )}
    </section>
  )
}
export function ExpenseEntry({ trip, editId }: { trip: Trip; editId?: string }) {
  const { model, dayIndex, live, back, update, notify } = useApp()
  const old = trip.expenses.find((x) => x.id === editId)
  const initCity = cityById[trip.days[dayIndex].city || trip.cities[0]]
  const [currency, setCurrency] = useState(old?.currency || initCity.currency)
  const [entry, setEntry] = useState<Pair>({
    side: old?.krw !== undefined && currency !== 'KRW' ? 'won' : 'local',
    text: old ? String(old.krw ?? old.amount) : '',
  })
  const [title, setTitle] = useState(old?.title || ''),
    [memo, setMemo] = useState(old?.memo || '')
  const [date, setDate] = useState(
    old?.date || (trip.start <= ymd() && ymd() <= tripEnd(trip) ? ymd() : addDays(trip.start, dayIndex)),
  )
  const [cat, setCat] = useState<SpendCat>(old?.cat || '식비'),
    [method, setMethod] = useState<Payment>(old?.method || '카드')
  const [payer, setPayer] = useState(old?.payer || trip.members[0]),
    [split, setSplit] = useState(old?.split || trip.members)
  const [remove, setRemove] = useState(false)
  const [mode, setMode] = useState(old ? 'saved' : model.manual[currency] ? 'custom' : 'auto')
  const suggested = (c: Currency) =>
    String(+(fx(c, live.quote.rates, model.manual) * unit(c)).toFixed(7))
  const [custom, setCustom] = useState(suggested(currency))
  const origin =
    currency === 'KRW'
      ? '원화 결제'
      : mode === 'saved' && old
        ? old.basis
        : mode === 'custom'
          ? '직접 입력'
          : rateBasis(live.quote, currency)
  const rate =
    currency === 'KRW'
      ? 1
      : mode === 'saved' && old
        ? old.rate
        : mode === 'custom'
          ? numberValue(custom) / unit(currency)
          : live.quote.rates[currency].won
  const valid = rate > 0 && rate <= 1e8
  const { krw, local } = paired(entry, rate, currency)
  const setC = (c: Currency) => {
    if (c === 'KRW') setEntry({ side: 'local', text: entry.text && valid ? String(krw) : '' })
    setCurrency(c)
    setMode(old && old.currency === c ? 'saved' : model.manual[c] ? 'custom' : 'auto')
    setCustom(suggested(c))
  }
  const save = () => {
    if (!isDate(date)) return notify('지출 날짜를 확인해 주세요.')
    if (!valid || local <= 0 || local > 1e14 || krw < 1 || krw > 1e14 || !Number.isSafeInteger(krw))
      return notify('금액과 환율을 확인해 주세요. 1원 이상 기록할 수 있어요.')
    if (!split.length) return notify('함께 부담할 사람을 선택해 주세요.')
    const item: Expense = {
      id: old?.id ?? id(),
      title: title.trim() || cat,
      memo: memo.trim(),
      date,
      cat,
      method,
      currency,
      amount: local,
      rate,
      basis: origin,
      payer,
      split,
      krw: entry.side === 'won' ? krw : undefined,
    }
    update({
      ...trip,
      expenses: old ? trip.expenses.map((x) => (x === old ? item : x)) : [item, ...trip.expenses],
    })
    back()
    notify(won(krw) + '을 기록했어요.')
  }
  return (
    <>
      <div className="pad stack">
        <PairInputs c={currency} rate={rate} entry={entry} change={setEntry} setC={setC} />
        {currency !== 'KRW' && (
          <div className="stack-sm">
            <Segmented
              data={{
                ...(old && old.currency === currency ? { saved: '저장 환율' } : {}),
                auto: '실시간 조회',
                custom: '직접 입력',
              }}
              value={mode}
              change={(s) => {
                setMode(s)
                if (s === 'auto') void live.refresh(true)
              }}
              label="이 지출의 환율"
            />
            {mode === 'custom' && <ManualEntry c={currency} value={custom} set={setCustom} />}
            {mode === 'auto' ? (
              <RateInfo c={currency} />
            ) : (
              <small>
                {origin} · {fmt(unit(currency))} {currency} = {rateText(rate * unit(currency))}원
              </small>
            )}
          </div>
        )}
        <Field label="어디에 썼나요?">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={90}
            placeholder="예) 점심 딤섬, 공항철도"
          />
        </Field>
        <div className="fields">
          <Field label="날짜">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="분류">
            <select value={cat} onChange={(e) => setCat(e.target.value as SpendCat)}>
              {spendCats.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
        </div>
        <Segmented
          label="결제 방식"
          data={{ 카드: '카드', 현금: '현금', 기타: '기타' }}
          value={method}
          change={setMethod}
        />
        {trip.members.length > 1 && (
          <>
            <Field label="결제한 사람">
              <select value={payer} onChange={(e) => setPayer(e.target.value)}>
                {trip.members.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </Field>
            <div className="stack-sm">
              <strong>함께 부담할 사람</strong>
              <div className="chips">
                {trip.members.map((m) => (
                  <Chip key={m} active={split.includes(m)} click={() => setSplit(flip(split, m))}>
                    {m}
                  </Chip>
                ))}
              </div>
            </div>
          </>
        )}
        <Field label="메모">
          <input
            value={memo}
            maxLength={300}
            onChange={(e) => setMemo(e.target.value)}
            placeholder="선택"
          />
        </Field>
        {old && (
          <button
            className="danger-link"
            onClick={() => {
              if (!remove) {
                setRemove(true)
                return
              }
              update({ ...trip, expenses: trip.expenses.filter((e) => e !== old) })
              back()
              notify('지출 기록을 삭제했어요.')
            }}
          >
            <Trash2 size={16} />
            {remove ? '한 번 더 눌러 삭제' : '기록 삭제'}
          </button>
        )}
      </div>
      <div className="actions">
        <button className="primary" onClick={save}>
          {valid && krw > 0 && krw <= 1e14 ? won(krw) + ' ' : ''}
          {old ? '수정하기' : '기록하기'}
        </button>
      </div>
    </>
  )
}
export function Settlement({ trip }: { trip: Trip }) {
  const { moves, balances } = settlement(trip)
  const { show } = useApp()
  return (
    <div className="stack pad">
      <section className="info-box stack-sm">
        <strong>총 지출</strong>
        <h2>{won(totalSpent(trip.expenses))}</h2>
        {trip.members.map((m) => (
          <div className="split-line" key={m}>
            <span>{m}</span>
            <strong>{(balances.get(m)! > 0 ? '+' : '') + won(balances.get(m)!)}</strong>
          </div>
        ))}
        <small>결제액에서 본인 부담금을 뺀 금액이에요. 양수는 받을 돈이에요.</small>
      </section>
      <h3>이렇게 보내면 돼요</h3>
      {moves.length ? (
        moves.map((m, i) => (
          <div className="split-line" key={i}>
            <span className="row">
              {m.from}
              <ArrowRight size={16} />
              {m.to}
            </span>
            <strong>{won(m.amount)}</strong>
          </div>
        ))
      ) : (
        <p>현재 주고받을 금액이 없어요.</p>
      )}
      <small>각 지출을 나눈 뒤 남은 1원은 선택한 사람 순서대로 배분해요.</small>
      <button className="outline" onClick={() => show({ kind: 'tripEdit' })}>
        동행자 설정
      </button>
    </div>
  )
}
export function Budget() {
  const { trip, show } = useApp()
  const [filter, setFilter] = useState('전체')
  const [method, setMethod] = useState('')
  if (!trip)
    return (
      <div className="page money-grid">
        <div>
          <h1>여행 가계부</h1>
          <Blank
            icon={<Wallet />}
            title="이번 여행의 예산은 얼마인가요?"
            action={
              <button className="primary" onClick={() => show({ kind: 'create' })}>
                <Plus size={19} />
                여행 만들기
              </button>
            }
          >
            여행을 만들면 결제한 금액을 통화별로 기록하고
            <br />
            남은 예산을 원화로 확인할 수 있어요.
          </Blank>
        </div>
        <Exchange card />
      </div>
    )
  const total = totalSpent(trip.expenses),
    remain = trip.budget - total
  const categories = spendCats
    .map((cat) => ({ cat, total: totalSpent(trip.expenses.filter((e) => e.cat === cat)) }))
    .filter((c) => c.total)
    .sort((a, b) => b.total - a.total)
  const items = trip.expenses.filter(
    (e) => (filter === '전체' || filter === e.cat) && (!method || method === e.method),
  )
  const dates = unique(items.map((x) => x.date))
    .sort()
    .reverse()
  return (
    <div className="page">
      <div className="section-head">
        <button className="page-title" onClick={() => show({ kind: 'switchTrip' })}>
          <h1>{trip.name}</h1>
          <ChevronDown />
        </button>
        <button onClick={() => show({ kind: 'tripEdit' })}>
          <Pencil size={15} /> 예산 설정
        </button>
      </div>
      <div className="money-grid">
        <div className="stack">
          <div className="total-box stack">
            <div>
              <span>지금까지 쓴 돈</span>
              <h2>{won(total)}</h2>
            </div>
            {trip.budget > 0 ? (
              <div className="stack-sm">
                <div className="money-meter">
                  <i style={{ width: Math.min(100, (100 * total) / trip.budget) + '%' }} />
                </div>
                <div className="split-line">
                  <span>예산 {won(trip.budget)}</span>
                  <b>
                    {won(Math.abs(remain))}
                    {remain >= 0 ? ' 남음' : ' 초과'}
                  </b>
                </div>
              </div>
            ) : (
              <button className="budget-link" onClick={() => show({ kind: 'tripEdit' })}>
                예산 설정하기
                <ChevronRight size={15} />
              </button>
            )}
            <button className="primary light" onClick={() => show({ kind: 'expense' })}>
              <Plus size={19} />
              지출 기록
            </button>
          </div>
          <div className="row money-tools">
            <button onClick={() => show({ kind: 'balance' })}>
              <Users size={18} />
              정산하기
            </button>
            <button
              disabled={!trip.expenses.length}
              onClick={() => download(trip.name + '-가계부.csv', csvOf(trip), 'text/csv;charset=utf-8')}
            >
              <Download size={17} />
              내역 저장
            </button>
          </div>
          {categories.length > 0 && (
            <section className="stack-sm">
              <div className="section-head">
                <h3>분류별 지출</h3>
                <button
                  onClick={() => {
                    setMethod('')
                    setFilter('전체')
                  }}
                >
                  전체 보기
                </button>
              </div>
              <div className="category-bar">
                {categories.map(({ cat, total: n }) => (
                  <i
                    key={cat}
                    style={{
                      width: (100 * n) / total + '%',
                      background: 'var(--c' + spendCats.indexOf(cat) + ')',
                    }}
                  />
                ))}
              </div>
              <div className="expense-cats">
                {categories.map(({ cat, total: n }) => (
                  <button
                    key={cat}
                    onClick={() => setFilter(filter === cat ? '전체' : cat)}
                    aria-pressed={filter === cat}
                  >
                    <i style={{ background: 'var(--c' + spendCats.indexOf(cat) + ')' }} />
                    {cat}
                    <b>{won(n)}</b>
                  </button>
                ))}
              </div>
            </section>
          )}
          <section className="stack-sm">
            <div className="section-head">
              <h3>
                {filter === '전체' ? '지출 내역' : filter + ' 내역'} {items.length}
              </h3>
              <select
                aria-label="결제 방식별 보기"
                className="compact"
                value={method}
                onChange={(e) => setMethod(e.target.value)}
              >
                <option value="">모든 결제</option>
                {payments.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </div>
            {(method || filter !== '전체') && (
              <div className="split-line">
                <button
                  className="textlink"
                  onClick={() => {
                    setMethod('')
                    setFilter('전체')
                  }}
                >
                  필터 해제
                </button>
                <b>합계 {won(totalSpent(items))}</b>
              </div>
            )}
            {dates.length ? (
              dates.map((d) => (
                <div key={d} className="date-rows">
                  <div className="split-line">
                    <b>{dateLabel(d)}</b>
                    <span>{won(totalSpent(items.filter((t) => t.date === d)))}</span>
                  </div>
                  {items
                    .filter((t) => t.date === d)
                    .map((e) => (
                      <button
                        key={e.id}
                        className="expense-row"
                        onClick={() => show({ kind: 'expense', id: e.id })}
                      >
                        <span className="pale-icon">
                          {e.method === '카드' ? <CreditCard size={20} /> : <Banknote size={20} />}
                        </span>
                        <span className="grow">
                          <strong>{e.title}</strong>
                          <small>
                            {e.cat} · {e.method}
                            {trip.members.length > 1 ? ' · ' + e.payer : ''}
                          </small>
                        </span>
                        <span>
                          <b>{won(inWon(e))}</b>
                          {e.currency !== 'KRW' && <small>{price(e.amount, e.currency)}</small>}
                        </span>
                      </button>
                    ))}
                </div>
              ))
            ) : (
              <p className="hint">
                {trip.expenses.length
                  ? '조건에 맞는 지출이 없어요.'
                  : '첫 지출을 기록해 보세요. 내역을 누르면 환율과 금액을 수정할 수 있어요.'}
              </p>
            )}
          </section>
        </div>
        <aside className="stack">
          <Exchange card key={trip.id} />
          <small>
            환율을 바꿔도 기록 당시의 원화 금액은 유지돼요. 결제 내역은 지금 사용하는 브라우저에
            저장됩니다.
          </small>
        </aside>
      </div>
    </div>
  )
}
