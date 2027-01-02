import type { Category, City, Period, Place, Source } from '../types'

type VietnamCity = Omit<City, 'country' | 'currency' | 'zone'>
const climate: Source = [
  '베트남 관광청 · 지역별 기후',
  'https://vietnam.travel/things-to-do/weather-and-climate-vietnam/',
]
const coordinates: Source = ['© OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright']

export function city(data: VietnamCity): City {
  return {
    ...data,
    country: '베트남',
    currency: 'VND',
    zone: 'Asia/Ho_Chi_Minh',
    sources: [...data.sources, climate, coordinates],
  }
}

// 소요 시간은 권장 체류 시간이다. 숙소는 체크인, 투어는 출발점부터 돌아보는 시간을 뜻한다.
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
  source?: Source,
): Place {
  return {
    id,
    name,
    local,
    area,
    category,
    period,
    lat,
    lng,
    minutes,
    note,
    tags,
    ...(source && { source }),
  }
}

export const railway = 'https://dsvn.vn/'
export const centralGuide = 'https://vietnam.travel/place-to-go/south-central-coast-central-highlands/'
export const danangAccess =
  'https://danangfantasticity.com/en/travel-information/guide-for-visitors-arriving-at-and-departing-from-da-nang-international-airport'
export const danangDuty = 'https://danangairport.vn/aht/aht-commercial-services'
export const danangBus =
  'https://danangfantasticity.com/xe-buyt-da-nang-2026-tong-hop-tuyen-lo-trinh-gia-ve-va-cach-di-chuyen'
export const danangRail = 'https://ketnoidisan.dsvn.vn/'

const michelinCity = {
  hanoi: 'ha-noi/ha-noi_2974158',
  saigon: 'ho-chi-minh/ho-chi-minh_2978179',
  danang: 'da-nang-region/da-nang_2984390',
}

export function michelin(cityId: keyof typeof michelinCity, restaurant: string): Source {
  return [
    '미쉐린 가이드 · 매장 정보',
    'https://guide.michelin.com/en/' + michelinCity[cityId] + '/restaurant/' + restaurant,
  ]
}

export function accor(id: string): Source {
  return ['아코르 · 객실과 투숙 후기', 'https://all.accor.com/hotel/' + id + '/index.ko.shtml']
}
