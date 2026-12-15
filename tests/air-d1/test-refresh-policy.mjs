/**
 * 마일지도 웹 재조회 요청 정책
 *   · rolling 12시간: 최근 12시간 안에 수집·성공 조회된 노선-월은 최근 결과를 보여 준다(fresh_enough).
 *   · 중복(deduped)·실패 30분 쿨다운(failed_cooldown)은 그대로.
 *   · 2026-12-15 유희원 님 지시: 방문자(IP 해시)별 레이트 리밋 — 10분 2건 · 24시간 10건.
 *     새 행을 만드는 요청만 세고, 초과하면 HTTP 429 status:'rate_limited'.
 *     관리자(AIR_INGEST_TOKEN / AIR_ADMIN_TOKEN 헤더 일치)는 상한을 건너뛴다.
 *   node --experimental-sqlite tests/air-d1/test-refresh-policy.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MockD1 } from './fake-d1.mjs';
import { onRequestPost, onRequestGet } from '../../functions/api/air/refresh-request.js';

const ADMIN_TOKEN = 'test-admin-token-0123456789abcdef';
const db = new MockD1();
db.exec(fs.readFileSync(new URL('../../functions/api/air/schema.sql', import.meta.url), 'utf8'));
const env = { AIR_DB: db, AIR_INGEST_TOKEN: ADMIN_TOKEN };

function iata(index) {
  return String.fromCharCode(65 + (index % 26)) + String.fromCharCode(65 + Math.floor(index / 26)) + 'Z';
}

async function post(scope, { ip = '203.0.113.9', headers = {}, environment = env } = {}) {
  const requestHeaders = { 'Content-Type': 'application/json', ...headers };
  if (ip) requestHeaders['CF-Connecting-IP'] = ip;
  const response = await onRequestPost({
    request: new Request('https://example.test/api/air/refresh-request', {
      method: 'POST',
      headers: requestHeaders,
      body: JSON.stringify(scope)
    }),
    env: environment
  });
  return { status: response.status, payload: await response.json(), headers: response.headers };
}

const rows = () => db.db.prepare('SELECT COUNT(*) AS n FROM air_refresh_queue').get().n;

/* 0) 인덱스·정책 값 — 레이트 리밋 조회가 전 표를 훑지 않게 (requester, requested_at) 인덱스가 있다 */
assert.ok(
  db.db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_air_refresh_queue_requester'`).get(),
  'schema.sql defines idx_air_refresh_queue_requester'
);
{
  const { payload } = await post({ origin: 'ICN', destination: iata(0), month: '2026-12' }, { ip: '198.51.100.1' });
  assert.equal(payload.status, 'queued');
  assert.equal(payload.queue.daily_limit, null, 'daily total cap stays retired');
  assert.deepEqual(payload.queue.requester_limit, { per_10m: 2, per_24h: 10 }, 'requester limit is published to the client');
  assert.equal(payload.fresh.fresh_policy, 'rolling_12h');
}

/* 1) 10분 2건 — 세 번째 새 요청은 429 rate_limited */
{
  const ip = '203.0.113.10';
  const first = await post({ origin: 'ICN', destination: iata(1), month: '2026-12' }, { ip });
  const second = await post({ origin: 'ICN', destination: iata(2), month: '2026-12' }, { ip });
  assert.equal(first.payload.status, 'queued');
  assert.equal(second.payload.status, 'queued');

  const before = rows();
  const third = await post({ origin: 'ICN', destination: iata(3), month: '2026-12' }, { ip });
  assert.equal(third.status, 429, 'HTTP 429');
  assert.equal(third.payload.ok, false);
  assert.equal(third.payload.status, 'rate_limited');
  assert.equal(third.payload.error, 'requester_rate_limited');
  assert.equal(third.payload.limit_window, '10m');
  assert.deepEqual(third.payload.limits, { per_10m: 2, per_24h: 10 });
  assert.ok(third.payload.retry_after_seconds > 0 && third.payload.retry_after_seconds <= 600, '10분 창 안에서 다시 요청');
  assert.ok(third.headers.get('Retry-After'), 'Retry-After header');
  assert.deepEqual(third.payload.queue.requester_limit, { per_10m: 2, per_24h: 10 });
  assert.equal(third.payload.fresh_policy, 'rolling_12h');
  assert.equal(rows(), before, 'a limited request creates no queue row');
}

