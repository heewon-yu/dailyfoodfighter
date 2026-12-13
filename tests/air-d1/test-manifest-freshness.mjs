/**
 * /air/ 상단 '마지막 데이터 생성' 시각 — 항상 최신 D1·웹큐 시각을 보여 주는지 검사.
 *
 *   node --experimental-sqlite tests/air-d1/test-manifest-freshness.mjs
 *
 * 배경 (2026-12-03 유희원 님 확인)
 *   휴대폰에서 새로고침해도 상단 시각이 직전 캐시(09:46 KST)에 머물렀다. 원인은 두 가지였다.
 *    · /api/air/manifest 응답이 `public, max-age=60` 이라 브라우저가 1분간 예전 본문을 재사용했다.
 *    · 정적 스냅숏이 48시간 안이면 getManifest() 가 D1 매니페스트를 아예 부르지 않아,
 *      상단 시각이 스냅숏 시점에 고정됐다.
 *
 * 확인하는 것
 *   · manifest 응답은 MISS/HIT/BYPASS 어느 경로에서도 `no-store, must-revalidate`.
 *   · 본문 좌석 데이터 경로(정적 우선)는 그대로 — app.js 는 상단 시각용으로만 D1 을 1회 조회한다
 *     (d1StampMeta → fetchJson(API_ROOT + "manifest", "no-store"), 결과를 manifestMeta 가 더 최근 것만 채택).
 *   · 캐시 버스팅(?v=) 이 올라가 있다.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MockD1 } from './fake-d1.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const manifestHandler = await import(path.join(repoRoot, 'functions/api/air/manifest.js'));

const EXPECTED_CACHE = 'no-store, must-revalidate';

let passed = 0;
function ok(condition, message, detail) {
  if (condition) { passed += 1; return; }
  console.error(`FAIL  ${message}`, detail === undefined ? '' : JSON.stringify(detail).slice(0, 400));
  process.exitCode = 1;
}
function eq(actual, expected, message) {
  ok(Object.is(actual, expected), message, { actual, expected });
}

function installCaches() {
  const store = new Map();
  globalThis.caches = {
    default: {
      async match(request) {
        const key = typeof request === 'string' ? request : request.url;
        const hit = store.get(key);
        if (!hit) return undefined;
        return new Response(hit.body, { status: hit.status, headers: hit.headers });
      },
      async put(request, response) {
        const key = typeof request === 'string' ? request : request.url;
        const body = await response.text();
        store.set(key, { body, status: response.status, headers: Object.fromEntries(response.headers) });
      }
    }
  };
  return store;
}

async function callManifest(env, query = '') {
  const request = new Request(`https://dailyfoodfighter.com/api/air/manifest${query}`);
  const response = await manifestHandler.onRequestGet({ request, env });
  const payload = await response.clone().json();
  return { response, payload, cache: response.headers.get('X-Air-Cache'), control: response.headers.get('Cache-Control') };
}

installCaches();
const db = new MockD1();
db.exec(fs.readFileSync(path.join(repoRoot, 'functions/api/air/schema.sql'), 'utf8'));

const collectedAt = '2026-12-03T01:23:02.000Z';   // 2026-12-03 10:23:02 KST — 웹큐가 방금 올린 값
db.db.prepare(
  `INSERT INTO air_award_dates
     (program, origin, destination, departure_date, month, cabin, status, collected_at, updated_at,
      source_updated_at)
   VALUES ('KE_SKYPASS','ICN','NRT','2026-12-20','2026-12','business','available',?,?,?)`
).run(collectedAt, collectedAt, collectedAt);
db.db.prepare(
  `INSERT INTO air_ingest_runs (program, origin, destination, month, upserted, collected_at, received_at)
   VALUES ('KE_SKYPASS','ICN','NRT','2026-12',1,?,?)`
).run(collectedAt, collectedAt);

const env = { AIR_DB: db, AIR_INGEST_TOKEN: 'test-token-1234567890' };

/* 1) 첫 호출(MISS) — 본문은 D1 최신 시각, 헤더는 캐시 금지 */
{
  const first = await callManifest(env);
  eq(first.response.status, 200, 'manifest 200');
  eq(first.payload.ok, true, 'manifest ok');
  eq(first.payload.generated_at, collectedAt, 'generated_at = D1 최신 수집 시각');
  eq(first.control, EXPECTED_CACHE, 'MISS 응답도 no-store');
  ok(['MISS', 'BYPASS'].includes(first.cache), '첫 호출은 엣지 재계산', first.cache);
}

/* 2) 두 번째 호출(HIT) — 엣지 캐시로 D1 은 1행만 읽되, 브라우저에는 캐시 금지 헤더 */
{
  db.resetStats();
  const second = await callManifest(env);
  eq(second.cache, 'HIT', '두 번째 호출은 엣지 캐시 HIT', second.cache);
  eq(second.control, EXPECTED_CACHE, 'HIT 응답도 no-store (브라우저가 예전 시각을 재사용하지 않는다)');
  eq(second.payload.generated_at, collectedAt, 'HIT 본문도 최신 시각');
  ok(db.stats.rowsReturned <= 1, 'HIT 시 D1 읽기 1행(세대 확인)', db.stats.rowsReturned);
}

/* 3) 캐시 우회(수집기 verify·점검)도 같은 헤더 */
{
  const bypass = await callManifest(env, '?fresh=1');
  eq(bypass.cache, 'BYPASS', '?fresh=1 은 캐시 우회', bypass.cache);
  eq(bypass.control, EXPECTED_CACHE, 'BYPASS 응답도 no-store');
}

/* ------------------------------------------------ 프론트: 상단 시각만 D1 조회 */
const code = fs.readFileSync(path.join(repoRoot, 'air/assets/app.js'), 'utf8');
const has = (hay, needle, why) => ok(hay.includes(needle), why);

has(code, 'fetchJson(API_ROOT + "manifest", "no-store")', '상단 시각용 manifest 조회는 cache: "no-store"');
ok(!code.includes('fetchJson(API_ROOT + "manifest", "default")'), '예전 default(브라우저 캐시) 호출이 남아 있지 않다');
has(code, 'function d1StampMeta()', '상단 시각 전용 D1 조회(d1StampMeta)');
has(code, 'function laterStamp(a, b)', '두 시각 중 더 최근을 고르는 비교');
has(code, 'generatedAt = laterStamp(generatedAt, live.generated_at)', 'manifestMeta 가 더 최근 D1 시각 채택');
has(code, 'manifest.data_source !== "d1" && sourceOverride() !== "static"', '정적 스냅숏을 읽을 때만 D1 시각을 보태고 ?data=static 은 건드리지 않는다');
has(code, 'd1StampPromise', '같은 화면에서 D1 시각 조회는 한 번만');

const indexHtml = fs.readFileSync(path.join(repoRoot, 'air/index.html'), 'utf8');
const appVersion = Number(indexHtml.match(/\/air\/assets\/app\.js\?v=(\d+)/)?.[1]);
ok(Number.isInteger(appVersion) && appVersion >= 25, 'app.js 버전이 최초 freshness 수정 버전 이상이다');

if (!process.exitCode) {
  console.log(`PASS: /air/ 상단 시각이 정적 스냅숏에 머물지 않고 D1 최신 시각으로 올라간다 (${passed}개 검사)`);
}
