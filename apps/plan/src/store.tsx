import { createContext, useContext, type ReactNode } from 'react'
import type { Model, Trip, Visit } from './core'
import type { Category, City, Currency } from './data/types'
import type { useRates } from './rates'
export type Page = 'home' | 'map' | 'trips' | 'budget' | 'saved'
export type Guide = 'flight' | 'transport' | 'season' | 'see' | 'food' | 'stay' | 'shop' | 'exchange'
export type Sheet =
  | {
      kind:
        | 'search'
        | 'settings'
        | 'switchTrip'
        | 'checklist'
        | 'tripEdit'
        | 'export'
        | 'balance'
        | 'todo'
        | 'visits'
        | 'dayEdit'
        | 'optimize'
        | 'directions'
        | 'removeTrip'
        | 'guidance'
        | 'about'
        | 'tripMap'
    }
  | { kind: 'browse'; tab: Guide; filter?: string }
  | { kind: 'detail'; itemKey: string }
  | {
      kind: 'create'
      days?: number
      cities?: string[]
      must?: string[]
      pending?: Visit
      style?: 'balanced' | 'sights' | 'food' | 'shop'
    }
  | { kind: 'add'; visit: Visit }
  | { kind: 'visit'; id?: string; draft?: Visit }
  | { kind: 'expense'; id?: string }
  | { kind: 'rate'; currency: Currency }
  | { kind: 'exploreMap'; filter?: Category }
export type AppState = {
  model: Model
  city: City
  trip?: Trip
  dayIndex: number
  setDay: (day: number) => void
  page: Page
  patch: (changes: Partial<Model>) => void
  update: (t: Trip) => void
  selectTrip: (trip: Trip, page: Page, day?: number) => void
  selectCity: (cid: string) => void
  toggle: (key: string) => void
  show: (sheet: Sheet) => void
  back: () => void
  close: () => void
  go: (tab: Page) => void
  add: (v: Visit) => void
  notify: (text: string) => void
  live: ReturnType<typeof useRates>
  theme: string
  setTheme: (value: string) => void
  unsafe: boolean
  restore: (m: Model) => void
}
export const Context = createContext<AppState | null>(null)
export function useApp() {
  return useContext(Context)!
}
export function Out({
  to,
  children,
  className = 'textlink',
  title,
}: {
  to: string
  children: ReactNode
  className?: string
  title?: string
}) {
  return (
    <a href={to} className={className} title={title} rel="noopener noreferrer" target="_blank">
      {children}
    </a>
  )
}
export function Blank({
  icon,
  title,
  children,
  action,
}: {
  icon: ReactNode
  title: string
  children?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="blank">
      <div className="blank-ico">{icon}</div>
      <h2>{title}</h2>
      {children && <div>{children}</div>}
      {action}
    </div>
  )
}
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}
export const cityImage = (id: string, small = false) =>
  import.meta.env.BASE_URL + 'images/photos/' + id + (small ? '-sm' : '') + '.webp'
export const nights = (d: number) => (d === 1 ? '당일치기' : d - 1 + '박 ' + d + '일')
export const unique = <T,>(a: T[]) => [...new Set(a)]
export const flip = <T,>(a: T[], x: T) => (a.includes(x) ? a.filter((v) => v !== x) : [...a, x])
export function Chip({
  active,
  children,
  click,
  disabled = false,
}: {
  active: boolean
  children: ReactNode
  click: () => void
  disabled?: boolean
}) {
  return (
    <button
      className={'chip' + (active ? ' selected' : '')}
      type="button"
      onClick={click}
      disabled={disabled}
      aria-pressed={active}
    >
      {children}
    </button>
  )
}
export function Segmented<T extends string>({
  data,
  value,
  change,
  label,
}: {
  data: Record<T, ReactNode>
  value: T
  change: (v: T) => void
  label: string
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {(Object.keys(data) as T[]).map((k) => (
        <button key={k} type="button" aria-pressed={k === value} onClick={() => change(k)}>
          {data[k]}
        </button>
      ))}
    </div>
  )
}
