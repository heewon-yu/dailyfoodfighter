import type { Category, City, Period, Place, Source } from '../types'

type ThaiCity = Omit<City, 'country' | 'currency' | 'zone'>
export function city(data: ThaiCity, climatePage: number): City {
  return {
    ...data,
    country: '태국',
    currency: 'THB',
    zone: 'Asia/Bangkok',
    sources: [
      ...data.sources,
      [
        '태국 기상청 · 월별 기후 통계',
        'https://ubonmet.tmd.go.th/files/MetInfo/climate_normal.pdf#page=' + climatePage,
      ],
      ['지도 위치 참고 · OpenStreetMap 기여자', 'https://www.openstreetmap.org/copyright'],
    ],
  }
}

// 숙소는 체크인과 짐 정리, 투어는 표시한 출발점에서 시작하는 권장 시간이다.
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

const guideAreas = {
  bkk: 'bangkok-region/bangkok',
  cnx: 'chiang-mai-region/chiang-mai',
  hkt: 'phuket-region/phuket',
  pty: 'chon-buri-region/chon-buri_2758557',
  usm: 'cchanghwad-suraasdrthaanii/koh-samui_7770005',
}

export function michelin(area: keyof typeof guideAreas, restaurant: string): Source {
  return [
    '미쉐린 가이드 · 매장 정보',
    'https://guide.michelin.com/en/' + guideAreas[area] + '/restaurant/' + restaurant,
  ]
}

export function tat(path: string): Source {
  return ['태국관광청', 'https://www.tourismthailand.org/' + path]
}

export function accor(code: string): Source {
  return ['아코르 · 객실과 투숙 후기', 'https://all.accor.com/hotel/' + code + '/index.en.shtml']
}

export const railway = 'https://dticket.railway.co.th/DTicketPublicWeb/home/Home'
export const dutyPickup = 'https://www.kingpower.com/en/content/airport-pick-up'
export const pattayaBus = 'https://airportpattayabus.com/airport-jomtien/'
export const seaGuide: Source = [
  '태국관광청 · 해안별 여행 시기',
  'https://www.tourismthailand.org/Articles/year-round-trips-to-the-beautiful-seas-around-thailand',
]
