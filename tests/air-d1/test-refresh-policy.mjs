/**
 * 마일지도 웹 재조회 요청 정책
 *   · rolling 12시간: 최근 12시간 안에 수집·성공 조회된 노선-월은 최근 결과를 보여 준다(fresh_enough).
 *   · 중복(deduped)·실패 30분 쿨다운(failed_cooldown)은 그대로.
 *   · 2026-12-15 유희원 님 지시: 방문자(IP 해시)별 레이트 리밋 — 10분 2건 · 24시간 10건.
 *     새 행을 만드는 요청만 세고, 초과하면 HTTP 429 status:'rate_limited'.
 *   · 2026-12-15 코드 리뷰 4건 반영:
 *     ① 관리자 우회는 AIR_ADMIN_TOKEN 만(적재용 AIR_INGEST_TOKEN 과 분리, 미설정 시 fail-closed)
 *     ② 한도 판정과 적재를 한 문장(INSERT … SELECT)으로 — 동시 요청 레이스 차단
 *     ③ 재시도가 requested_at(최초 접수 시각)을 덮어쓰지 않는다 — 재시도 후에도 최초 요청 시각으로 한도가 풀린다
 *     ④ 요청 처리 중 CREATE INDEX 를 실행하지 않는다(스키마 파일에만 존재)
 *   node --experimental-sqlite tests/air-d1/test-refresh-policy.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MockD1 } from './fake-d1.mjs';
import { onRequestPost, onRequestGet } from '../../functions/api/air/refresh-request.js';
import * as queue from '../../functions/api/air/refresh-queue.js';

const ADMIN_TOKEN = 'test-admin-token-0123456789abcdef';
const INGEST_TOKEN = 'test-ingest-token-0123456789abcdef';
const db = new MockD1();
db.exec(fs.readFileSync(new URL('../../functions/api/air/schema.sql', import.meta.url), 'utf8'));
/* 관리자 우회는 AIR_ADMIN_TOKEN 하나뿐이다 — 적재 토큰(AIR_INGEST_TOKEN)도 함께 설정해 분리를 확인한다. */
const env = { AIR_DB: db, AIR_ADMIN_TOKEN: ADMIN_TOKEN, AIR_INGEST_TOKEN: INGEST_TOKEN };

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
const raw = db.db;

/* 0) 인덱스·정책 값 — 레이트 리밋 조회가 전 표를 훑지 않게 (requester, requested_at) 인덱스가 있다 */
assert.ok(
  raw.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_air_refresh_queue_requester'`).get(),
  'schema.sql defines idx_air_refresh_queue_requester'
);
{
  const { payload } = await post({ origin: 'ICN', destination: iata(0), month: '2026-12' }, { ip: '198.51.100.1' });
  assert.equal(payload.status, 'queued');
  assert.equal(payload.queue.daily_limit, null, 'daily total cap stays retired');
  assert.deepEqual(payload.queue.requester_limit, { per_10m: 2, per_24h: 10 }, 'requester limit is published to the client');
  assert.equal(payload.fresh.fresh_policy, 'rolling_12h');
}

/* 0-1) 요청 처리 중 CREATE INDEX 를 실행하지 않는다(2026-12-15 리뷰 ④) — 인덱스는 스키마 파일에만 */
{
  db.resetStats();
  const { payload } = await post({ origin: 'ICN', destination: iata(5), month: '2026-12' }, { ip: '198.51.100.5' });
  assert.equal(payload.status, 'queued');
  const ddl = db.stats.log.filter(entry => /^\s*CREATE\s+(UNIQUE\s+)?INDEX/i.test(entry.sql));
  assert.equal(ddl.length, 0, 'the request path runs no CREATE INDEX');
  const selectFirst = db.stats.log.filter(entry => /SELECT COUNT\(\*\) AS n24/.test(entry.sql));
  assert.equal(selectFirst.length, 0, 'no separate count SELECT before the insert (limits are judged inside the INSERT)');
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
  raw.prepare(`INSERT INTO air_award_dates(origin,destination,departure_date,month,cabin,status,collected_at,updated_at) VALUES(?,?,?,?,?,?,?,?)`)
    .run('ICN', 'HND', '2027-01-01', '2027-01', 'business', 'available', todayStamp, todayStamp);
  const fresh = await post({ origin: 'ICN', destination: 'HND', month: '2027-01' }, { ip });
  assert.equal(fresh.payload.status, 'fresh_enough');
  assert.equal(fresh.payload.fresh.fresh, true);
  assert.equal(fresh.payload.fresh.fresh_date, kstToday);

  const failedAt = new Date(Date.now() - 5 * 60000).toISOString();
  raw.prepare(`INSERT INTO air_refresh_queue(origin,destination,month,status,requested_at,finished_at,note) VALUES(?,?,?,?,?,?,?)`)
    .run('ICN', 'SIN', '2027-02', 'failed', failedAt, failedAt, 'captcha');
  const cooled = await post({ origin: 'ICN', destination: 'SIN', month: '2027-02' }, { ip });
  assert.equal(cooled.payload.status, 'failed_cooldown');
  assert.ok(cooled.payload.retry_after_seconds > 0 && cooled.payload.retry_after_seconds <= 25 * 60);
}

