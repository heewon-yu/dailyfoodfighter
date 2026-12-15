import assert from 'node:assert/strict';
import { onRequest as air, kstWindow } from '../functions/api/air/today.js';
import { onRequest as hotel, dayWindow } from '../functions/api/hotel/today.js';

const now = Date.parse('2026-12-16T00:05:00+09:00');
const after = '2026-12-15T14:40:00.000Z'; // Yesterday 23:40 KST
const limit = '2026-12-15T03:05:00.000Z'; // Exactly 12 hours old
const airW = kstWindow(now), hotelW = dayWindow(now);
assert.equal(airW.date, '2026-12-16');
assert.equal(airW.dailyStart, '2026-12-15T15:00:00.000Z');
assert.equal(airW.start, limit);
assert.equal(hotelW.start, limit);
assert.equal(kstWindow(now + 18 * 3600000).start, kstWindow(now + 18 * 3600000).dailyStart,
  'retain the same-day air daily section even once it is more than 12 hours old');
assert.equal(dayWindow(Date.parse('2026-12-16T00:00:00+09:00') - 2000).ttl, 2);

const dates = [after, '2026-12-15T03:05:01.000Z', limit, '2026-12-15T15:05:01.000Z'];
const oldNow = Date.now, oldCaches = globalThis.caches;
try {
  Date.now = () => now;
  for (const [name, fn] of [['air', air], ['hotel', hotel]]) {
    const items = dates.map((t, key) => name === 'air' ?
      { key, checked_at: t, source: 'queue' } : { key, observedAt: t });
    if (name === 'air') items.push({ key: 4, checked_at: limit, source: 'near_term_first' });
    let hits = 0;
    globalThis.caches = { default: { match: async key => {
      assert.match(key.url, /rolling-v1/);
      hits++;
      return Response.json({ ok: true, date: '2026-12-16', items });
    } } };
    const env = { AIR_DB: {}, HOTEL_DB: {} }; // No D1 query is permitted on a cache hit.
    const response = await fn({ request: new Request('https://unit.invalid/api/' + name + '/today'), env });
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(hits, 1);
    assert.deepEqual((await response.json()).items.map(x => x.key), name === 'air' ? [0, 1, 4] : [0, 1]);
  }
} finally { Date.now = oldNow; globalThis.caches = oldCaches; }
console.log('PASS: KST midnight, precise rolling 12 hours on cache hit, and daily-section isolation');
