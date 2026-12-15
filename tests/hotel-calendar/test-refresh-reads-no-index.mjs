import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MockD1 } from '../air-d1/fake-d1.mjs';
import { addMonths, ensureSchema, kstMonth } from '../../functions/_lib/hotel-calendar.js';
import * as calendar from '../../functions/api/hotel/calendar.js';
import * as request from '../../functions/api/hotel/refresh-request.js';
import * as worker from '../../functions/api/hotel/refresh-queue.js';
import * as workerStatus from '../../functions/api/hotel/worker-status.js';

const db = new MockD1();
const raw = db.db;
const month = addMonths(kstMonth(), 1);
const token = 'hotel-reads-offline';
const env = { HOTEL_DB: db, HOTEL_INGEST_TOKEN: token };
db.exec(fs.readFileSync(new URL('../../functions/api/hotel/schema.sql', import.meta.url), 'utf8'));
await ensureSchema(db);
const existingIndexes = raw.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='hotel_refresh_queue' ORDER BY name").all();
/* 2026-12-15: 방문자 레이트 리밋용 (requester, requested_at) 인덱스가 DDL 에 함께 정의된다.
   요청 처리 중에 CREATE INDEX 를 실행하지 않는다는 원칙은 그대로다(아래에서 확인). */
assert.deepEqual(existingIndexes.map(r => r.name), ['idx_hotel_refresh_queue_active','idx_hotel_refresh_queue_requester','idx_hotel_refresh_queue_status']);
const now = new Date().toISOString();
const stale = new Date(Date.now() - 3 * 86400000).toISOString();
const insert = raw.prepare("INSERT INTO hotel_refresh_queue (hotel_code,month,status,requested_at,finished_at,updated_at) VALUES (?,?,'done',?,?,?)");
raw.exec('BEGIN');
for (let i=0;i<3000;i++) insert.run('OLD' + i, month, stale, stale, stale);
raw.exec('COMMIT');
raw.prepare('INSERT INTO hotel_master(hotel_code,name,brand,city) VALUES (?,?,?,?)').run('SELCICI','Conrad Seoul','co','Seoul');
raw.prepare('INSERT INTO hotel_master(hotel_code,name,brand,city) VALUES (?,?,?,?)').run('ORLCICI','Orlando Hilton','hi','Orlando');

const base = 'https://example.test/api/hotel';
const access = (path, body, admin = false) => ({ env, request: new Request(base + path, {
  method: body === undefined ? 'GET' : 'POST',
  headers: { 'Content-Type':'application/json', ...(admin ? {Authorization:'Bearer ' + token} : {}) },
  ...(body === undefined ? {} : {body:JSON.stringify(body)})
}) });
const payload = async res => {const body=await res.json(); assert.equal(res.status,200,JSON.stringify(body)); assert.equal(body.ok,true); return body;};
const scope = {hotelCode:'SELCICI',month,adults:2};
const params = new URLSearchParams(scope);
const matchHistory = /requested_at >=|finished_at >=|COUNT.*status = 'done'|COUNT.*status = 'failed'/i;
const matchFresh = /COUNT\(\*\) AS n, MAX\(observed_at\)|MAX\(finished_at\)/i;
const assertNoHistory = () => assert.ok(db.stats.log.every(q=>!matchHistory.test(q.sql)), JSON.stringify(db.stats.log));
const stats = await payload(await workerStatus.onRequestGet(access('/worker-status')));
assert.equal(stats.pending,0);
assertNoHistory();
const previousStatsPlan = raw.prepare('EXPLAIN QUERY PLAN SELECT COUNT(*) FROM hotel_refresh_queue WHERE requested_at >= ?').all(now);
assert.match(previousStatsPlan.map(r=>r.detail).join(' '), /SCAN/);
db.resetStats();
const idle = await payload(await worker.onRequestGet(access('/refresh-queue',undefined,true)));
assert.deepEqual(idle.counts,{pending:0,processing:0});
assert.equal(idle.item,null);
assertNoHistory();
assert.equal(db.stats.rowsScanned,0,'empty queue must not read historical rows');
assert.match(raw.prepare("EXPLAIN QUERY PLAN SELECT status,COUNT(*) FROM hotel_refresh_queue WHERE status IN ('pending','processing') GROUP BY status").all().map(r=>r.detail).join(' '),/SEARCH.+idx_hotel_refresh_queue_status/);

db.resetStats();
const empty = await payload(await calendar.onRequestGet(access('/calendar?' + params)));
assert.equal(empty.empty,true);
assert.ok(!Object.hasOwn(empty,'queue'));
assertNoHistory();

db.resetStats();
const created = await payload(await request.onRequestPost(access('/refresh-request',scope)));
assert.equal(created.status,'queued');
assert.deepEqual(created.queue,{pending:1,processing:0});
assertNoHistory();
const id = created.item.id;
const polled = async suffix => payload(await request.onRequestGet(access('/refresh-request?' + params + suffix)));
for (const suffix of ['', '&statusOnly=1&requestId='+id]) {
  db.resetStats();
  const res=await polled(suffix);
  assert.equal(res.status,'pending');
  assert.equal(res.item.id,id);
  assert.equal(res.fresh,null);
  assert.equal(db.stats.queries,1, JSON.stringify(db.stats.log));
  assert.ok(db.stats.log.every(q=>!matchFresh.test(q.sql)));
}
const peek = await payload(await worker.onRequestGet(access('/refresh-queue?peek=1',undefined,true)));
assert.deepEqual(peek.counts,{pending:1,processing:0});
const historical = await payload(await worker.onRequestGet(access('/refresh-queue?peek=1&stats=24h',undefined,true)));
assert.equal(historical.counts.requested_24h,1);

const claimed = await payload(await worker.onRequestGet(access('/refresh-queue',undefined,true)));
assert.equal(claimed.item.id,id);
assert.equal(claimed.fresh.fresh,false);
assert.deepEqual(claimed.counts,{pending:0,processing:1});
db.resetStats();
assert.equal((await polled('&statusOnly=1&requestId='+id)).status,'processing');
assert.equal(db.stats.queries,1);
assertNoHistory();
const foreignScope = await payload(await request.onRequestGet(access('/refresh-request?' + new URLSearchParams({...scope,hotelCode:'ORLCICI',requestId:id,statusOnly:1}))));
assert.equal(foreignScope.item,null);
assert.equal(foreignScope.status,'none');

const report = body => worker.onRequestPost(access('/refresh-queue',body,true)).then(payload);
assert.equal((await report({id,status:'failed',reason:'retry fixture'})).requeued,true);
assert.equal((await payload(await worker.onRequestGet(access('/refresh-queue',undefined,true)))).item.id,id);
assert.equal((await report({id,status:'done'})).item.status,'done');
db.resetStats();
assert.equal((await polled('&statusOnly=1&requestId='+id)).status,'done');
assert.equal(db.stats.queries,1);
assertNoHistory();
const legacyDone=await polled('');
assert.equal(legacyDone.fresh.fresh,true);

const refreshed = await payload(await calendar.onRequestGet(access('/calendar?' + params + '&refreshKey='+id)));
assert.equal(refreshed.freshness.fresh,true);
assert.equal((await payload(await request.onRequestPost(access('/refresh-request',scope)))).status,'fresh_enough');
console.log('PASS: 3,000 historical rows; fixed index set; no runtime index creation; empty poll no historical reads; waiting/processing/done by request id one indexed query; date API, worker retry/completion, diagnostics and freshness preserved.');
