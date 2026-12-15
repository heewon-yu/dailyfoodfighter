/**
 * 힐튼포숙지도 웹 재조회 요청 — 방문자 레이트 리밋 (2026-12-15, /air/ 와 같은 수준)
 *   · 10분 2건 · 24시간 10건. 새 행을 만드는 요청만 세고, 초과하면 HTTP 429 status:'rate_limited'.
 *   · 한도 판정과 적재는 한 문장(원자적 INSERT … SELECT) — 동시 요청 레이스 차단.
 *   · 관리자 우회는 HOTEL_ADMIN_TOKEN 만(수집용 HOTEL_INGEST_TOKEN 과 분리, 미설정 시 fail-closed).
 *   · fresh_enough·deduped·failed_cooldown 은 1)~3)에서 끝나므로 한도를 쓰지 않는다.
 *   · IP 헤더가 없는 로컬·프리뷰(anon)는 서로를 막지 않는다.
 *   node tests/hotel-calendar/test-refresh-rate-limit.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MockD1 } from '../air-d1/fake-d1.mjs';
import { addMonths, ensureSchema, kstMonth } from '../../functions/_lib/hotel-calendar.js';
import { onRequestPost, onRequestGet } from '../../functions/api/hotel/refresh-request.js';

const ADMIN_TOKEN = 'hotel-admin-token-0123456789abcdef';
const INGEST_TOKEN = 'hotel-ingest-token-0123456789abcdef';
const db = new MockD1();
const raw = db.db;
db.exec(fs.readFileSync(new URL('../../functions/api/hotel/schema.sql', import.meta.url), 'utf8'));
await ensureSchema(db);
const env = { HOTEL_DB: db, HOTEL_ADMIN_TOKEN: ADMIN_TOKEN, HOTEL_INGEST_TOKEN: INGEST_TOKEN };

const month = addMonths(kstMonth(), 1);
const master = raw.prepare('INSERT INTO hotel_master(hotel_code,name,brand,city) VALUES (?,?,?,?)');
for (let i = 0; i < 40; i += 1) {
  master.run('HTL' + String(i).padStart(4, '0'), 'Test Hotel ' + i, 'co', 'Seoul');
}
const code = index => 'HTL' + String(index).padStart(4, '0');

async function post(scope, { ip = '203.0.113.9', headers = {}, environment = env } = {}) {
  const requestHeaders = { 'Content-Type': 'application/json', ...headers };
  if (ip) requestHeaders['CF-Connecting-IP'] = ip;
  const response = await onRequestPost({
    request: new Request('https://example.test/api/hotel/refresh-request', {
      method: 'POST',
      headers: requestHeaders,
      body: JSON.stringify(scope)
    }),
    env: environment
  });
  return { status: response.status, payload: await response.json(), headers: response.headers };
}

const rows = () => raw.prepare('SELECT COUNT(*) AS n FROM hotel_refresh_queue').get().n;

/* 0) 인덱스 — 한도 조회가 전 표를 훑지 않게 (requester, requested_at) 인덱스가 스키마에 있다 */
assert.ok(
  raw.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_hotel_refresh_queue_requester'`).get(),
  'DDL defines idx_hotel_refresh_queue_requester'
);

/* 1) 10분 2건 — 세 번째 새 요청은 429 rate_limited */
{
  const ip = '203.0.113.20';
  const first = await post({ hotelCode: code(1), month, adults: 2 }, { ip });
  const second = await post({ hotelCode: code(2), month, adults: 2 }, { ip });
  assert.equal(first.payload.status, 'queued');
  assert.equal(second.payload.status, 'queued');

  const before = rows();
  const third = await post({ hotelCode: code(3), month, adults: 2 }, { ip });
  assert.equal(third.status, 429, 'HTTP 429');
  assert.equal(third.payload.ok, false);
  assert.equal(third.payload.status, 'rate_limited');
  assert.equal(third.payload.error, 'requester_rate_limited');
  assert.equal(third.payload.limit_window, '10m');
  assert.deepEqual(third.payload.limits, { per_10m: 2, per_24h: 10 });
  assert.ok(third.payload.retry_after_seconds > 0 && third.payload.retry_after_seconds <= 600);
  assert.ok(third.headers.get('Retry-After'), 'Retry-After header');
  assert.equal(third.payload.fresh_policy, 'rolling_12h');
  assert.deepEqual(third.payload.queue, { pending: 2, processing: 0 }, 'queue counts stay accurate');
  assert.equal(rows(), before, 'a limited request creates no queue row');
}

