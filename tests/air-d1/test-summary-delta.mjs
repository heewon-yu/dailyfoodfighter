/**
 * air_month_summary 델타 갱신 검증 — 2026-12-10 D1 rows_read 절감 변경.
 *
 *   node tests/air-d1/test-summary-delta.mjs
 *
 * 확인하는 것
 *  1) 월 첫 업로드(집계 행 없음)에서 전체 달 COUNT 로 한 번 만들어지는가
 *  2) 두 번째 업로드부터는 '노선-월 행 수 변화분'만 더해도 그 달 실제 행 수와 일치하는가
 *  3) 행이 줄어드는 업로드(prune)에서도 total 이 실제 행 수로 따라오는가
 *  4) 업로드 1회의 D1 읽기 행 수가 '달 전체'가 아니라 '노선-월 수십 행' 수준인가
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MockD1 } from './fake-d1.mjs';
import { seed } from './seed.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const routesHandler = await import(path.join(repoRoot, 'functions/api/air/routes.js'));

let passed = 0;
const failures = [];
function ok(condition, message, detail) {
  if (condition) { passed += 1; return; }
  failures.push(message);
  console.error(`FAIL  ${message}`, detail === undefined ? '' : JSON.stringify(detail).slice(0, 400));
}

const TOKEN = 'test-token-1234567890';
const env = { AIR_INGEST_TOKEN: TOKEN };

function installCaches() {
  const store = new Map();
  globalThis.caches = {
    default: {
      async match(request) {
        const hit = store.get(typeof request === 'string' ? request : request.url);
        return hit ? new Response(hit.body, { status: 200, headers: hit.headers }) : undefined;
      },
      async put(request, response) {
        const url = typeof request === 'string' ? request : request.url;
        store.set(url, { body: await response.clone().text(), headers: { 'Content-Type': 'application/json' } });
      },
      async delete() { return true; }
    }
  };
}

async function upload(origin, destination, month, dates, status = 'available') {
  const collected = new Date().toISOString();
  const items = [];
  for (const date of dates) {
    items.push({ departure_date: date, cabin: 'business', status, first_combined: false, collected_at: collected });
    items.push({ departure_date: date, cabin: 'first', status: 'unknown', first_combined: false, collected_at: collected });
  }
  const response = await routesHandler.onRequestPost({
    request: new Request('https://dailyfoodfighter.com/api/air/routes', {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin, destination, month, collected_at: collected, items })
    }),
    env
  });
  return response.json();
}

function monthTotal(d1, month) {
  const row = d1.db.prepare('SELECT total, collected_max FROM air_month_summary WHERE month = ?').get(month);
  return row || null;
}

function actualCount(d1, month) {
  return d1.db.prepare('SELECT COUNT(*) AS n FROM air_award_dates WHERE month = ?').get(month).n;
}

async function main() {
  installCaches();
  const d1 = new MockD1();
  seed(d1, repoRoot);
  env.AIR_DB = d1;

  const month = '2027-09';
  const monthRows = actualCount(d1, month);
  ok(monthRows > 0, `시드에 ${month} 행이 있어야 한다`, monthRows);
  ok(monthTotal(d1, month) === null, '시드 직후에는 월별 집계 행이 없다');

  /* 1) 월 첫 업로드 — 집계 행을 전체 COUNT 로 만든다 */
  d1.resetStats();
  const first = await upload('ICN', 'GUM', month, [`${month}-03`, `${month}-04`]);
  ok(first.ok === true && first.upserted === 4, '첫 업로드 성공', first);
  const afterFirst = monthTotal(d1, month);
  ok(afterFirst !== null, '첫 업로드가 집계 행을 만든다');
  ok(afterFirst.total === actualCount(d1, month), '첫 업로드 후 total == 그 달 실제 행 수',
    { total: afterFirst && afterFirst.total, actual: actualCount(d1, month) });
  const firstRead = d1.stats.rowsReturned;

  /* 2) 두 번째 업로드 — 다른 노선-월 추가(델타 +) */
  d1.resetStats();
  const dates = Array.from({ length: 10 }, (_, i) => `${month}-${String(10 + i).padStart(2, '0')}`);
  const second = await upload('ICN', 'DAD', month, dates);
  ok(second.ok === true, '두 번째 업로드 성공', second);
  const afterSecond = monthTotal(d1, month);
  ok(afterSecond.total === actualCount(d1, month), '두 번째 업로드 후 total == 실제 행 수',
    { total: afterSecond.total, actual: actualCount(d1, month) });
  const secondRead = d1.stats.rowsReturned;
  ok(secondRead <= monthRows, '업로드 1회 읽기가 그 달 전체(COUNT)보다 작다',
    { secondRead, monthRows });

  /* 3) 같은 노선-월을 더 적은 날짜로 다시 올림(prune) — 델타 − */
  const third = await upload('ICN', 'DAD', month, [`${month}-10`, `${month}-11`]);
  ok(third.ok === true, '세 번째 업로드 성공', third);
  const afterThird = monthTotal(d1, month);
  ok(afterThird.total === actualCount(d1, month), 'prune 후에도 total == 실제 행 수',
    { total: afterThird.total, actual: actualCount(d1, month) });

  /* 4) 여러 번 반복해도 누적 오차가 없다 */
  for (let i = 0; i < 5; i += 1) {
    await upload('ICN', 'GUM', month, [`${month}-03`, `${month}-04`, `${month}-05`]);
  }
  const afterLoop = monthTotal(d1, month);
  ok(afterLoop.total === actualCount(d1, month), '반복 업로드 후에도 total == 실제 행 수',
    { total: afterLoop.total, actual: actualCount(d1, month) });

  /* 5) 다른 달은 영향 없음 */
  const otherMonth = '2027-01';
  const other = monthTotal(d1, otherMonth);
  ok(other === null || other.total === actualCount(d1, otherMonth), '다른 달 집계는 그대로',
    { other, actual: actualCount(d1, otherMonth) });

  console.log(`\n첫 업로드 읽기 ${firstRead}행 / 두 번째 ${secondRead}행 / 그 달 전체 ${monthRows}행`);
  if (failures.length) {
    console.error(`실패 ${failures.length}건`);
    process.exit(1);
  }
  console.log(`전부 통과: ${passed}개 검사`);
}

await main();
