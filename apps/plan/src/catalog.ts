import { hongKong, macau } from './data/harbour'
import { japan } from './data/japan'
import { thailand } from './data/thailand'
import { vietnam } from './data/vietnam'
import type { City, Place } from './data/types'
import { keyFor } from './core'
export const cities: City[] = [hongKong, macau, ...japan, ...thailand, ...vietnam]
export const cityById = Object.fromEntries(cities.map((c) => [c.id, c])) as Record<string, City>
export const allPlaces = cities.flatMap((c) => c.places.map((p) => ({ c, p, key: keyFor(c, p) })))
export type Item = { c: City; p: Place; key: string }
export const byKey = new Map(allPlaces.map((item) => [item.key, item]))
export const cityLabel = (ids: string[]) =>
  ids
    .map((i) => cityById[i]?.name)
    .filter(Boolean)
    .join(' · ')
export const altNames: Record<string, string> = {
  macau: '마까오 macao 澳門',
  'hong-kong': 'hongkong hk 香港',
  naha: '나하 오키나와',
  phuket: '푸켓 푸켙',
  'da-nang': 'danang',
  'nha-trang': '나짱 냐짱 나트랑',
  'ho-chi-minh': '호치민 사이공 saigon',
  'koh-samui': '꼬사무이 사무이섬',
  kyoto: '교또 京都',
  osaka: '오오사카 大阪',
  tokyo: '동경 도쿄 東京',
}
export const norm = (s: string) =>
  s
    .normalize('NFC')
    .toLocaleLowerCase()
    .replace(/[-\s,·()]/g, '')
export const searchCity = (c: City, q: string) =>
  norm(
    [c.name, c.en, c.country, c.id, altNames[c.id], ...c.airports.flatMap((a) => [a.code, a.name])].join(
      ' ',
    ),
  ).includes(norm(q))
