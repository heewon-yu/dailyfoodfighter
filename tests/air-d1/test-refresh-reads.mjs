/**
 * 웹 재조회 큐의 D1 읽기 회귀 테스트 (2026-12-13)
 *   · 12-12 Cloudflare 분석: 신선도 확인 쿼리 596→2,539회·23만→134만 행,
 *     '이미 최신인 대기 건 정리' 5만→103만 행.
 *   · 원인: D1 에는 통계표(sqlite_stat1)가 없어 플래너가 `status = 'done'` 만 보고
 *     idx_air_refresh_queue_status_finished 를 골라 끝난 큐 행 전체를 매번 읽었다.
 *   이 테스트는 통계 없는 상태(D1 과 같음)에서 플랜·읽는 범위·12시간 판정·응답 계약을 확인한다.
 *   node tests/air-d1/test-refresh-reads.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MockD1 } from './fake-d1.mjs';
import { routeMonthFreshness, freshCutoffIso } from '../../functions/_lib/air-refresh-freshness.js';
import * as request from '../../functions/api/air/refresh-request.js';
import * as queue from '../../functions/api/air/refresh-queue.js';

const TOKEN = 'test-token-refresh-reads';
const db = new MockD1();
db.exec(fs.readFileSync(new URL('../../functions/api/air/schema.sql', import.meta.url), 'utf8'));
const env = { AIR_DB: db, AIR_INGEST_TOKEN: TOKEN };
const raw = db.db;

const HOUR = 36e5;
const iso = ms => new Date(ms).toISOString();
const now = Date.now();
const futureMonth = new Date(now + 9 * HOUR + 40 * 86400000).toISOString().slice(0, 7);
const destinations = Array.from({ length: 60 }, (_, i) => `Q${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`);

/* 7일 보관분과 비슷한 규모: 노선-월 60개 × 끝난 행 80개 = 4,800행 */
const insertDone = raw.prepare(`INSERT INTO air_refresh_queue
  (origin, destination, month, status, requested_at, started_at, finished_at, attempts, note)
  VALUES ('ICN', ?, ?, 'done', ?, ?, ?, 1, ?)`);
for (const destination of destinations) {
  for (let k = 0; k < 80; k += 1) {
    const at = now - (13 + k * 2) * HOUR; // 모두 12시간 밖
    insertDone.run(destination, futureMonth, iso(at - 60000), iso(at - 30000), iso(at), k % 3 ? 'ok' : 'skipped_fresh_server');
  }
}

const done = raw.prepare(`SELECT COUNT(*) AS n FROM air_refresh_queue WHERE status = 'done'`).get().n;
const perRoute = raw.prepare(`SELECT COUNT(*) AS n FROM air_refresh_queue WHERE origin = 'ICN' AND destination = ? AND month = ?`)
  .get(destinations[0], futureMonth).n;

/* 1) 플랜: 통계 없이도 노선-월 인덱스·received_at 범위를 탄다 */
const CHECKED = `SELECT MAX(finished_at) AS latest FROM air_refresh_queue
  WHERE origin = ? AND destination = ? AND month = ? AND +status = 'done'
    AND finished_at >= ? AND COALESCE(note, '') NOT LIKE 'skipped_fresh%'`;
const OLD_CHECKED = `SELECT MAX(finished_at) AS latest FROM air_refresh_queue
  WHERE origin = ? AND destination = ? AND month = ? AND status = 'done'
    AND COALESCE(note, '') NOT LIKE 'skipped_fresh%'`;
const plan = (sql, ...args) => raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args).map(r => r.detail).join(' | ');
const oldPlan = plan(OLD_CHECKED, 'ICN', destinations[0], futureMonth);
const newPlan = plan(CHECKED, 'ICN', destinations[0], futureMonth, freshCutoffIso(now));
assert.match(oldPlan, /idx_air_refresh_queue_status_finished/, 'reproduces the old full done-row scan');
assert.match(newPlan, /idx_air_refresh_queue_key/, 'freshness reads one route-month');
assert.doesNotMatch(newPlan, /status_finished/);
const ingestPlan = plan(`SELECT MAX(collected_at) AS latest FROM air_ingest_runs
  WHERE program = ? AND origin = ? AND destination = ? AND month = ?
    AND received_at >= ? AND actor LIKE 'full-scope:%'`, 'KE_SKYPASS', 'ICN', destinations[0], futureMonth, freshCutoffIso(now));