/* 4) 24시간 10건 — 10분 창은 비었어도 하루 상한이 차면 429(limit_window '24h') */
{
  const ip = '203.0.113.12';
  const stamp = new Date(Date.now() - 30 * 60000).toISOString(); // 10분은 지났지만 24시간 안
  const insert = raw.prepare(`INSERT INTO air_refresh_queue
      (origin, destination, month, status, requested_at, finished_at, requester)
      VALUES ('ICN', ?, '2026-12', 'done', ?, ?, 'ip:24hcap00001')`);
  for (let i = 0; i < 10; i += 1) insert.run(iata(40 + i), stamp, stamp);
  // 방문자 해시를 실제 계산값으로 맞출 수 없으므로, 위 행의 requester 를 요청 IP 해시로 바꾼다.
  const first = await post({ origin: 'ICN', destination: iata(60), month: '2026-12' }, { ip });
  assert.equal(first.payload.status, 'queued');
  const requester = raw.prepare(`SELECT requester FROM air_refresh_queue ORDER BY id DESC LIMIT 1`).get().requester;
  raw.prepare(`UPDATE air_refresh_queue SET requester = ? WHERE requester = 'ip:24hcap00001'`).run(requester);

  const blocked = await post({ origin: 'ICN', destination: iata(61), month: '2026-12' }, { ip });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.payload.limit_window, '24h');
  assert.ok(blocked.payload.retry_after_seconds > 600, '하루 상한은 10분보다 오래 기다린다');
  assert.ok(blocked.payload.retry_after_seconds <= 24 * 3600);
}

/* 5) 관리자 예외 — AIR_ADMIN_TOKEN 만. 적재 토큰(AIR_INGEST_TOKEN)은 우회 키가 아니다 */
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

  const ingestAsAdmin = await post(
    { origin: 'ICN', destination: iata(76), month: '2026-12' },
    { ip, headers: { 'x-air-admin-token': INGEST_TOKEN } }
  );
  assert.equal(ingestAsAdmin.status, 429, 'the ingest token never bypasses the visitor limit (separated secrets)');

  const ingestAsBearer = await post(
    { origin: 'ICN', destination: iata(76), month: '2026-12' },
    { ip, headers: { Authorization: `Bearer ${INGEST_TOKEN}` } }
  );
  assert.equal(ingestAsBearer.status, 429, 'Authorization: Bearer <ingest token> is not an admin either');

  const noTokenEnv = await post(
    { origin: 'ICN', destination: iata(75), month: '2026-12' },
    { ip, headers: { 'x-air-admin-token': ADMIN_TOKEN }, environment: { AIR_DB: db } }
  );
  assert.equal(noTokenEnv.status, 429, 'without a configured token there is no bypass (fail-closed)');

  const ingestOnlyEnv = await post(
    { origin: 'ICN', destination: iata(75), month: '2026-12' },
    { ip, headers: { 'x-air-admin-token': INGEST_TOKEN }, environment: { AIR_DB: db, AIR_INGEST_TOKEN: INGEST_TOKEN } }
  );
  assert.equal(ingestOnlyEnv.status, 429, 'AIR_INGEST_TOKEN alone opens no bypass (fail-closed)');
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
  raw.prepare(`INSERT INTO air_award_dates(origin,destination,departure_date,month,cabin,status,collected_at,updated_at) VALUES(?,?,?,?,?,?,?,?)`)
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

