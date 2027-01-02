import {
  useState,
  useRef,
  useEffect,
  useCallback,
  lazy,
  Suspense,
  type ReactNode,
  useLayoutEffect,
} from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
  BookOpen,
  CalendarDays,
  Compass,
  Heart,
  Map as MapIcon,
  Moon,
  Search,
  Settings,
  Sun,
  Wallet,
  X,
} from 'lucide-react'
import { byKey, cityById } from './catalog'
import { Context, useApp, type AppState, type Sheet, type Page } from './store'
import { guides } from './Icons'
import { loadModel, saveModel, storageName, readBackup } from './persist'
import { useRates } from './rates'
import { Home, Saved, SearchSheet, PlaceDetail } from './places'
import { GuideSheet } from './Guide'
import { Budget, ExpenseEntry, RateDialog, Exchange, Settlement } from './Money'
import { Trips, TripSheet } from './Trips'
import { CreateTrip } from './Create'
import { Preferences, About } from './Settings'
import type { Model, Trip } from './core'
import './base.css'
import './explore.css'
import './travel.css'
import './money.css'
const Maps = lazy(() => import('./Maps'))
const menus = {
  home: ['여행지 탐색', Compass],
  map: ['지도', MapIcon],
  trips: ['내 여행', CalendarDays],
  budget: ['가계부', Wallet],
  saved: ['저장', Heart],
} as const
const menuKeys = Object.keys(menus) as Page[]
const popupTitles: Record<Sheet['kind'], string> = {
  search: '여행지 찾기',
  settings: '설정',
  about: '정보와 출처',
  switchTrip: '내 여행 목록',
  checklist: '여행 준비',
  tripEdit: '여행 설정',
  export: '일정 공유',
  balance: '여행 정산',
  todo: '여행 준비',
  visits: '장소 추가',
  dayEdit: '하루 일정 설정',
  optimize: '동선 최적화',
  directions: 'Google 지도 길찾기',
  removeTrip: '여행 삭제',
  guidance: '이동 시간 계산 기준',
  tripMap: '일정 지도',
  browse: '여행 정보',
  detail: '장소 정보',
  create: '여행 일정 만들기',
  add: '일정에 추가',
  visit: '일정 편집',
  expense: '지출 기록',
  rate: '환율 설정',
  exploreMap: '여행지 지도',
}
function Menu() {
  const { page, go } = useApp()
  return (
    <nav aria-label="주 메뉴">
      {menuKeys.map((key) => {
        const [title, Icon] = menus[key]
        return (
          <button key={key} aria-current={page === key ? 'page' : undefined} onClick={() => go(key)}>
            <Icon size={23} strokeWidth={page === key ? 2.45 : 1.9} />
            <span>{title}</span>
          </button>
        )
      })}
    </nav>
  )
}
function Brand() {
  const { go } = useApp()
  return (
    <button className="brand" onClick={() => go('home')} aria-label="모여 모두의여행 홈">
      <img alt="" src={import.meta.env.BASE_URL + 'mark.svg'} />
      모여
    </button>
  )
}
function Header() {
  const { show, theme, setTheme } = useApp()
  const dark =
    theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches)
  return (
    <header className="header">
      <div className="wrap bar">
        <Brand />
        <Menu />
        <div className="bar-actions">
          <button
            className="head-search"
            onClick={() => show({ kind: 'search' })}
            aria-label="여행지 검색"
          >
            <Search size={20} />
            <span>어디로 떠나세요?</span>
          </button>
          <button
            className="icon-btn theme-btn"
            aria-label={dark ? '라이트 모드' : '다크 모드'}
            onClick={() => setTheme(dark ? 'light' : 'dark')}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
          <button className="icon-btn" aria-label="설정" onClick={() => show({ kind: 'settings' })}>
            <Settings />
          </button>
        </div>
      </div>
    </header>
  )
}
function SheetBody({ s }: { s: Sheet }) {
  const { trip } = useApp()
  switch (s.kind) {
    case 'search':
      return <SearchSheet />
    case 'settings':
      return <Preferences />
    case 'about':
      return <About />
    case 'exploreMap':
      return <Maps filter={s.filter} embedded />
    case 'tripMap':
      return <Maps forTrip embedded />
    case 'detail':
      return <PlaceDetail itemKey={s.itemKey} />
    case 'browse':
      return s.tab === 'exchange' ? <Exchange /> : <GuideSheet tab={s.tab} filter={s.filter} />
    case 'create':
      return <CreateTrip config={s} />
    case 'balance':
      return trip ? <Settlement trip={trip} /> : null
    case 'expense':
      return trip ? <ExpenseEntry trip={trip} editId={s.id} /> : null
    case 'rate':
      return <RateDialog currency={s.currency} />
    default:
      return <TripSheet sheet={s} />
  }
}
function Drawer({ s, depth, top, toast }: { s: Sheet; depth: number; top: boolean; toast: string }) {
  const { city, close, back } = useApp(),
    ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dlg = ref.current!
    if (!dlg.open) dlg.showModal()
    return () => dlg.close()
  }, [])
  let title = popupTitles[s.kind]
  if (s.kind === 'browse') title = (s.tab === 'exchange' ? '' : city.name + ' ') + guides[s.tab]
  if (s.kind === 'visit' && !s.id) title = '장소 직접 추가'
  if (s.kind === 'expense' && s.id) title = '지출 수정'
  const wide = s.kind === 'exploreMap' || s.kind === 'tripMap'
  const started = useRef(false)
  return (
    <dialog
      className={'sheet' + (wide ? ' wide-sheet' : '')}
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        back()
      }}
      onPointerDown={(e) => {
        started.current = e.target === ref.current
      }}
      onClick={(e) => {
        if (started.current && e.target === ref.current) back()
      }}
    >
      <div className="sheet-content">
        <div className="sheet-header">
          {depth > 0 && (
            <button type="button" className="icon-btn" onClick={back} aria-label="뒤로">
              <ArrowLeft />
            </button>
          )}
          <h2>{title}</h2>
          <button className="icon-btn" type="button" onClick={close} aria-label="닫기">
            <X />
          </button>
        </div>
        <div className="sheet-scroll">
          <Loading>
            <SheetBody s={s} />
          </Loading>
        </div>
        {top && toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
      </div>
    </dialog>
  )
}
function Loading({ children }: { children: ReactNode }) {
  return <Suspense fallback={<div className="pad hint">불러오는 중…</div>}>{children}</Suspense>
}
function readPage() {
  const h = location.hash.slice(1) as Page
  return menuKeys.includes(h) ? h : 'home'
}
function readTheme() {
  try {
    return localStorage.getItem('moyeo-theme') || 'auto'
  } catch {
    return 'auto'
  }
}
function App() {
  const [loaded] = useState(loadModel)
  const [model, setModel] = useState<Model>(loaded.data),
    [unsafe, setUnsafe] = useState(loaded.error),
    [writeFailed, setWriteFailed] = useState(false)
  const lastSaved = useRef(loaded.data)
  const [theme, setTheme] = useState(readTheme),
    [page, setPage] = useState<Page>(readPage)
  const [day, setDay] = useState(0),
    [stack, setStack] = useState<Sheet[]>([])
  const [toast, setToast] = useState(''),
    timer = useRef(0)
  const live = useRates()
  const city = cityById[model.city],
    trip = model.trips.find((t) => t.id === model.active) || model.trips[0]
  const dayIndex = trip ? Math.min(day, trip.days.length - 1) : 0
  const notify = useCallback((s: string) => {
    clearTimeout(timer.current)
    setToast(s)
    timer.current = window.setTimeout(() => setToast(''), 2600)
  }, [])
  const patch = (changes: Partial<Model>) => setModel((m) => ({ ...m, ...changes }))
  const update = (t: Trip) =>
    setModel((m) => ({ ...m, trips: m.trips.map((x) => (x.id === t.id ? t : x)) }))
  const close = () => setStack([])
  const back = () => setStack((x) => x.slice(0, -1))
  const show = (s: Sheet) => {
    setToast('')
    setStack((x) => [...x, s])
  }
  const go = (p: Page) => {
    setToast('')
    close()
    if (p !== readPage())
      history.pushState({}, '', location.pathname + location.search + (p === 'home' ? '' : '#' + p))
    setPage(p)
    window.scrollTo(0, 0)
  }
  const selectCity = (cid: string) => {
    patch({ city: cid })
    if (page === 'map' && stack.length === 1) {
      close()
      return
    }
    go('home')
  }
  const selectTrip = (t: Trip, p: Page, day = 0) => {
    setModel((m) => ({
      ...m,
      active: t.id,
      city: t.days[day]?.city || t.cities[0],
      trips: [t, ...m.trips.filter((x) => x.id !== t.id)],
    }))
    setDay(day)
    go(p)
  }
  const toggle = (key: string) => {
    const exists = model.saved.includes(key)
    patch({ saved: exists ? model.saved.filter((v) => v !== key) : [key, ...model.saved] })
    notify(exists ? '저장 목록에서 뺐어요.' : '저장한 장소에 담았어요.')
  }
  const restore = (m: Model) => {
    setUnsafe(false)
    setDay(0)
    setModel(m)
    go('home')
    notify('백업을 불러왔어요.')
  }
  useLayoutEffect(() => {
    if (unsafe || lastSaved.current === model) return
    try {
      saveModel(model)
      lastSaved.current = model
      setWriteFailed(false)
    } catch {
      setWriteFailed(true)
    }
  }, [model, unsafe])
  useEffect(() => {
    const pop = () => {
      setStack([])
      setPage(readPage())
    }
    const sync = (ev: StorageEvent) => {
      if (ev.key === storageName && ev.newValue) {
        try {
          const next = readBackup(ev.newValue)
          lastSaved.current = next
          setModel(next)
          setStack([])
          setDay(0)
          notify('다른 탭에서 변경한 내용을 반영했어요.')
        } catch {
          setUnsafe(true)
        }
      }
    }
    window.addEventListener('popstate', pop)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('popstate', pop)
      window.removeEventListener('storage', sync)
    }
  }, [notify])
  useLayoutEffect(() => {
    const prefers = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'auto' && prefers.matches)
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', dark ? '#101620' : '#ffffff')
    }
    apply()
    try {
      localStorage.setItem('moyeo-theme', theme)
    } catch {}
    prefers.addEventListener('change', apply)
    return () => prefers.removeEventListener('change', apply)
  }, [theme])
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('no-scroll', stack.length > 0)
  }, [stack.length])
  useEffect(() => {
    document.title = (page === 'home' ? city.name + ' 여행' : menus[page][0]) + ' · 모여 | 모두의여행'
  }, [city, page])
  const app: AppState = {
    model,
    city,
    trip,
    page,
    dayIndex,
    setDay,
    patch,
    update,
    selectTrip,
    selectCity,
    toggle,
    show,
    back,
    close,
    go,
    add: (v) =>
      trip
        ? show({ kind: 'add', visit: v })
        : show({
            kind: 'create',
            cities: [v.city],
            must: v.key ? [v.key] : [],
            pending: v.key ? undefined : v,
          }),
    notify,
    live,
    theme,
    setTheme,
    unsafe,
    restore,
  }
  return (
    <Context.Provider value={app}>
      <Header />
      <main className="wrap">
        {(unsafe || writeFailed) && (
          <button className="storage-warning" onClick={() => show({ kind: 'settings' })}>
            {unsafe ? '기존 기록을 읽지 못해 덮어쓰지 않고 있어요.' : '이 기기에 저장할 수 없어요.'}{' '}
            설정에서 백업해 주세요.
          </button>
        )}
        <Loading>
          {page === 'home' ? (
            <Home />
          ) : page === 'map' ? (
            <Maps />
          ) : page === 'trips' ? (
            <Trips />
          ) : page === 'budget' ? (
            <Budget />
          ) : (
            <Saved />
          )}
        </Loading>
      </main>
      <footer className="wrap footer">
        <span>모두의여행 · 모여</span>
        <button onClick={() => show({ kind: 'about' })}>정보와 출처</button>
        <a href="/plan/credits">사진 저작권</a>
        <a href="/">Everyday.zip ↗</a>
      </footer>
      {stack.map((s, i) => (
        <Drawer key={i + '-' + s.kind} s={s} depth={i} top={i === stack.length - 1} toast={toast} />
      ))}
      {!stack.length && toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </Context.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  window.addEventListener(
    'load',
    () => void navigator.serviceWorker.register('/plan/sw.js', { scope: '/plan/' }).catch(() => {}),
  )
