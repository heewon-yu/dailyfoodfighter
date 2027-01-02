import { z } from 'zod'
import { currencies } from './data/types'
import { byKey, cityById } from './catalog'
import { spendCats, payments, isDate, initial, type Model } from './core'
export const storageName = 'moyeo.travel.v1'
const city = z.string().refine((s) => Object.hasOwn(cityById, s))
const key = z.string().refine((s) => byKey.has(s))
const date = z.string().refine(isDate)
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const money = z.number().min(0).max(1e14)
const rate = z.number().gt(0).max(1e8)
const uid = z.string().min(1).max(75)
const short = z.string().trim().min(1).max(140)
const note = z.string().max(4000)
const visit = z.object({
  id: uid,
  key: key.optional(),
  city,
  name: short,
  local: z.string().max(380),
  point: z.object({ lat: z.number().gte(-90).lte(90), lng: z.number().gte(-180).lte(180) }).optional(),
  duration: z.int().min(0).max(1440),
  note,
  time: z.union([clock, z.literal('')]),
  pinned: z.boolean(),
  earliest: clock.optional(),
  legMinutes: z.int().min(0).max(1440).optional(),
})
const edge = z.object({
  min: z.int().min(0).max(100000),
  km: z.number().min(0).max(1e6),
  via: note,
  source: z.enum(['osrm', 'estimate', 'personal', 'transfer', 'unknown']),
})
const day = z.object({
  id: uid,
  start: clock,
  until: clock.optional(),
  note,
  city: city.optional(),
  mode: z.enum(['walking', 'transit', 'driving']).optional(),
  visits: z.array(visit).max(100),
  route: z
    .object({ signature: z.string().max(30000), edges: z.array(edge).max(100), checked: z.number() })
    .optional(),
})
const expense = z.object({
  id: uid,
  title: short,
  date,
  cat: z.enum(spendCats),
  amount: money,
  currency: z.enum(currencies),
  rate,
  krw: money.optional(),
  basis: short,
  method: z.enum(payments),
  payer: short,
  split: z.array(short).min(1).max(40),
  memo: note,
})
const distinct = (s: string[]) => new Set(s).size === s.length
const trip = z
  .object({
    id: uid,
    name: short,
    cities: z.array(city).min(1).max(23).refine(distinct),
    start: date,
    budget: money,
    days: z.array(day).min(1).max(60),
    members: z.array(short).min(1).max(40).refine(distinct),
    expenses: z.array(expense).max(15000),
    checklist: z.array(z.object({ id: uid, title: short, done: z.boolean() })).max(500),
  })
  .refine(
    (t) =>
      t.expenses.every(
        (e) =>
          t.members.includes(e.payer) &&
          e.split.every((s) => t.members.includes(s)) &&
          distinct(e.split) &&
          Number.isSafeInteger(e.krw ?? Math.round(e.amount * e.rate)),
      ) &&
      distinct(t.days.map((d) => d.id)) &&
      distinct(t.days.flatMap((d) => d.visits.map((v) => v.id))) &&
      distinct(t.expenses.map((x) => x.id)) &&
      distinct(t.checklist.map((k) => k.id)),
  )
const model = z
  .object({
    version: z.literal(1),
    city,
    saved: z.array(key).refine(distinct),
    trips: z.array(trip).max(500),
    active: z.string(),
    manual: z.partialRecord(z.enum(currencies), rate),
    origin: z.string().regex(/^[A-Z]{3}$/),
  })
  .refine(
    (m) => distinct(m.trips.map((t) => t.id)) && (!m.active || m.trips.some((t) => t.id === m.active)),
  )
export function readBackup(content: string): Model {
  return model.parse(JSON.parse(content))
}
export function loadModel(): { data: Model; error: boolean } {
  try {
    const raw = localStorage.getItem(storageName)
    return { data: raw ? readBackup(raw) : initial, error: false }
  } catch {
    return { data: initial, error: true }
  }
}
export function saveModel(data: Model) {
  localStorage.setItem(storageName, JSON.stringify(data))
}