/* 2) 다른 방문자는 영향 없다 */
{
  const other = await post({ hotelCode: code(4), month, adults: 2 }, { ip: '203.0.113.21' });
  assert.equal(other.payload.status, 'queued', 'the limit is per requester');
}

/* 3) deduped·failed_cooldown 은 상한을 쓰지 않는다 (새 행이 없으므로 먼저 통과) */
{
  const ip = '203.0.113.20'; // 위에서 이미 10분 2건을 쓴 방문자
  const deduped = await post({ hotelCode: code(1), month, adults: 2 }, { ip });
  assert.equal(deduped.payload.status, 'deduped', 'already-pending hotel-month is deduped, not rate limited');

  const failedAt = new Date(Date.now() - 5 * 60000).toISOString();
  raw.prepare(`INSERT INTO hotel_refresh_queue
      (hotel_code, month, adults, status, retry_count, requested_at, finished_at, updated_at, note)
      VALUES (?, ?, 2, 'failed', 1, ?, ?, ?, 'captcha')`)
    .run(code(5), month, failedAt, failedAt, failedAt);
  const cooled = await post({ hotelCode: code(5), month, adults: 2 }, { ip });
  assert.equal(cooled.payload.status, 'failed_cooldown', 'a recent failure cools down instead of counting');
  assert.ok(cooled.payload.retry_after_seconds > 0 && cooled.payload.retry_after_seconds <= 25 * 60);
}

/* 4) 24시간 10건 — 10분 창은 비었어도 하루 상한이 차면 429(limit_window '24h') */
{
  const ip = '203.0.113.22';
  const stamp = new Date(Date.now() - 30 * 60000).toISOString();
  const insert = raw.prepare(`INSERT INTO hotel_refresh_queue
      (hotel_code, month, adults, status, retry_count, requested_at, finished_at, updated_at, requester)
      VALUES (?, ?, 2, 'done', 0, ?, ?, ?, 'ip:24hcap00001')`);
  for (let i = 0; i < 10; i += 1) insert.run(code(10 + i), month, stamp, stamp, stamp);

  /* 방문자 해시는 실제 계산값이 필요하다 — 한 건을 허용해 requester 값을 얻고 위 행에 복사한다. */
  const first = await post({ hotelCode: code(25), month, adults: 2 }, { ip });
  assert.equal(first.payload.status, 'queued');
  const requester = raw.prepare(`SELECT requester FROM hotel_refresh_queue ORDER BY id DESC LIMIT 1`).get().requester;
  raw.prepare(`UPDATE hotel_refresh_queue SET requester = ? WHERE requester = 'ip:24hcap00001'`).run(requester);

  const blocked = await post({ hotelCode: code(26), month, adults: 2 }, { ip });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.payload.limit_window, '24h');
  assert.ok(blocked.payload.retry_after_seconds > 600, '하루 상한은 10분보다 오래 기다린다');
  assert.ok(blocked.payload.retry_after_seconds <= 24 * 3600);
}

/* 5) 관리자 예외 — HOTEL_ADMIN_TOKEN 만. 수집 토큰(HOTEL_INGEST_TOKEN)은 우회 키가 아니다 */
{
  const ip = '203.0.113.23';
  await post({ hotelCode: code(30), month, adults: 2 }, { ip });
  await post({ hotelCode: code(31), month, adults: 2 }, { ip });
  const limited = await post({ hotelCode: code(32), month, adults: 2 }, { ip });
  assert.equal(limited.status, 429, 'anonymous visitor is limited');

  const byHeader = await post(
    { hotelCode: code(32), month, adults: 2 },
    { ip, headers: { 'x-hotel-admin-token': ADMIN_TOKEN } }
  );
  assert.equal(byHeader.payload.status, 'queued', 'x-hotel-admin-token bypasses the limit');

  const byBearer = await post(
    { hotelCode: code(33), month, adults: 2 },
    { ip, headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } }
  );
  assert.equal(byBearer.payload.status, 'queued', 'Authorization: Bearer bypasses the limit');

  const wrong = await post(
    { hotelCode: code(34), month, adults: 2 },
    { ip, headers: { 'x-hotel-admin-token': `${ADMIN_TOKEN}-nope` } }
  );
  assert.equal(wrong.status, 429, 'a wrong token is not an admin');

  const ingestAsHeader = await post(
    { hotelCode: code(35), month, adults: 2 },
    { ip, headers: { 'x-hotel-admin-token': INGEST_TOKEN } }
  );
  assert.equal(ingestAsHeader.status, 429, 'the ingest token never bypasses the visitor limit (separated secrets)');

  const ingestAsBearer = await post(
    { hotelCode: code(35), month, adults: 2 },
    { ip, headers: { Authorization: `Bearer ${INGEST_TOKEN}` } }
  );
  assert.equal(ingestAsBearer.status, 429, 'Authorization: Bearer <ingest token> is not an admin either');

  const noTokenEnv = await post(
    { hotelCode: code(36), month, adults: 2 },
    { ip, headers: { 'x-hotel-admin-token': ADMIN_TOKEN }, environment: { HOTEL_DB: db } }
  );
  assert.equal(noTokenEnv.status, 429, 'without a configured token there is no bypass (fail-closed)');
}