/* 9) 동시 요청 레이스 — 같은 방문자가 서로 다른 노선 4건을 Promise.all 로 동시에 보내면 정확히 2건만 적재.
   D1 의 SELECT 와 INSERT 는 각각 네트워크 왕복이라 두 문장 사이에 다른 요청이 끼어든다.
   MockD1 은 sqlite 동기 호출이라 그 틈이 재현되지 않으므로, 이 절만 문장마다 1ms 지연을 넣는
   SlowD1 로 돌린다(예전 'SELECT 로 세고 → INSERT' 구현은 여기서 4건이 전부 들어간다). */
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
  const ip = '203.0.113.90';
  const slowEnv = { AIR_DB: new SlowD1(db), AIR_ADMIN_TOKEN: ADMIN_TOKEN, AIR_INGEST_TOKEN: INGEST_TOKEN };
  const scopes = [0, 1, 2, 3].map(i => ({ origin: 'ICN', destination: iata(100 + i), month: '2026-12' }));
  const before = rows();
  const results = await Promise.all(scopes.map(scope => post(scope, { ip, environment: slowEnv })));

  const queued = results.filter(result => result.payload.status === 'queued');
  const limited = results.filter(result => result.status === 429);
  assert.equal(queued.length, 2, 'exactly two concurrent requests are accepted');
  assert.equal(limited.length, 2, 'the other two are refused with 429');
  assert.equal(
    limited.filter(result => result.payload.status === 'rate_limited' && result.payload.limit_window === '10m').length,
    2,
    'both refusals report the 10m window'
  );
  assert.equal(rows() - before, 2, 'only two rows were inserted');

  const requester = raw.prepare(`SELECT requester FROM air_refresh_queue ORDER BY id DESC LIMIT 1`).get().requester;
  const own = raw.prepare(`SELECT COUNT(*) AS n FROM air_refresh_queue WHERE requester = ?`).get(requester).n;
  assert.equal(own, 2, 'the visitor own rows never exceed the 10-minute cap');
}

