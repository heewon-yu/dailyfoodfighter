export const currencies = [
  'HKD',
  'MOP',
  'JPY',
  'THB',
  'VND',
  'KRW',
  'USD',
  'EUR',
  'CNY',
  'TWD',
  'SGD',
] as const
export type Currency = (typeof currencies)[number]
export type Category = 'spot' | 'tour' | 'food' | 'stay' | 'shop'
export type Period = 'day' | 'night' | 'both'
export type Source = [label: string, url: string]
export type Place = {
  id: string // stable lowercase ascii slug, unique within city
  name: string // Korean
  local: string // local or English business/place name for Maps
  area: string // Korean district / area
  category: Category
  period: Period
  lat: number
  lng: number
  minutes: number // recommended visit time
  note: string // practical specific recommendation, one or two sentences
  tags: string[] // concise, Korean, 1-3
  source?: Source // e.g. Michelin individual listing or brand site
}
export type City = {
  id: string
  name: string
  en: string
  country: '홍콩' | '마카오' | '일본' | '태국' | '베트남'
  currency: Currency
  zone: string // IANA
  intro: string // one short, original Korean sentence
  airports: { code: string; name: string; transfer: string; url: string }[]
  transport: { title: string; text: string; url?: string }[]
  season: { best: number[]; caution: number[]; good: string; avoid: string }
  dutyFree: { text: string; url: string }
  sources: Source[]
  places: Place[]
}