assert.match(ingestPlan, /received_at>\?/, 'ingest history is read only inside the 12h window');
console.log(`· 신선도 큐 확인 1회 읽는 범위: 예전 ${done.toLocaleString()}행(끝난 행 전체) → 지금 ${perRoute}행(그 노선-월)`);

/* 2) 12시간 판정 — 창 밖 기록은 fresh 를 만들지 않고, 창 안 기록만 fresh */
{
  const stale = await routeMonthFreshness(db, 'KE_SKYPASS', 'ICN', destinations[0], futureMonth, now);
  assert.equal(stale.fresh, false, 'done rows older than 12h are not fresh');

  raw.prepare(`INSERT INTO air_refresh_queue (origin, destination, month, status, requested_at, finished_at, attempts, note)
    VALUES ('ICN', ?, ?, 'done', ?, ?, 1, 'skipped_fresh collected_at=x')`).run(destinations[1], futureMonth, iso(now - HOUR), iso(now - HOUR));
  const skipped = await routeMonthFreshness(db, 'KE_SKYPASS', 'ICN', destinations[1], futureMonth, now);
  assert.equal(skipped.fresh, false, 'skipped_fresh rows never extend freshness');

  raw.prepare(`INSERT INTO air_refresh_queue (origin, destination, month, status, requested_at, finished_at, attempts, note)
    VALUES ('ICN', ?, ?, 'done', ?, ?, 1, 'ok')`).run(destinations[2], futureMonth, iso(now - 2 * HOUR), iso(now - 2 * HOUR));
  const checked = await routeMonthFreshness(db, 'KE_SKYPASS', 'ICN', destinations[2], futureMonth, now);
  assert.equal(checked.fresh, true, 'a real check inside 12h is fresh');
  assert.equal(checked.collected_at, iso(now - 2 * HOUR));

  const ingest = raw.prepare(`INSERT INTO air_ingest_runs
    (program, origin, destination, month, upserted, collected_at, received_at, actor) VALUES ('KE_SKYPASS', 'ICN', ?, ?, 0, ?, ?, ?)`);
  ingest.run(destinations[3], futureMonth, iso(now - 3 * HOUR), iso(now - 3 * HOUR + 60000), 'full-scope:test');
  ingest.run(destinations[4], futureMonth, iso(now - 13 * HOUR), iso(now - 13 * HOUR + 60000), 'full-scope:test');
  ingest.run(destinations[5], futureMonth, iso(now - HOUR), iso(now - HOUR + 60000), 'partial');
  assert.equal((await routeMonthFreshness(db, 'KE_SKYPASS', 'ICN', destinations[3], futureMonth, now)).fresh, true, 'full-scope ingest in 12h');
  assert.equal((await routeMonthFreshness(db, 'KE_SKYPASS', 'ICN', destinations[4], futureMonth, now)).fresh, false, 'full-scope ingest older than 12h');
  assert.equal((await routeMonthFreshness(db, 'KE_SKYPASS', 'ICN', destinations[5], futureMonth, now)).fresh, false, 'partial ingest never counts');
}

