// Only editorially selected Wikivoyage pages. No visitor-provided query is forwarded.
export const regions = {
  'hong-kong': ['Hong Kong/Kowloon', 'Hong Kong/Central', 'Hong Kong/Wan Chai', 'Hong Kong/Lantau'],
  macau: ['Macau Peninsula', 'Taipa', 'Cotai', 'Coloane'],
  tokyo: ['Tokyo/Shinjuku', 'Tokyo/Asakusa', 'Tokyo/Shibuya', 'Tokyo/Ginza'],
  osaka: ['Osaka/Kita', 'Osaka/Minami', 'Osaka/Tennoji', 'Osaka'],
  kyoto: ['Kyoto/Central', 'Kyoto/Higashiyama', 'Kyoto/Arashiyama', 'Kyoto/North'],
  fukuoka: ['Fukuoka'],
  sapporo: ['Sapporo'],
  naha: ['Naha', 'Okinawa Island'],
  nagoya: ['Nagoya'],
  hiroshima: ['Hiroshima', 'Miyajima'],
  bangkok: [
    'Bangkok/Silom',
    'Bangkok/Sukhumvit',
    'Bangkok/Rattanakosin',
    'Bangkok/Yaowarat and Phahurat',
  ],
  'chiang-mai': ['Chiang Mai'],
  phuket: ['Phuket Town', 'Patong', 'Kata', 'Karon'],
  pattaya: ['Pattaya', 'Jomtien'],
  krabi: ['Ao Nang', 'Krabi Town', 'Rai Leh'],
  'koh-samui': ['Chaweng', 'Lamai', 'Bophut', 'Choeng Mon', 'Mae Nam'],
  hanoi: ['Hanoi', 'Hanoi/Hoan Kiem', 'Hanoi/Ba Dinh'],
  'ho-chi-minh': ['Ho Chi Minh City', 'Ho Chi Minh City/District 1'],
  'da-nang': ['Da Nang'],
  'hoi-an': ['Hoi An'],
  'nha-trang': ['Nha Trang'],
  'phu-quoc': ['Phu Quoc'],
  'da-lat': ['Dalat'],
}
export const dayMs = 86400000
const clean = (value) =>
  String(value || '')
    .replace(/<!--[^]*?-->/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\[\[(?:[^\[\]|]+\|)?([^\[\]]+)\]\]/g, '$1')
    .replace(/\[(?:https?:\/\/\S+)\s*([^\]]*)\]/gi, '$1')
    .replace(/&amp;/gi, '&')
    .replace(/&nbsp;/gi, ' ')
    .replace(/'{2,}/g, '')
    .replace(/\s+/g, ' ')
    .trim()
function field(record, k) {
  const s = record.match(new RegExp('\\|\\s*' + k + '\\s*=\\s*([^|{}\\n]*)', 'i'))?.[1]
  return clean(s)
}
export function listings(article) {
  const rev = article.revisions?.[0],
    raw = rev?.slots?.main?.content
  if (!raw || !Number.isInteger(rev.revid) || !article.title) return []
  const items = []
  // Replace the innermost formatted attributes before reading the bounded listing body.
  const text = raw
    .replace(/<!--[^]*?-->/g, '')
    .replace(/\{\{(?:lang|nowrap|small|transl)\|([^{}]{1,200})\}\}/gi, (_, inner) =>
      inner.split('|').pop(),
    )
  for (const m of text.matchAll(/\{\{\s*eat\s*\|/gi)) {
    const end = text.indexOf('}}', m.index + 5)
    if (end < 0 || end - m.index > 5000) continue
    const r = text.slice(m.index, end)
    const name = field(r, 'name'),
      address = field(r, 'address'),
      edited = field(r, 'lastedit')
    const lat = Number.parseFloat(field(r, 'lat')),
      lng = Number.parseFloat(field(r, 'long'))
    const point =
      Number.isFinite(lat) && Number.isFinite(lng) && lat > 4 && lat < 48 && lng > 95 && lng < 147
        ? { lat, lng }
        : undefined
    if (
      name.length < 2 ||
      name.length > 88 ||
      /[{}[\]<>@]|https?:|^\*|closed|폐업/i.test(name) ||
      (!point &&
        !address &&
        !['Bophut', 'Choeng Mon', 'Mae Nam', 'Lamai', 'Chaweng'].includes(article.title))
    )
      continue
    if (/permanently closed|out of business|closed permanently|no longer in business/i.test(r)) continue
    items.push({
      name,
      address: address.slice(0, 115),
      point,
      article: article.title,
      rev: rev.revid,
      edited: /^\d{4}-\d\d-\d\d$/.test(edited) ? edited : '',
    })
  }
  return items
}
export async function collectFood(city, fetcher = fetch) {
  if (!Object.hasOwn(regions, city)) throw new Error('Unknown city')
  const params = new URLSearchParams({
    action: 'query',
    titles: regions[city].join('|'),
    prop: 'revisions',
    rvslots: 'main',
    rvprop: 'ids|timestamp|content',
    format: 'json',
    formatversion: '2',
    redirects: '1',
    maxlag: '5',
  })
  const res = await fetcher('https://en.wikivoyage.org/w/api.php?' + params, {
    headers: {
      'User-Agent':
        'MoyeoTravel/1.0 (https://dailyfoodfighter.com/plan/; https://dailyfoodfighter.com/contact/)',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(7500),
  })
  if (!res.ok) throw new Error('Guide unavailable ' + res.status)
  const pages = (await res.json()).query?.pages
  if (!Array.isArray(pages)) throw new Error('Missing pages')
  const map = new Map()
  for (const page of pages)
    for (const item of listings(page)) {
      const key = item.name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
      if (key && (!map.has(key) || map.get(key).edited < item.edited)) map.set(key, item)
    }
  const items = [...map.values()]
    .sort((a, b) => b.edited.localeCompare(a.edited) || Number(!!b.point) - Number(!!a.point))
    .slice(0, 36)
  if (!items.length) throw new Error('Empty upstream result')
  return { city, items, checked: Date.now(), source: 'Wikivoyage', license: 'CC BY-SA 4.0' }
}