/* 2) 다른 방문자는 영향 없다 */
{
  const other = await post({ origin: 'ICN', destination: iata(4), month: '2026-12' }, { ip: '203.0.113.11' });
  assert.equal(other.payload.status, 'queued', 'the limit is per requester');
}

/* 3) fresh_enough·deduped·failed_cooldown 은 상한을 쓰지 않는다 (새 행이 없으므로 먼저 통과) */
{
  const ip = '203.0.113.10'; // 위에서 이미 10분 2건을 쓴 방문자
  const deduped = await post({ origin: 'ICN', destination: iata(1), month: '2026-12' }, { ip });
  assert.equal(deduped.payload.status, 'deduped', 'already-pending scope is still deduped, not rate limited');

  const kstToday = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const todayStamp = new Date(Math.max(Date.parse(`${kstToday}T00:00:00+09:00`), Date.now() - 60000)).toISOString();
  db.db.prepare(`INSERT INTO air_award_dates(origin,destination,departure_date,month,cabin,status,collected_at,updated_at) VALUES(?,?,?,?,?,?,?,?)`)
    .run('ICN', 'HND', '2027-01-01', '2027-01', 'business', 'available', todayStamp, todayStamp);
  const fresh = await post({ origin: 'ICN', destination: 'HND', month: '2027-01' }, { ip });
  assert.equal(fresh.payload.status, 'fresh_enough');
  assert.equal(fresh.payload.fresh.fresh, true);
  assert.equal(fresh.payload.fresh.fresh_date, kstToday);

  const failedAt = new Date(Date.now() - 5 * 60000).toISOString();
  db.db.prepare(`INSERT INTO air_refresh_queue(origin,destination,month,status,requested_at,finished_at,note) VALUES(?,?,?,?,?,?,?)`)
    .run('ICN', 'SIN', '2027-02', 'failed', failedAt, failedAt, 'captcha');
  const cooled = await post({ origin: 'ICN', destination: 'SIN', month: '2027-02' }, { ip });
  assert.equal(cooled.payload.status, 'failed_cooldown');
  assert.ok(cooled.payload.retry_after_seconds > 0 && cooled.payload.retry_after_seconds <= 25 * 60);
}

/* 4) 24시간 10건 — 10분 창은 비었어도 하루 상한이 차면 429(limit_window '24h') */
{
  const ip = '203.0.113.12';
  const stamp = new Date(Date.now() - 30 * 60000).toISOString(); // 10분은 지났지만 24시간 안
  const insert = db.db.prepare(`INSERT INTO air_refresh_queue
      (origin, destination, month, status, requested_at, finished_at, requester)
      VALUES ('ICN', ?, '2026-12', 'done', ?, ?, 'ip:24hcap00001')`);
  for (let i = 0; i < 10; i += 1) insert.run(iata(40 + i), stamp, stamp);
  // 방문자 해시를 실제 계산값으로 맞출 수 없으므로, 위 행의 requester 를 요청 IP 해시로 바꾼다.
  const first = await post({ origin: 'ICN', destination: iata(60), month: '2026-12' }, { ip });
  assert.equal(first.payload.status, 'queued');
  const requester = db.db.prepare(`SELECT requester FROM air_refresh_queue ORDER BY id DESC LIMIT 1`).get().requester;
  db.db.prepare(`UPDATE air_refresh_queue SET requester = ? WHERE requester = 'ip:24hcap00001'`).run(requester);

  const blocked = await post({ origin: 'ICN', destination: iata(61), month: '2026-12' }, { ip });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.payload.limit_window, '24h');
  assert.ok(blocked.payload.retry_after_seconds > 600, '하루 상한은 10분보다 오래 기다린다');
  assert.ok(blocked.payload.retry_after_seconds <= 24 * 3600);
}