/* 10) 재시도 집계 분리 — 재시도해도 requested_at(최초 접수 시각)은 그대로, 인출 순서만 뒤로 */
{
  const ip = '203.0.113.91';
  const scopeA = { origin: 'ICN', destination: iata(110), month: '2027-08' };
  const scopeB = { origin: 'ICN', destination: iata(111), month: '2027-08' };
  await post(scopeA, { ip });
  await post(scopeB, { ip });

  const mine = raw
    .prepare(`SELECT * FROM air_refresh_queue ORDER BY id DESC LIMIT 2`)
    .all()
    .map(row => ({ ...row }));
  const requester = mine[0].requester;
  assert.ok(mine.every(row => row.requester === requester));

  /* 9분이 지난 상황을 만든다(10분 창은 아직 안 끝났고, 두 행 모두 같은 접수 시각). */
  const nineMinAgo = new Date(Date.now() - 9 * 60000).toISOString();
  raw.prepare(`UPDATE air_refresh_queue SET requested_at = ? WHERE requester = ?`).run(nineMinAgo, requester);
  const beforeRows = raw
    .prepare(`SELECT id, requested_at, started_at, status FROM air_refresh_queue WHERE requester = ? ORDER BY id ASC`)
    .all(requester)
    .map(row => ({ ...row }));
  assert.equal(beforeRows.length, 2);

  /* 워커가 1건을 인출하고 실패를 보고 → 자동 재큐(attempts 1) */
  const workerCall = (init = {}) => queue.onRequestGet({
    request: new Request('https://example.test/api/air/refresh-queue', {
      ...init,
      headers: { Authorization: `Bearer ${INGEST_TOKEN}` }
    }),
    env
  });
  const claimed = await (await workerCall()).json();
  assert.ok(claimed.item, 'the worker claims one request');
  assert.equal(claimed.item.requested_at, nineMinAgo, 'claim does not move requested_at');

  const report = await queue.onRequestPost({
    request: new Request('https://example.test/api/air/refresh-queue', {
      method: 'POST',
      headers: { Authorization: `Bearer ${INGEST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: claimed.item.id, status: 'failed', error_msg: 'captcha' })
    }),
    env
  });
  const reported = await report.json();
  assert.equal(report.status, 200);
  assert.equal(reported.requeued, true, 'a first failure is requeued');
  assert.equal(reported.item.status, 'pending');
  assert.equal(reported.item.attempts, 1);
  assert.equal(reported.item.requested_at, nineMinAgo, 'a retry keeps the first-arrival time');
  assert.match(reported.item.note, /auto_requeue #1/);
  assert.ok(reported.item.started_at, 'the last attempt time stays as the queue ordering key');
  const rowA = raw.prepare(`SELECT * FROM air_refresh_queue WHERE id = ?`).get(claimed.item.id);

  /* 한도는 여전히 최초 접수 시각 기준 — 10분 창이 1분쯤 남았다(재시도 시각으로 밀리지 않았다). */
  const blocked = await post({ origin: 'ICN', destination: iata(112), month: '2027-08' }, { ip });
  assert.equal(blocked.status, 429, 'the retry did not reset the visitor window');
  assert.equal(blocked.payload.limit_window, '10m');
  assert.ok(
    blocked.payload.retry_after_seconds > 0 && blocked.payload.retry_after_seconds <= 120,
    `the 10m window still ends at the first-arrival time (${blocked.payload.retry_after_seconds}s left)`
  );

  /* 인출 순서: 재시도한 행은 마지막 시도 시각으로 정렬되므로 아직 안 본 행이 먼저 나온다. */
  const next = await (await workerCall()).json();
  assert.ok(next.item, 'another request is available');
  assert.notEqual(next.item.id, claimed.item.id, 'the requeued row does not jump back to the front');
  const stillPending = raw.prepare(`SELECT COUNT(*) AS n FROM air_refresh_queue WHERE id = ? AND status = 'pending'`).get(rowA.id).n;
  assert.equal(stillPending, 1, 'the requeued row waits its turn');

  /* 최초 접수 시각 기준 10분이 지나면 한도가 풀린다(재시도 시각이 아님). */
  const elevenMinAgo = new Date(Date.now() - 11 * 60000).toISOString();
  raw.prepare(`UPDATE air_refresh_queue SET requested_at = ? WHERE requester = ?`).run(elevenMinAgo, requester);
  const allowed = await post({ origin: 'ICN', destination: iata(112), month: '2027-08' }, { ip });
  assert.equal(allowed.payload.status, 'queued', 'the window frees up by the first-arrival time');
}

/* 11) 재시도 집계는 한 줄도 새로 만들지 않는다 — 행 수가 그대로(재시도는 UPDATE) */
{
  const total = rows();
  const requester = raw.prepare(`SELECT requester FROM air_refresh_queue ORDER BY id DESC LIMIT 1`).get().requester;
  const own = raw.prepare(`SELECT COUNT(*) AS n FROM air_refresh_queue WHERE requester = ?`).get(requester).n;
  assert.ok(own >= 1 && own <= 3, `retries do not add rows for the visitor (${own})`);
  assert.ok(total > 0);
}

{
  const original = Date.now;
  let now = original();
  Date.now = () => now;
  try {
    const ip = '198.51.100.201';
    const ask = i => post({origin:'ICN', destination:iata(200+i), month:'2028-01'}, {ip});
    for (let i=0; i<10; i++) {
      if (i && i%2===0) now += 600000;
      assert.equal((await ask(i)).payload.status, 'queued', 'exact ten minute boundary');
    }
    const blocked = await ask(10);
    assert.equal(blocked.payload.limit_window, '24h');
    assert.equal(blocked.payload.retry_after_seconds, 84000);
    assert.equal(blocked.headers.get('retry-after'), '84000');
    now += 84000000;
    assert.equal((await ask(10)).payload.status, 'queued', 'exact daily boundary');
    const pair = await Promise.all([ask(11),ask(11)]);
    assert.deepEqual(pair.map(x=>x.payload.status).sort(), ['deduped','queued']);
  } finally { Date.now = original; }
}
{
  raw.exec('DELETE FROM air_refresh_queue');
  const ago = m => new Date(Date.now() - m*60000).toISOString();
  const started = ago(31);
  const requested = ago(80);
  raw.prepare(`INSERT INTO air_refresh_queue(origin,destination,month,status,requested_at,started_at)
    VALUES ('ICN','LHR','2099-01','processing',?,?), ('ICN','CDG','2099-01','pending',?,NULL)`)
    .run(requested,started,ago(50));
  const result = await queue.onRequestGet({env, request:new Request('https://example.test/api/air/refresh-queue',
    {headers:{Authorization:`Bearer ${INGEST_TOKEN}`}})});
  assert.equal((await result.json()).item.destination, 'CDG');
  const row = raw.prepare("SELECT * FROM air_refresh_queue WHERE destination='LHR'").get();
  assert.equal(row.status, 'pending');
  assert.equal(row.started_at, started);
  assert.equal(row.requested_at, requested);
}

console.log('PASS: rolling 12h freshness, 10m/2 · 24h/10 requester rate limit (429), atomic insert under concurrency, immutable requested_at on retry, separated admin token, pass-through statuses, dedupe and 30-minute failure cooldown');
