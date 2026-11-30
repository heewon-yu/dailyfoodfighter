/**
 * 마일지도 재조회 정책 (2026-11-30 유희원 님 지시)
 *   · 당일 1회(KST): 오늘 이미 수집·성공 조회된 노선-월은 재조회하지 않고 최근 결과를 보여 준다.
 *   · 일일 40건 상한(daily_limit_reached)·요청자 10건 상한(rate_limited)은 폐지.
 *   · 남는 보호: deduped(pending/processing), failed_cooldown(30분), 부분 유니크 인덱스.
 *   node tests/air-d1/test-refresh-policy.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MockD1 } from './fake-d1.mjs';
import { onRequestPost, onRequestGet } from '../../functions/api/air/refresh-request.js';

const db = new MockD1();
db.exec(fs.readFileSync(new URL('../../functions/api/air/schema.sql', import.meta.url), 'utf8'));
const env = { AIR_DB: db };

function iata(index) {
  return String.fromCharCode(65 + (index % 26)) + String.fromCharCode(65 + Math.floor(index / 26)) + 'Z';
}

async function post(scope, ip = '203.0.113.9') {
  const response = await onRequestPost({
    request: new Request('https://example.test/api/air/refresh-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
      body: JSON.stringify(scope)
    }),
    env
  });
  return { status: response.status, payload: await response.json() };
}

/* 1) 일일 상한 없음 — 서로 다른 노선-월 45건을 연달아 요청해도 모두 큐에 들어간다 */
const seen = new Set();
for (let i = 0; i < 45; i += 1) seen.add(iata(i));
assert.equal(seen.size, 45, '45 distinct destinations');
let queued = 0;
for (const destination of seen) {
  const { payload } = await post({ origin: 'ICN', destination, month: '2026-12' });
  assert.notEqual(payload.status, 'daily_limit_reached', `no daily cap (${destination})`);
  assert.equal(payload.status, 'queued', `queued (${destination})`);
  assert.equal(payload.queue.daily_limit, null);
  assert.equal(payload.queue.requester_limit, null);
  assert.equal(payload.fresh.fresh_policy, 'daily_kst');
  assert.equal(payload.fresh_hours, null);
  queued += 1;
}
assert.equal(queued, 45);
assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM air_refresh_queue').get().n, 45, '45 rows queued');

/* 2) 요청자 상한 없음 — 같은 IP 로 15건을 더 요청해도 rate_limited 가 없다 */
for (let i = 100; i < 115; i += 1) {
  const { payload } = await post({ origin: 'ICN', destination: iata(i), month: '2026-12' });
  assert.notEqual(payload.status, 'rate_limited', `no requester cap (${iata(i)})`);
  assert.equal(payload.status, 'queued');
}
assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM air_refresh_queue').get().n, 60, '60 rows queued from one IP');

/* 3) 같은 노선-월이 pending 이면 deduped (중복 방지 유지) */
{
  const { payload } = await post({ origin: 'ICN', destination: iata(0), month: '2026-12' });
  assert.equal(payload.status, 'deduped');
}

/* 4) 오늘(KST) 이미 수집된 노선-월은 fresh_enough — 큐에 넣지 않는다 */
const kstToday = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const todayStamp = new Date(Math.max(Date.parse(`${kstToday}T00:00:00+09:00`), Date.now() - 60000)).toISOString();
db.db.prepare(`INSERT INTO air_award_dates(origin,destination,departure_date,month,cabin,status,collected_at,updated_at) VALUES(?,?,?,?,?,?,?,?)`)
  .run('ICN', 'HND', '2027-01-01', '2027-01', 'business', 'available', todayStamp, todayStamp);
{
  const { payload } = await post({ origin: 'ICN', destination: 'HND', month: '2027-01' });
  assert.equal(payload.status, 'fresh_enough');
  assert.equal(payload.fresh.fresh, true);
  assert.equal(payload.fresh.fresh_date, kstToday);
  assert.equal(payload.fresh.today, kstToday);
  const get = await onRequestGet({
    request: new Request(`https://example.test/api/air/refresh-request?origin=ICN&destination=HND&month=2027-01`),
    env
  });
  const payloadGet = await get.json();
  assert.equal(payloadGet.fresh.fresh, true, 'GET status also reports today-fresh');
  assert.equal(payloadGet.queue.daily_limit, null);
}

/* 5) 어제(KST) 수집된 노선-월은 오늘 다시 조회 대상 — 같은 노선-월이라도 날짜가 바뀌면 queued */
const yesterdayStamp = new Date(Date.parse(`${kstToday}T00:00:00+09:00`) - 60000).toISOString();
db.db.prepare(`INSERT INTO air_award_dates(origin,destination,departure_date,month,cabin,status,collected_at,updated_at) VALUES(?,?,?,?,?,?,?,?)`)
  .run('ICN', 'KIX', '2027-01-01', '2027-01', 'business', 'unknown', yesterdayStamp, yesterdayStamp);
{
  const { payload } = await post({ origin: 'ICN', destination: 'KIX', month: '2027-01' });
  assert.equal(payload.status, 'queued', 'yesterday KST is stale today');
  assert.equal(payload.fresh.fresh, false);
  assert.equal(payload.fresh.fresh_date, new Date(Date.parse(yesterdayStamp) + 9 * 3600000).toISOString().slice(0, 10));
}

/* 6) 실패 30분 쿨다운은 유지 */
{
  const failedAt = new Date(Date.now() - 5 * 60000).toISOString();
  db.db.prepare(`INSERT INTO air_refresh_queue(origin,destination,month,status,requested_at,finished_at,note) VALUES(?,?,?,?,?,?,?)`)
    .run('ICN', 'SIN', '2027-02', 'failed', failedAt, failedAt, 'captcha');
  const { payload } = await post({ origin: 'ICN', destination: 'SIN', month: '2027-02' });
  assert.equal(payload.status, 'failed_cooldown');
  assert.ok(payload.retry_after_seconds > 0 && payload.retry_after_seconds <= 25 * 60);
}

console.log('PASS: daily KST policy, 40-item and 10-per-requester caps removed, dedupe and 30-minute failure cooldown kept');