/* 5) 관리자 예외 — 토큰이 맞으면 상한을 건너뛴다. 틀리거나 설정이 없으면 그대로 429 */
{
  const ip = '203.0.113.13';
  await post({ origin: 'ICN', destination: iata(70), month: '2026-12' }, { ip });
  await post({ origin: 'ICN', destination: iata(71), month: '2026-12' }, { ip });
  const limited = await post({ origin: 'ICN', destination: iata(72), month: '2026-12' }, { ip });
  assert.equal(limited.status, 429, 'anonymous visitor is limited');

  const byHeader = await post(
    { origin: 'ICN', destination: iata(72), month: '2026-12' },
    { ip, headers: { 'x-air-admin-token': ADMIN_TOKEN } }
  );
  assert.equal(byHeader.payload.status, 'queued', 'x-air-admin-token bypasses the limit');

  const byBearer = await post(
    { origin: 'ICN', destination: iata(73), month: '2026-12' },
    { ip, headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } }
  );
  assert.equal(byBearer.payload.status, 'queued', 'Authorization: Bearer bypasses the limit');

  const wrong = await post(
    { origin: 'ICN', destination: iata(74), month: '2026-12' },
    { ip, headers: { 'x-air-admin-token': `${ADMIN_TOKEN}-nope` } }
  );
  assert.equal(wrong.status, 429, 'a wrong token is not an admin');

  const noTokenEnv = await post(
    { origin: 'ICN', destination: iata(75), month: '2026-12' },
    { ip, headers: { 'x-air-admin-token': ADMIN_TOKEN }, environment: { AIR_DB: db } }
  );
  assert.equal(noTokenEnv.status, 429, 'without a configured token there is no bypass (fail-closed)');
}

/* 6) IP 헤더가 없는 로컬·프리뷰 요청(anon)은 서로를 막지 않는다 */
{
  for (let i = 0; i < 4; i += 1) {
    const local = await post({ origin: 'ICN', destination: iata(80 + i), month: '2026-12' }, { ip: '' });
    assert.equal(local.payload.status, 'queued', `local request ${i + 1} is not limited`);
  }
}

/* 7) 12시간을 넘긴 수집은 다시 조회 대상 — KST 날짜 경계가 아니라 경과 시간 기준 */
{
  const staleStamp = new Date(Date.now() - 12 * 3600000 - 60000).toISOString();
  db.db.prepare(`INSERT INTO air_award_dates(origin,destination,departure_date,month,cabin,status,collected_at,updated_at) VALUES(?,?,?,?,?,?,?,?)`)
    .run('ICN', 'KIX', '2027-01-01', '2027-01', 'business', 'unknown', staleStamp, staleStamp);
  const { payload } = await post({ origin: 'ICN', destination: 'KIX', month: '2027-01' }, { ip: '203.0.113.14' });
  assert.equal(payload.status, 'queued', 'older than rolling 12h is stale');
  assert.equal(payload.fresh.fresh, false);
  assert.equal(payload.fresh.fresh_date, new Date(Date.parse(staleStamp) + 9 * 3600000).toISOString().slice(0, 10));
}

/* 8) 공개 상태 조회는 레이트 리밋과 무관하게 그대로 동작한다 */
{
  const get = await onRequestGet({
    request: new Request('https://example.test/api/air/refresh-request?origin=ICN&destination=HND&month=2027-01'),
    env
  });
  const payload = await get.json();
  assert.equal(get.status, 200);
  assert.equal(payload.fresh.fresh, true, 'GET status still reports today-fresh');
  assert.deepEqual(payload.queue.requester_limit, { per_10m: 2, per_24h: 10 });
}

console.log('PASS: rolling 12h freshness, 10m/2 · 24h/10 requester rate limit (429), pass-through statuses, admin token bypass, dedupe and 30-minute failure cooldown');