// A failed report covered by another valid observation is not a new check.
{
  const observed = now - 12 * HOUR + 60000;
  const put = raw.prepare(`INSERT INTO air_refresh_queue
    (origin,destination,month,status,requested_at,finished_at,attempts,note)
    VALUES ('ICN',?,?,?,?,?,1,?)`);
  const dest = destinations[7];
  put.run(dest, futureMonth, 'done', iso(observed), iso(observed), 'ok');
  const row = put.run(dest, futureMonth, 'processing', iso(now), null, null);
  const report = await queue.onRequestPost({env, request:new Request('https://example.test/', {
    method:'POST',headers:{Authorization:'Bearer '+TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify({id:Number(row.lastInsertRowid),status:'failed',note:'temporary failure'})
  })});
  assert.equal(report.status,200);
  const check = t => routeMonthFreshness(db,'KE_SKYPASS','ICN',dest,futureMonth,t);
  assert.equal((await check(now)).collected_at,iso(observed));
  for (const note of ['already_fresh_today','pruned_invalid_scope']) {
    put.run(dest, futureMonth, 'done', iso(now), iso(now), note);
  }
  assert.equal((await check(now+60000)).fresh,false);
}

/* 3) 공개 상태 조회: 대기 중이면 신선도를 다시 재지 않고, 큐 개수 COUNT 도 하지 않는다 */
{
  const scope = { origin: 'ICN', destination: destinations[10], month: futureMonth };
  const post = await request.onRequestPost({
    request: new Request('https://example.test/api/air/refresh-request', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7' },
      body: JSON.stringify(scope)
    }), env
  });
  const queued = await post.json();
  assert.equal(queued.status, 'queued');
  assert.deepEqual(Object.keys(queued.queue).sort(), ['daily_limit', 'fresh_policy', 'requester_limit']);

  db.resetStats();
  const get = await request.onRequestGet({
    request: new Request(`https://example.test/api/air/refresh-request?${new URLSearchParams(scope)}`), env
  });
  const polled = await get.json();
  assert.equal(polled.status, 'pending');
  assert.equal(polled.fresh, null, 'no freshness re-check while the request waits');
  assert.equal(db.stats.queries, 1, 'a status poll is one indexed lookup');
}

/* 4) 워커 인출: 일괄 정리 없이 인출 때 한 건씩 12시간 판정, counts 는 pending·processing 만 */
{
  raw.prepare(`UPDATE air_refresh_queue SET status = 'done', finished_at = ?, note = 'test_cleanup' WHERE status = 'pending'`).run(iso(now));
  const enqueue = raw.prepare(`INSERT INTO air_refresh_queue (origin, destination, month, status, requested_at, attempts)
    VALUES ('ICN', ?, ?, 'pending', ?, 0)`);
  enqueue.run(destinations[3], futureMonth, iso(now - 50 * 60000)); // 3번은 위에서 full-scope 3시간 전 → 최신
  enqueue.run(destinations[20], futureMonth, iso(now - 40 * 60000)); // 오래된 기록뿐 → 수집 대상

  const call = (url, init = {}) => queue.onRequestGet({
    request: new Request(url, { ...init, headers: { Authorization: `Bearer ${TOKEN}` } }), env
  });
  db.resetStats();
  const claimed = await (await call('https://example.test/api/air/refresh-queue')).json();
  assert.equal(claimed.item.destination, destinations[20], 'fresh pending is skipped, stale one is claimed');
  assert.equal(claimed.fresh.fresh, false);
  assert.deepEqual(Object.keys(claimed.counts).sort(), ['pending', 'processing']);
  assert.ok(db.stats.queries <= 50, `D1 per-invocation query cap (${db.stats.queries})`);
  const skippedRow = raw.prepare(`SELECT status, note FROM air_refresh_queue WHERE destination = ? AND month = ? ORDER BY id DESC LIMIT 1`)
    .get(destinations[3], futureMonth);
  assert.equal(skippedRow.status, 'done');
  assert.match(skippedRow.note, /^skipped_fresh_server/);
  const bulk = db.stats.log.filter(entry => /EXISTS/i.test(entry.sql));
  assert.equal(bulk.length, 0, 'no per-poll bulk EXISTS sweep over pending rows');

  const peek = await (await call('https://example.test/api/air/refresh-queue?peek=1')).json();
  assert.ok('done_24h' in peek.counts && 'failed_24h' in peek.counts, 'peek keeps the 24h monitor counts');
}

console.log('PASS: freshness reads one route-month inside 12h, status polls skip re-checks, claim checks lazily, counts trimmed');
