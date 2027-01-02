import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { listings, regions, collectFood, dayMs } from '../functions/_lib/plan/food.js'
import { onRequestGet } from '../functions/api/plan/food.js'
const article = {
  title: 'Hong Kong/Central',
  revisions: [
    {
      revid: 88,
      slots: {
        main: {
          content:
            '{{eat | name = Tasty Soup | address= 123 Road | lat=22.3 | long=114.5 |lastedit=2026-01-02}} {{eat |name = A Closed Store |address=here}} {{eat |name=Spam https://example.org |address=here}}',
        },
      },
    },
  ],
}
const success = async () => Response.json({ query: { pages: [article] } })
test('23개 도시별 식당 예비 자료와 원문 귀속', async () => {
  assert.equal(Object.keys(regions).length, 23)
  let count = 0
  for (const city of Object.keys(regions)) {
    const file = JSON.parse(await readFile('public/food/' + city + '.json', 'utf8'))
    assert.equal(file.city, city)
    assert.equal(file.source, 'Wikivoyage')
    assert.equal(file.license, 'CC BY-SA 4.0')
    assert.ok(file.checked && file.items.length)
    for (const row of file.items) assert.ok(row.rev > 0 && row.article && row.name.length > 1)
    count += file.items.length
  }
  assert.ok(count > 400)
})
test('허용 목록과 구조화된 값만 가져오고 폐업·외부 URL 제외', async () => {
  assert.equal(listings(article).length, 1)
  const feed = await collectFood('hong-kong', success)
  assert.deepEqual(feed.items[0], {
    name: 'Tasty Soup',
    address: '123 Road',
    article: article.title,
    rev: 88,
    point: { lat: 22.3, lng: 114.5 },
    edited: '2026-01-02',
  })
  await assert.rejects(collectFood('__proto__', success))
  const r = await onRequestGet({
    request: new Request('https://example.com/api/plan/food?city=outside'),
  })
  assert.equal(r.status, 400)
})
test('24시간 경과 후 재조회, 장애 시 지난 자료와 재시도 유예', async () => {
  const original = globalThis.fetch,
    prior = globalThis.caches
  let cache,
    loads = 0
  const pending = []
  globalThis.caches = {
    default: {
      put: async (k, v) => {
        cache = v.clone()
      },
      match: async (k) => cache?.clone(),
    },
  }
  const request = new Request('https://example.com/api/plan/food?city=hong-kong')
  const get = async () => {
    const resp = await onRequestGet({ request, waitUntil: (task) => pending.push(task) })
    await Promise.all(pending)
    assert.equal(resp.status, 200)
    return resp.json()
  }
  try {
    globalThis.fetch = async () => {
      loads++
      return success()
    }
    const first = await get()
    assert.equal(first.items.length, 1)
    await get()
    assert.equal(loads, 1)
    cache = Response.json({ ...first, checked: Date.now() - dayMs - 5 })
    const second = await get()
    assert.equal(loads, 2)
    cache = Response.json({ ...second, checked: Date.now() - dayMs - 5 })
    globalThis.fetch = async () => {
      loads++
      throw Error('offline')
    }
    const fallback = await get()
    assert.deepEqual(fallback.items, first.items)
    assert.ok(fallback.retryAfter > Date.now())
    await get()
    assert.equal(loads, 3)
  } finally {
    globalThis.fetch = original
    globalThis.caches = prior
  }
})
