import type { Category, City, Currency, Period, Place, Source } from './types'

// 지역별로 같은 통화·시간대를 적용하고 카드와 지도에서 공통으로 쓰는 필드를 구성한다.
export type Entry = [
  id: string,
  name: string,
  local: string,
  area: string,
  lat: number,
  lng: number,
  minutes: number,
  note: string,
  tags: string,
  period?: Period,
  source?: Source,
]
export type Brief = {
  id: string
  name: string
  en: string
  country: City['country']
  intro: string
  airport: [string, string, string, string]
  moreAirports?: City['airports']
  guide: Source
  climate: Source
  more?: Source[]
  travel: [string, string, string?][]
  duty: [string, string]
  months: [number[], number[], string, string]
  spot: Entry[]
  tour: Entry[]
  food: Entry[]
  stay: Entry[]
  shop: Entry[]
}
const locale: Record<City['country'], [Currency, string]> = {
  홍콩: ['HKD', 'Asia/Hong_Kong'],
  마카오: ['MOP', 'Asia/Macau'],
  일본: ['JPY', 'Asia/Tokyo'],
  태국: ['THB', 'Asia/Bangkok'],
  베트남: ['VND', 'Asia/Ho_Chi_Minh'],
}
export function build(b: Brief): City {
  const [currency, zone] = locale[b.country],
    [best, caution, good, avoid] = b.months
  const [code, name, transfer, url] = b.airport
  const places = (Object.keys({ spot: 0, tour: 0, food: 0, stay: 0, shop: 0 }) as Category[]).flatMap(
    (category) =>
      b[category].map<Place>(
        ([id, name, local, area, lat, lng, minutes, note, tags, period = 'both', source]) => ({
          id,
          name,
          local,
          area,
          lat,
          lng,
          minutes,
          note,
          tags: tags.split('|'),
          period,
          category,
          source,
        }),
      ),
  )
  return {
    id: b.id,
    name: b.name,
    en: b.en,
    country: b.country,
    intro: b.intro,
    currency,
    zone,
    airports: [{ code, name, transfer, url }, ...(b.moreAirports || [])],
    transport: b.travel.map(([title, text, url]) => ({ title, text, url })),
    dutyFree: { text: b.duty[0], url: b.duty[1] },
    season: { best, caution, good, avoid },
    places,
    sources: [b.guide, b.climate, ...(b.more || [])],
  }
}
export const mic = (path: string): Source => [
  '미쉐린 가이드에서 확인',
  'https://guide.michelin.com/en/' + path,
]
export const acc = (code: string): Source => [
  '아코르 호텔과 후기',
  'https://all.accor.com/hotel/' + code + '/index.ko.shtml',
]
export const jpClimate: Source = [
  '일본 기상청 평년값',
  'https://www.data.jma.go.jp/stats/en/normal/normal.html',
]
export const thClimate: Source = [
  '태국 기상청 기후 통계',
  'https://ubonmet.tmd.go.th/files/MetInfo/climate_normal.pdf',
]
export const vnClimate: Source = [
  '베트남 관광청 기후 안내',
  'https://vietnam.travel/things-to-do/weather-and-climate-vietnam/',
]