/* 6) IP 헤더가 없는 로컬·프리뷰 요청(anon)은 서로를 막지 않는다 */
{
  for (let i = 0; i < 4; i += 1) {
    const local = await post({ hotelCode: code(27 + i), month: addMonths(month, i), adults: 2 }, { ip: '' });
    assert.equal(local.payload.status, 'queued', `local request ${i + 1} is not limited`);
  }
}

/* 7) 동시 요청 레이스 — 같은 방문자가 서로 다른 호텔·월 4건을 동시에 보내면 정확히 2건만 적재.
   MockD1 은 sqlite 동기 호출이라 문장 사이 틈이 없으므로, 이 절만 1ms 지연을 넣는 SlowD1 로 돌린다. */
class SlowD1 {
  constructor(inner) { this.inner = inner; this.db = inner.db; }
  exec(sql) { return this.inner.exec(sql); }
  prepare(sql) { return new SlowStatement(this.inner.prepare(sql)); }
}
class SlowStatement {
  constructor(statement) { this.statement = statement; }
  bind(...args) { this.statement = this.statement.bind(...args); return this; }
  async first() { await gap(); return this.statement.first(); }
  async all() { await gap(); return this.statement.all(); }
  async run() { await gap(); return this.statement.run(); }
}
const gap = () => new Promise(resolve => setTimeout(resolve, 1));
{
  const ip = '203.0.113.24';
  const slowEnv = { HOTEL_DB: new SlowD1(db), HOTEL_ADMIN_TOKEN: ADMIN_TOKEN, HOTEL_INGEST_TOKEN: INGEST_TOKEN };
  const before = rows();
  const results = await Promise.all(
    [0, 1, 2, 3].map(i => post({ hotelCode: code(37), month: addMonths(month, i + 1), adults: 2 }, { ip, environment: slowEnv }))
  );
  const queued = results.filter(result => result.payload.status === 'queued');
  const limited = results.filter(result => result.status === 429);
  assert.equal(queued.length, 2, 'exactly two concurrent requests are accepted');
  assert.equal(limited.length, 2, 'the other two are refused with 429');
  assert.equal(rows() - before, 2, 'only two rows were inserted');

  const requester = raw.prepare(`SELECT requester FROM hotel_refresh_queue ORDER BY id DESC LIMIT 1`).get().requester;
  const own = raw.prepare(`SELECT COUNT(*) AS n FROM hotel_refresh_queue WHERE requester = ? AND requested_at > ?`)
    .get(requester, new Date(Date.now() - 10 * 60000).toISOString()).n;
  assert.equal(own, 2, 'the visitor own rows never exceed the 10-minute cap');
}

/* 8) 공개 상태 조회(GET)는 레이트 리밋과 무관하게 그대로 동작한다 */
{
  const get = await onRequestGet({
    request: new Request(`https://example.test/api/hotel/refresh-request?hotelCode=${code(1)}&month=${month}&adults=2&statusOnly=1`),
    env
  });
  const payload = await get.json();
  assert.equal(get.status, 200);
  assert.equal(payload.ok, true);
  assert.equal(payload.status, 'pending');
}

console.log('PASS: hotel 10m/2 · 24h/10 requester rate limit (429 + Retry-After), atomic insert under concurrency, separated admin token, pass-through statuses (deduped·failed_cooldown), anon bypass, status GET unaffected');
