import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MockD1 } from '../air-d1/fake-d1.mjs';
import { ensureSchema, latestRequest, monthFreshness, queueCounts } from '../../functions/_lib/hotel-calendar.js';

const db = new MockD1();
const raw = db.db;
const HOUR = 3600000;
const now = Date.now();
const iso = ms => new Date(ms).toISOString();
const month = '2027-01';
const otherMonth = '2027-02';
const cutoff = iso(now - 12 * HOUR);
const since24 = iso(now - 24 * HOUR);

db.exec(fs.readFileSync(new URL('../../functions/api/hotel/schema.sql', import.meta.url), 'utf8'));
// Seed the legacy queue before ensureSchema, to exercise index creation on existing data.
raw.exec("CREATE TABLE hotel_refresh_queue (id INTEGER PRIMARY KEY AUTOINCREMENT, hotel_code TEXT NOT NULL, month TEXT NOT NULL, adults INTEGER NOT NULL DEFAULT 2, status TEXT NOT NULL DEFAULT 'pending', retry_count INTEGER NOT NULL DEFAULT 0, reason TEXT, note TEXT, requester TEXT, requested_at TEXT NOT NULL, started_at TEXT, finished_at TEXT, updated_at TEXT NOT NULL); CREATE INDEX idx_hotel_refresh_queue_status ON hotel_refresh_queue (status, requested_at); CREATE UNIQUE INDEX idx_hotel_refresh_queue_active ON hotel_refresh_queue (hotel_code, month, adults) WHERE status IN ('pending','processing');");
const add = raw.prepare("INSERT INTO hotel_refresh_queue (hotel_code, month, adults, status, note, requested_at, finished_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
const row = (code, h, { adults = 2, scope = month, status = 'done', note = null } = {}) => {
  const t = iso(now - h * HOUR);
  return Number(add.run(code, scope, adults, status, note, t, ['done','failed'].includes(status) ? t : null, t).lastInsertRowid);
};
raw.exec('BEGIN');
for (let i = 0; i < 3000; i++) row('T' + String(i % 60).padStart(5, '0'), 30 + (i % 31));
raw.exec('COMMIT');
const old = row('TARGET', 14);
row('TARGET', 1, { note: 'skipped_fresh_server' });
row('TARGET', 1, { adults: 3 });
row('TARGET', 1, { scope: otherMonth });
const pending = row('TARGET', .25, { status: 'pending' });
row('FAILED', 2, { status: 'failed' });
row('EDGE', 12);
row('IN', 11.99);
row('OUT', 12.01);
row('PROCESS', .5, { status: 'processing' });

const oldRequested = raw.prepare("EXPLAIN QUERY PLAN SELECT COUNT(*) FROM hotel_refresh_queue WHERE requested_at >= ?").all(since24);
assert.match(oldRequested.map(r => r.detail).join(' '), /SCAN hotel_refresh_queue/);
await ensureSchema(db);
assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM hotel_refresh_queue').get().n, 3010);
function explain(q, args) {
  return raw.prepare('EXPLAIN QUERY PLAN ' + q).all(...args).map(r => r.detail).join(' | ');
}
const traces = [];
const originalPrepare = db.prepare.bind(db);
db.prepare = sql => {
  const statement = originalPrepare(sql);
  const originalBind = statement.bind.bind(statement);
  statement.bind = (...args) => {
    traces.push({ sql, args, plan: explain(sql, args) });
    return originalBind(...args);
  };
  return statement;
};
assert.equal((await latestRequest(db, 'TARGET', month, 2)).id, pending);
assert.equal(Number(raw.prepare('SELECT id FROM hotel_refresh_queue WHERE id = ?').get(old).id), old);
let f = await monthFreshness(db, 'TARGET', month, 2, now);
assert.equal(f.fresh, false);
assert.equal(f.collected_at, iso(now - 14 * HOUR));
assert.equal((await monthFreshness(db, 'TARGET', otherMonth, 2, now)).fresh, true);
assert.equal((await monthFreshness(db, 'TARGET', month, 3, now)).fresh, true);
assert.equal((await monthFreshness(db, 'EDGE', month, 2, now)).fresh, false);
assert.equal((await monthFreshness(db, 'IN', month, 2, now)).fresh, true);
assert.equal((await monthFreshness(db, 'OUT', month, 2, now)).fresh, false);
assert.equal((await monthFreshness(db, 'NONE', month, 2, now)).collected_at, null);

raw.prepare("INSERT INTO hotel_calendar_observations (hotel_code,stay_date,month,adults,observed_at,updated_at) VALUES (?,?,?,?,?,?)")
  .run('OBS', '2027-01-02', month, 2, iso(now - HOUR), iso(now - HOUR));
const start = traces.length;
f = await monthFreshness(db, 'OBS', month, 2, now);
assert.equal(f.fresh, true);
assert.equal(f.rows, 1);
assert.equal(traces.slice(start).filter(t => t.sql.includes('idx_hotel_queue_scope_checked')).length, 1, 'fresh observation does not seek historical completion');

const counts = await queueCounts(db);
assert.deepEqual(counts, {
  pending: 1, processing: 1,
  requested_24h: 10, done_24h: 7, failed_24h: 1, fresh_policy: 'rolling_12h'
});
const queueTraces = traces.filter(t => t.sql.includes('hotel_refresh_queue'));
assert.ok(queueTraces.length > 10);
for (const t of queueTraces) {
  assert.match(t.plan, /SEARCH hotel_refresh_queue/);
  assert.doesNotMatch(t.plan, /SCAN|TEMP B-TREE/);
}
assert.ok(queueTraces.some(t => t.plan.includes('idx_hotel_queue_scope_latest')));
assert.ok(queueTraces.some(t => t.plan.includes('idx_hotel_queue_scope_checked') && t.args.includes(cutoff) && t.plan.includes('finished_at>?')));
assert.ok(queueTraces.some(t => t.plan.includes('idx_hotel_queue_requested') && t.plan.includes('requested_at>?')));
assert.equal(queueTraces.filter(t => t.plan.includes('idx_hotel_queue_status_finished') && t.plan.includes('finished_at>?')).length, 2);
console.log('PASS: 3,010-row queue uses indexed scope and time windows; 12h boundary, historical fallback, fake skip exclusion, request scope and counters preserved.');


const monthSoon = new Date(now + 40 * 86400000).toISOString().slice(0, 7);
raw.prepare("INSERT INTO hotel_master(hotel_code,name,brand,city) VALUES(?,?,?,?)")
  .run('SELCICI', 'Conrad Seoul', 'co', 'Seoul');

const token = 'hotel-test-token';
const env = { HOTEL_DB: db, HOTEL_INGEST_TOKEN: token };
const admin = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
const scope = { hotelCode: 'SELCICI', month: monthSoon, adults: 2 };
const url = 'https://example.test/api/hotel';
const make = (path, body, headers = {}) => new Request(url + path, body === undefined
  ? { headers } : { method: 'POST', headers, body: JSON.stringify(body) });
const payload = async res => {
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.ok, true);
  return body;
};
const requestApi = await import('../../functions/api/hotel/refresh-request.js');
const workerApi = await import('../../functions/api/hotel/refresh-queue.js');
// Set aside synthetic active fixture rows before testing the real request/claim/report route.
raw.exec("UPDATE hotel_refresh_queue SET status = 'failed' WHERE status IN ('pending', 'processing')");
const startApi = traces.length;
const queued = await payload(await requestApi.onRequestPost({ request: make('/refresh-request', scope), env }));
assert.equal(queued.status, 'queued');
const id = queued.item.id;
const dupe = await payload(await requestApi.onRequestPost({ request: make('/refresh-request', scope), env }));
assert.equal(dupe.status, 'deduped');
assert.equal(dupe.item.id, id);
const getPath = '/refresh-request?' + new URLSearchParams(scope);
assert.equal((await payload(await requestApi.onRequestGet({ request: make(getPath), env }))).status, 'pending');
const callWorker = (body, path = '/refresh-queue') => workerApi[body === undefined ? 'onRequestGet' : 'onRequestPost']({
  request: make(path, body, admin), env
});
const peek = await payload(await callWorker(undefined, '/refresh-queue?peek=1'));
assert.equal(peek.pending[0].id, id);
assert.equal(peek.pending[0].status, 'pending');
const claim = await payload(await callWorker());
assert.equal(claim.item.id, id);
assert.equal(claim.item.status, 'processing');
assert.equal(claim.fresh.fresh, false);
const retry = await payload(await callWorker({ id, status: 'failed', reason: 'test retry' }));
assert.equal(retry.requeued, true);
assert.equal((await payload(await callWorker())).item.id, id);
const report = await payload(await callWorker({ id, status: 'done', note: 'test success' }));
assert.equal(report.item.status, 'done');
const polled = await payload(await requestApi.onRequestGet({ request: make(getPath), env }));
assert.equal(polled.status, 'done');
assert.equal(polled.fresh.fresh, true);
assert.equal((await payload(await requestApi.onRequestPost({ request: make('/refresh-request', scope), env }))).status, 'fresh_enough');
assert.equal((await payload(await callWorker())).item, null);
for (const t of traces.slice(startApi).filter(t => t.sql.includes('hotel_refresh_queue') && /^(SELECT|UPDATE)/i.test(t.sql.trim()))) {
  assert.doesNotMatch(t.plan, /SCAN hotel_refresh_queue/, t.sql + '\n' + t.plan);
}
console.log('PASS: public request, dedupe, polling, worker peek, claim, failed retry, completion and empty poll keep their API contract without a full queue scan.');
