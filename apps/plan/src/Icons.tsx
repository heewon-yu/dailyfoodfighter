import { useId } from 'react'
import type { Guide } from './store'
export const guides: Record<Guide, string> = {
  flight: '항공편',
  transport: '현지 교통',
  season: '여행 시기',
  see: '관광·투어',
  food: '맛집',
  stay: '숙소',
  shop: '쇼핑·면세',
  exchange: '환율',
}
const palette: Record<Guide, string[]> = {
  flight: ['#76BEFF', '#1966ed', '#c1e6ff', '#67baff'],
  transport: ['#3cdbc7', '#019a8e', '#394d7a', '#1b325f'],
  season: ['#ffdb5c', '#ff9f15', '#a4d9ff', '#5d9ff8'],
  see: ['#9879ff', '#653fe0', '#ffcf54', '#ff9d20'],
  food: ['#ff9869', '#ef4a36', '#ffda69', '#ffab1b'],
  stay: ['#7db3ff', '#3c6ff6', '#72e0ff', '#0085c9'],
  shop: ['#ff95b7', '#f1457c', '#ffd36a', '#ff972c'],
  exchange: ['#ffde60', '#ffac16', '#71dcb8', '#11b47d'],
}
export function Illustration({ type }: { type: Guide }) {
  const k = useId(),
    [x, y, b, c] = palette[type]
  const fg = 'url(#f' + k + ')',
    bg = 'url(#b' + k + ')'
  return (
    <svg
      className={'illustration ico-' + type}
      width="50"
      height="50"
      viewBox="0 0 56 56"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={'f' + k} x1="0" y1="0" x2=".55" y2="1">
          <stop stopColor={x} />
          <stop offset="1" stopColor={y} />
        </linearGradient>
        <linearGradient id={'b' + k} x1="0" y1="0" x2=".6" y2="1">
          <stop stopColor={b} />
          <stop offset="1" stopColor={c} />
        </linearGradient>
      </defs>
      {type === 'flight' ? (
        <g>
          <path d="M29 17 9 13l-5 4 18 10zm9 8 2 20-5 5-7-20z" fill={fg} />
          <path
            d="m12 36-7-.8-2 2.2 8 4.6 4 8 3-2-.8-7L46 18.6C52 13.8 53.7 6.7 50.3 5.4c-3.8-1.5-10.1 2-14.1 6.1Z"
            fill={bg}
          />
          <path d="M12 36 37 11c4.5-4.7 10.5-6.5 12.9-5.5L13 40z" fill="#e9f7ff" />
          <path d="m9.5 34.8-5-.8L2 36l9 6 4.5 9 3-3-1.6-7.4 3.6-6.7z" fill={fg} />
          <path d="M41 12q3.8 0 4 4" stroke="#2166d3" strokeWidth="3.4" strokeLinecap="round" />
        </g>
      ) : type === 'transport' ? (
        <g>
          <path
            d="m18 40-7 10m27-10 7 10M14 47h28"
            stroke="#34456b"
            strokeWidth="3.8"
            strokeLinecap="round"
          />
          <rect x="9" y="5" width="38" height="39" rx="10" fill={fg} />
          <path d="M13 20c0-3 2-5 5-5h20c3 0 5 2 5 5v8H13Z" fill={bg} />
          <path d="M15 26v-6a3 3 0 013-3h11L20 26" fill="#6782a9" />
          <path d="M23 10h10" stroke="white" strokeWidth="3" strokeLinecap="round" />
          <circle cx="18" cy="35.5" r="3.3" fill="#fff8ce" />
          <circle cx="38" cy="35.5" r="3.3" fill="#fff8ce" />
          <path d="M28 15v13" stroke="#26c3b4" strokeWidth="2.6" />
        </g>
      ) : type === 'season' ? (
        <g>
          <path
            d="M34 3v4m0 30v4M15 22h4m30 0h4M20.5 8.5l3 3m21 21 3 3m0-27-3 3m-21 21-3 3"
            stroke="#ffb72b"
            strokeWidth="3.8"
            strokeLinecap="round"
          />
          <circle cx="34" cy="22" r="11.5" fill={fg} />
          <path d="M11 47a8.5 8.5 0 010-17 12 12 0 0123.2 1A8 8 0 0136 47Z" fill={bg} />
          <path d="M13 34c1-6 4-9 9-9" stroke="#cceaff" strokeWidth="3.5" strokeLinecap="round" />
        </g>
      ) : type === 'see' ? (
        <g>
          <rect x="16" y="10" width="31" height="34" rx="6" fill={bg} transform="rotate(16 31 27)" />
          <g transform="rotate(-12 24 30)">
            <path
              d="M7 17a5 5 0 015-5h24a5 5 0 015 5v16c-4 0-4 7 0 7v3a5 5 0 01-5 5H12a5 5 0 01-5-5v-3c4 0 4-7 0-7Z"
              fill={fg}
            />
            <path
              d="M15 36.5h18"
              stroke="#b3a1ff"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeDasharray="3 4"
            />
            <path
              d="m24 16 2.8 5.3 5.8.8-4.2 4.1 1 5.8-5.4-2.7-5.4 2.7 1-5.8-4.2-4.1 5.8-.8z"
              fill="white"
            />
          </g>
        </g>
      ) : type === 'food' ? (
        <g>
          <path d="m27 24 18-20m-9 20 16-13" stroke="#8a5339" strokeLinecap="round" strokeWidth="3.4" />
          <path d="M8 29s-1-12 12-12 16 10 16 10l8 3Z" fill={bg} />
          <path
            d="M13 26q4-10 12-4m-6 4q3-4 7 0"
            stroke="#ffef9b"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path d="M26 28q-6-10 8-12 13-1 9 12" fill="#fff2cf" />
          <circle cx="35" cy="24" r="5" fill="#ffae1e" />
          <path d="M5 27h46q-2.5 19-23 19T5 27" fill={fg} />
          <path d="M21 46h14" stroke="#e24c3a" strokeWidth="6" strokeLinecap="round" />
          <path d="M6 27h44" stroke="#ff8053" strokeWidth="4" strokeLinecap="round" />
          <path d="M11 32h34" stroke="#fff3d8" strokeWidth="2.3" strokeLinecap="round" />
        </g>
      ) : type === 'stay' ? (
        <g>
          <rect x="31" y="17" width="18" height="32" rx="3" fill={bg} />
          <rect x="7" y="7" width="31" height="42" rx="4" fill={fg} />
          <path d="M19 12v8m7-8v8m-7-4h7" stroke="white" strokeWidth="3.4" strokeLinecap="round" />
          {[13, 21, 29, 41].map((i) => (
            <path
              key={i}
              d={'M' + i + ' 26v2m0 5v2'}
              stroke="#e7fbff"
              strokeLinecap="round"
              strokeWidth="3.6"
            />
          ))}
          <path d="M17 49v-9h11v9" fill="#2c509e" />
          <path d="M16 40h13" stroke="#ffcf4e" strokeWidth="3" strokeLinecap="round" />
        </g>
      ) : type === 'shop' ? (
        <g>
          <path d="M30 22v-6a7 7 0 0114 0v6" stroke="#dc831d" strokeWidth="3.4" />
          <path d="M25 17h23l4 26H23Z" fill={bg} />
          <path d="M8 15h28l4 30c0 2-1 4-4 4H8q-4 0-4-4z" fill={fg} />
          <path d="M15 20v-8a7 7 0 0114 0v8" stroke="#bc356a" strokeWidth="3.6" strokeLinecap="round" />
          <path d="M22 39c-2-2-10-6-6-11 2-2 5-1 6 1 1-2 4-3 6-1 4 5-4 9-6 11" fill="#fff1f4" />
        </g>
      ) : (
        <g>
          <rect x="5" y="9" width="39" height="26" rx="5" fill={bg} transform="rotate(-10 24 22)" />
          <path d="m11 17 25-4m-23 15 23-4" stroke="#b1f6de" strokeWidth="2.3" strokeLinecap="round" />
          <circle cx="22" cy="21" r="6.8" fill="#cffbea" />
          <circle cx="35" cy="34" r="16.5" fill={fg} />
          <circle cx="35" cy="34" r="13" stroke="#ffec95" strokeWidth="1.9" />
          <path
            d="m27 29 4 11 4-11 4 11 4-11m-17 5h18"
            stroke="#a9650b"
            strokeWidth="2.4"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </g>
      )}
    </svg>
  )
}
