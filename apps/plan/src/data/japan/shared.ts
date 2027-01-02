import type { Category, City, Period, Place, Source } from '../types'

type JapanCity = Omit<City, 'zone' | 'currency' | 'country'>
const climate: Source = [
  '일본 기상청 월별 평년값',
  'https://www.data.jma.go.jp/stats/en/normal/normal.html',
]

export function city(data: JapanCity): City {
  return {
    ...data,
    country: '일본',
    currency: 'JPY',
    zone: 'Asia/Tokyo',
    sources: [...data.sources, climate],
  }
}

// minutes refers to a suggested visit or check-in break, not opening times or a night's stay.
export function place(
  id: string,
  name: string,
  local: string,
  area: string,
  category: Category,
  period: Period,
  lat: number,
  lng: number,
  minutes: number,
  note: string,
  tags: string[],
  source: Source,
): Place {
  return { id, name, local, area, category, period, lat, lng, minutes, note, tags, source }
}

export const taxi = 'https://www.japan.travel/en/plan/getting-around/taxis/'
export const kansai = 'https://www.kansai-airport.or.jp/en/access/from-airport/train'
export const kixShopping = 'https://www.kansai-airport.or.jp/en/shop/s147'
export const seasonal: Source = ['일본정부관광국 계절 안내', 'https://www.japan.travel/en/plan/weather/']
export const rain: Source = ['일본정부관광국 장마 안내', 'https://www.japan.travel/en/guide/june/']
