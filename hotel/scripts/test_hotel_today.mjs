import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { ensureSchema } from '../../functions/_lib/hotel-calendar.js';
import { dayWindow, loadToday, observationsSql, onRequest, queueSql } from '../../functions/api/hotel/today.js';

const sqlite = new DatabaseSync(':memory:');
let reads = 0;
const db = { prepare(sql) {
  const stmt = sqlite.prepare(sql);
  return { run: () => stmt.run(), bind: (...args) => ({ all() {
    reads++;
    return { results: stmt.all(...args) };
  } }) };
} };
await ensureSchema(db);

const w = dayWindow(Date.parse('2026-12-11T03:15:00Z'));
assert.equal(w.date, '2026-12-11');
assert.equal(w.start, '2026-12-10T15:00:00.000Z');
assert.equal(dayWindow(Date.parse(w.end) - 2000).ttl, 2);
assert.equal(dayWindow(Date.parse(w.end)).date, '2026-12-12');

const appendJob = sqlite.prepare(`INSERT INTO hotel_refresh_queue
  (hotel_code, month, adults, status, requested_at, started_at, finished_at, note, updated_at)
  VALUES (?, '2027-01', ?, ?, '2026-12-11T12:00:00+09:00', '2026-12-11T12:01:00+09:00',
  '2026-12-11T12:04:00+09:00', ?, '2026-12-11T12:04:00+09:00')`);
const appendObs = sqlite.prepare(`INSERT INTO hotel_calendar_observations
  (hotel_code, stay_date, month, adults, points, reward_type, source, observed_at, updated_at)
  VALUES (?, ?, '2027-01', ?, ?, ?, ?, ?, ?)`);
const ok = 'days=30 standard=10 premium=10 soldOut=10';
const observed = '2026-12-11T03:03:00.000Z', stored = '2026-12-11T03:03:05.000Z';
appendJob.run('OSAWAWA', 2, 'done', ok);
appendJob.run('OSAWAWA', 3, 'done', ok);
appendJob.run('SELCICI', 2, 'done', 'skipped_fresh collected_at=yesterday');
appendJob.run('TYOOLOL', 2, 'failed', ok);
appendJob.run('SHAQTWA', 2, 'done', ok);
appendObs.run('OSAWAWA', '2027-01-02', 2, 150000, 'premium', 'HILTON_CDP', observed, stored);
appendObs.run('OSAWAWA', '2027-01-01', 2, 80000, 'standard', 'HILTON_CDP', observed, stored);
appendObs.run('OSAWAWA', '2027-01-03', 3, 100000, 'standard', 'HILTON_CDP', observed, stored);
appendObs.run('OSAWAWA', '2027-01-04', 2, 50000, 'standard', 'HILTON_CDP', '2026-12-10T14:59:00.000Z', '2026-12-10T14:59:01.000Z');
appendObs.run('SELCICI', '2027-01-01', 2, 50000, 'standard', 'HILTON_CDP', observed, stored);
appendObs.run('TYOOLOL', '2027-01-01', 2, 50000, 'standard', 'HILTON_CDP', observed, stored);
appendObs.run('SHAQTWA', '2027-01-01', 2, 50000, 'standard', 'HILTON_CDP', '2026-12-11T03:05:00.000Z', '2026-12-11T03:05:01.000Z');
appendObs.run('SHAQTWA', '2027-01-02', 2, 50000, 'standard', 'MANUAL', observed, stored);
assert.match(sqlite.prepare('EXPLAIN QUERY PLAN ' + observationsSql).all(w.start, w.end, 1201)[0].detail, /idx_hotel_cal_observed/);
assert.equal(sqlite.prepare(queueSql).all(1).length, 1);

const out = await loadToday(db, w);
assert.equal(out.items.length, 2);
assert.deepEqual(out.items.map(x => x.adults).sort(), [2, 3]);
const row = out.items.find(x => x.adults === 2);
assert.deepEqual([row.hotelCode, row.points, row.checkIn, row.standard, row.premium], ['OSAWAWA', 80000, '2027-01-01', true, true]);
assert.ok(!Object.hasOwn(row, 'note') && !Object.hasOwn(row, 'id'));

const originalNow = Date.now;
const memory = new Map();
globalThis.caches = { default: {
  async match(req) { return memory.get(req.url)?.clone(); },
  async put(req, response) { memory.set(req.url, response.clone()); }
} };
Date.now = () => Date.parse('2026-12-11T03:15:00Z');
try {
  const env = { HOTEL_DB: db };
  for (const search of ['?a=1', '?a=2']) {
    const response = await onRequest({ env, request: new Request('https://test.invalid/api/hotel/today' + search) });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), out);
  }
  assert.equal(reads, 4, 'two queries each for direct load and cold API; none for warm API');
  assert.equal((await onRequest({ env, request: new Request('https://test.invalid/api/hotel/today', { method: 'POST' }) })).status, 405);
  assert.equal((await onRequest({ env: {}, request: new Request('https://test.invalid/api/hotel/today') })).status, 503);
  Date.now = () => Date.parse(w.end);
  const rollover = await onRequest({ env, request: new Request('https://test.invalid/api/hotel/today') });
  assert.deepEqual(await rollover.json(), { ok: true, date: '2026-12-12', items: [], partial: false });
} finally {
  Date.now = originalNow;
  delete globalThis.caches;
}
console.log('PASS: SQLite index and scope, ingest confirmation, privacy, KST cutoff, cache reuse and API fallback');
