import { useCallback, useEffect, useRef, useState } from 'react'
import { currencies, type Currency } from './data/types'
import defaults from './data/fx.json'
import { toRates, type Rates } from './core'

export type Quote = { rates: Rates; origin: 'FXRatesAPI' | 'Frankfurter' | '저장된 환율'; time?: number }
const codes = currencies.filter((x) => x !== 'KRW')
const fallback: Quote = { origin: '저장된 환율', rates: toRates(defaults) }
export function liveQuote(data: unknown): Quote {
  const d = data as { base: string; timestamp: number; rates: Record<Currency, number> }
  if (
    !d ||
    d.base !== 'KRW' ||
    !Number.isSafeInteger(d.timestamp) ||
    d.timestamp * 1000 > Date.now() + 300000 ||
    d.timestamp * 1000 < Date.now() - 7 * 86400000
  )
    throw Error('기준 시각 확인 필요')
  const time = d.timestamp * 1000
  const rates = toRates(
    codes.map((quote) => ({
      base: 'KRW',
      date: new Date(time).toISOString().slice(0, 10),
      quote,
      rate: d.rates[quote],
    })),
  )
  for (const c of codes)
    if (Math.abs(Math.log(rates[c].won / fallback.rates[c].won)) > 1.4) throw Error('환율 확인 필요')
  return { rates, time, origin: 'FXRatesAPI' }
}
export function updated(q: Quote, c: Currency) {
  if (c === 'KRW') return '원화 결제'
  return q.time
    ? new Intl.DateTimeFormat('ko-KR', {
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(q.time)
    : q.rates[c].date
}
export const rateBasis = (q: Quote, c: Currency) =>
  c === 'KRW' ? '원화 결제' : q.origin + ' · ' + updated(q, c)
async function readJSON(url: string) {
  const abort = new AbortController()
  const t = setTimeout(() => abort.abort(), 5200)
  try {
    const r = await fetch(url, { credentials: 'omit', cache: 'no-store', signal: abort.signal })
    if (!r.ok) throw Error('연결 실패')
    return await r.json()
  } finally {
    clearTimeout(t)
  }
}
export async function fetchQuote(): Promise<Quote> {
  try {
    return liveQuote(
      await readJSON('https://api.fxratesapi.com/latest?base=KRW&currencies=' + codes.join(',')),
    )
  } catch {
    const rates = toRates(
      await readJSON('https://api.frankfurter.dev/v2/rates?base=KRW&quotes=' + codes.join(',')),
    )
    return { rates, origin: 'Frankfurter' }
  }
}
export function useRates() {
  const [quote, setQuote] = useState(fallback)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const clock = useRef(0),
    pending = useRef(false)
  const refresh = useCallback(async (force = false) => {
    if (pending.current || Date.now() - clock.current < (force ? 2500 : 300000)) return
    clock.current = Date.now()
    pending.current = true
    setBusy(true)
    try {
      const result = await fetchQuote()
      setQuote((prev) =>
        result.origin === 'Frankfurter' && prev.time && prev.time > Date.now() - 86400000
          ? prev
          : result,
      )
      setFailed(result.origin !== 'FXRatesAPI')
    } catch {
      setFailed(true)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }, [])
  useEffect(() => {
    const visible = () => {
      if (!document.hidden) void refresh()
    }
    visible()
    const t = setInterval(visible, 5 * 60000)
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('online', visible)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('online', visible)
    }
  }, [refresh])
  return { quote, busy, refresh, failed }
}
