import { collectFood, regions, dayMs } from '../../_lib/plan/food.js'
const pending = new Map()
const json = (data, status = 200, ttl = 1800) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=' + ttl,
    },
  })
export async function onRequestGet({ request, waitUntil }) {
  const url = new URL(request.url)
  const city = url.searchParams.get('city') || ''
  if (!Object.hasOwn(regions, city)) return json({ error: 'unsupported_city' }, 400, 0)
  const key = new Request(new URL('/api/plan/food?city=' + city + '&v=1', url.origin))
  const cache = caches.default
  const previous = await cache
    .match(key)
    .then((r) => r?.json())
    .catch(() => null)
  const age = Date.now() - (previous?.checked || 0)
  if (previous && (age < dayMs || Date.now() < previous.retryAfter))
    return json(
      previous,
      200,
      previous.retryAfter ? 300 : Math.min(1800, Math.ceil((dayMs - age) / 1000)),
    )
  try {
    let task = pending.get(city)
    if (!task) {
      task = collectFood(city).finally(() => pending.delete(city))
      pending.set(city, task)
    }
    const data = await task
    if (previous?.items?.length >= 5 && data.items.length < previous.items.length / 3)
      throw new Error('Partial feed')
    waitUntil(cache.put(key, json(data, 200, 30 * 86400)).catch(() => {}))
    return json(data)
  } catch {
    const retryAfter = Date.now() + 3600000
    const fallback = previous?.items?.length
      ? { ...previous, retryAfter }
      : { city, retryAfter, checked: 0, items: [], error: 'source_unavailable' }
    waitUntil(
      cache.put(key, json(fallback, 200, previous?.items?.length ? 30 * 86400 : 3600)).catch(() => {}),
    )
    return json(fallback, 200, 300)
  }
}
