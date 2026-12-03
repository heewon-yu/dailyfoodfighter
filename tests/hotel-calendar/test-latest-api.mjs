/**
 * /api/hotel/latest — 힐튼포숙지도 상단 '기준 시각'용 D1 최신 적재 시각 조회.
 *
 *   node --experimental-sqlite tests/hotel-calendar/test-latest-api.mjs
 *
 * 확인하는 것
 *   · D1 최신 observed_at 을 KST 'YYYY-MM-DD HH:MM KST' 로 돌려준다(웹큐가 스냅숏 뒤에 적재한 시각).
 *   · ORDER BY observed_at DESC LIMIT 1 이 인덱스(idx_hotel_cal_observed)를 타고 1행만 반환한다.
 *   · 행이 없으면 observedAt=null 인 ok:true(화면은 스냅숏 시각을 그대로 쓴다).
 *   · D1 바인딩이 없으면 503, 응답은 항상 no-store(브라우저·엣지가 예전 시각을 재사용하지 않는다).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MockD1 } from '../air-d1/fake-d1.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const latest = await import(path.join(repoRoot, 'functions/api/hotel/latest.js'));

let passed = 0;
function ok(condition, message, detail) {
  if (condition) { passed += 1; return; }
  console.error(`FAIL  ${message}`, detail === undefined ? '' : JSON.stringify(detail).slice(0, 400));
  process.exitCode = 1;
}
function eq(actual, expected, message) {
  ok(Object.is(actual, expected), message, { actual, expected });
}

function get(url = 'https://dailyfoodfighter.com/api/hotel/latest', init) {
  return new Request(url, init);
}

function insert(db, code, stayDate, observedAt, points = 60000) {
  db.db.prepare(
    `INSERT INTO hotel_calendar_observations
       (hotel_code, stay_date, month, adults, rooms, points, reward_type, cash_krw, extra_krw,
        value_per_point, currency, tax_included, source, observed_at, updated_at)
     VALUES (?, ?, ?, 2, 1, ?, 'standard', 500000, 0, 8.3, 'KRW', 1, 'HILTON_CDP', ?, ?)`
  ).run(code, stayDate, stayDate.slice(0, 7), points, observedAt, observedAt);
}

/* 1) D1 바인딩 없음 → 503, 캐시 금지 */
{
  const res = await latest.onRequestGet({ request: get(), env: {} });
  const body = await res.json();
  eq(res.status, 503, 'HOTEL_DB 없으면 503');
  eq(body.error, 'database_unavailable', 'error 코드');
  eq(res.headers.get('Cache-Control'), 'no-store, must-revalidate', '503 도 no-store');
}

const db = new MockD1();
const env = { HOTEL_DB: db };

/* 2) 아직 적재된 행이 없으면 ok:true + observedAt null */
{
  const res = await latest.onRequestGet({ request: get(), env });
  const body = await res.json();
  eq(res.status, 200, '빈 표 200');
  eq(body.ok, true, '빈 표 ok:true');
  eq(body.observedAt, null, '빈 표 observedAt null');
  eq(body.observedAtKst, null, '빈 표 observedAtKst null');
  const schema = db.db.prepare(
    `SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_hotel_cal_observed'`
  ).get();
  ok(schema && schema.name === 'idx_hotel_cal_observed', 'ensureSchema 가 observed_at 인덱스를 만든다', schema);
}

/* 3) 가장 최근 적재 시각을 KST 로 — 스냅숏(06:00) 뒤 웹큐가 10:20 에 적재한 상황 */
{
  insert(db, 'SELCICI', '2026-12-20', '2026-12-02T21:00:00.000Z');   // 12-03 06:00 KST
  insert(db, 'SELCICI', '2026-12-21', '2026-12-03T01:20:00.000Z');   // 12-03 10:20 KST  ← 최신
  insert(db, 'WAJJNB', '2026-12-22', '2026-12-02T23:40:00.000Z');    // 12-03 08:40 KST

  db.resetStats();
  const res = await latest.onRequestGet({ request: get(), env });
  const body = await res.json();

  eq(res.status, 200, '200');
  eq(body.ok, true, 'ok');
  eq(body.source, 'd1', 'source d1');
  eq(body.observedAt, '2026-12-03T01:20:00.000Z', '최신 observed_at');
  eq(body.observedAtKst, '2026-12-03 10:20 KST', '상단 표기 KST');
  eq(body.observedDate, '2026-12-03', 'KST 날짜');
  ok(Number.isFinite(body.ageSeconds) && body.ageSeconds >= 0, 'ageSeconds 계산', body.ageSeconds);
  eq(body.freshHours, 24, '신선도 기준 24시간');
  eq(res.headers.get('Cache-Control'), 'no-store, must-revalidate', '실시간 값은 캐시 금지');
  eq(db.stats.rowsReturned, 1, '한 번에 1행만 반환');

  const plan = db.db.prepare(
    `EXPLAIN QUERY PLAN
       SELECT observed_at FROM hotel_calendar_observations
        ORDER BY observed_at DESC LIMIT 1`
  ).all();
  const detail = plan.map(step => String(step.detail || '')).join(' | ');
  ok(detail.includes('idx_hotel_cal_observed'), '최신 시각 조회가 observed_at 인덱스를 쓴다', detail);
}

/* 4) GET 이 아닌 메서드 → 405 */
{
  const res = await latest.onRequest({ request: get(undefined, { method: 'POST' }), env });
  eq(res.status, 405, 'POST 405');
}

if (process.exitCode) {
  console.error('실패한 검사가 있습니다.');
} else {
  console.log(`PASS: /api/hotel/latest — 최신 D1 적재 시각을 KST로, 1행 읽기, no-store (${passed}개 검사)`);
}
