/**
 * /air/ 상단 '마지막 데이터 생성' 시각 — 실제 app.js 를 돌려 확인한다.
 *
 *   node tests/air-d1/test-manifest-meta-live.mjs
 *
 * 배경: 정적 스냅숏(09:46 KST)이 48시간 안이면 getManifest() 가 D1 매니페스트를 부르지 않아
 *       상단 시각이 스냅숏에 멈춰 있었다(2026-12-03 유희원 님 확인, D1 실제 값 10:23 KST).
 * 확인: 정적 스냅숏을 읽어도 manifestMeta() 는 D1(/api/air/manifest, no-store)의 최신
 *       generated_at 을 채택해 상단 시각이 10:23 KST 로 올라간다. ?data=static 이면 D1 을 부르지 않는다.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const appPath = path.join(repoRoot, 'air/assets/app.js');
// Keep the manifest shape, but fix timestamps so the scenario never expires.
const NOW = new Date('2026-12-03T01:24:00Z');
const nativeDate = Date;
class FixtureDate extends nativeDate {
  constructor(...args) { super(...(args.length ? args : [NOW.getTime()])); }
  static now() { return NOW.getTime(); }
}
const staticIndex = JSON.parse(fs.readFileSync(path.join(repoRoot, 'air/data/preview/index.json'), 'utf8'));
staticIndex.generated_at = '2026-12-03T00:46:00.000Z';
staticIndex.updated_at = staticIndex.generated_at;

/* D1 이 웹큐로 방금 올린 값 (2026-12-03 10:23 KST) */
const D1_GENERATED = '2026-12-03T01:23:02.527Z';
const D1_PAYLOAD = {
  ok: true,
  source: 'd1',
  mode: 'production',
  schema_version: 3,
  generated_at: D1_GENERATED,
  updated_at: '2026-12-03T01:23:10.276Z',
  total: staticIndex.total,
  snapshot: 'd1',
  files: staticIndex.files.map(file => ({ month: file.month, total: file.total })),
  months: staticIndex.files.map(file => file.month),
  regions: [],
  last_success_at: D1_GENERATED,
  last_error: null,
  collection: { method: 'D1', logged_in: false, routes: [], months: staticIndex.files.map(f => f.month) }
};

const manifestCalls = [];

function makeFetch() {
  return async (input, init = {}) => {
    const url = new URL(String(input), 'https://dailyfoodfighter.test');
    if (url.pathname === '/air/data/preview/index.json') {
      return new Response(JSON.stringify(staticIndex), {
        status: 200, headers: { 'content-type': 'application/json' }
      });
    }
    if (url.pathname === '/api/air/manifest') {
      manifestCalls.push({ cache: init.cache || null, search: url.search });
      return new Response(JSON.stringify(D1_PAYLOAD), {
        status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store, must-revalidate' }
      });
    }
    return new Response('not found', { status: 404 });
  };
}

function installBrowserGlobals(fetchImpl, search = '') {
  globalThis.window = globalThis;
  globalThis.Date = FixtureDate;
  globalThis.location = {
    origin: 'https://dailyfoodfighter.test',
    href: `https://dailyfoodfighter.test/air/${search}`,
    search,
    pathname: '/air/'
  };
  globalThis.document = {
    readyState: 'loading',                 // 부팅하지 않고 로직만 부른다
    addEventListener() {}, removeEventListener() {},
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement(tag) {
      return {
        tagName: String(tag).toUpperCase(), style: {}, dataset: {}, children: [],
        classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
        append() {}, appendChild() {}, replaceChildren() {}, remove() {},
        setAttribute() {}, getAttribute() { return null; },
        addEventListener() {}, removeEventListener() {}, insertBefore() {}
      };
    },
    body: { dataset: {}, prepend() {}, append() {}, classList: { add() {}, remove() {} } },
    head: { append() {} }
  };
  globalThis.sessionStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
  globalThis.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
  globalThis.history = { replaceState() {}, pushState() {} };
  globalThis.fetch = fetchImpl;
}

async function loadApp() {
  const code = fs.readFileSync(appPath, 'utf8');
  const context = vm.createContext(globalThis);
  vm.runInContext(code, context, { filename: 'air/assets/app.js' });
  return globalThis.window.Air;
}

/* 1) 정적 스냅숏이 신선해도 상단 시각은 D1 최신 값으로 */
{
  manifestCalls.length = 0;
  installBrowserGlobals(makeFetch(), '');
  const Air = await loadApp();

  const meta = await Air.manifestMeta();

  assert.equal(Air.dataSource(), 'static', '본문 좌석 데이터는 정적 스냅숏 그대로');
  assert.ok(manifestCalls.length >= 1, '상단 시각용 D1 매니페스트를 한 번 부른다');
  assert.equal(manifestCalls[0].search, '?view=stamp', 'header requests only the compact timestamp');
  assert.equal(manifestCalls[0].cache, 'no-store', 'D1 시각 조회는 cache: "no-store"');
  assert.equal(meta.generatedAt, D1_GENERATED, 'generatedAt 은 더 최근인 D1 시각');
  assert.match(meta.generatedLabel, /10:23/, '상단 표기는 10:23 KST', meta.generatedLabel);
  assert.equal(meta.stale, false, '최신 시각이므로 오래된 데이터 아님');

  /* 같은 화면에서 두 번 불러도 D1 매니페스트는 한 번만 */
  const before = manifestCalls.length;
  await Air.manifestMeta();
  assert.equal(manifestCalls.length, before, '상단 시각 조회는 화면당 1회');
}

/* 2) ?data=static — 정적만 보는 모드에서는 D1 을 부르지 않는다 */
{
  manifestCalls.length = 0;
  installBrowserGlobals(makeFetch(), '?data=static');
  const Air = await loadApp();
  const meta = await Air.manifestMeta();

  assert.equal(manifestCalls.length, 0, '?data=static 이면 D1 매니페스트 호출 없음');
  assert.equal(meta.generatedAt, staticIndex.generated_at, '정적 스냅숏 시각 그대로');
}

console.log('PASS: 정적 스냅숏을 읽어도 /air/ 상단 시각은 D1 최신(10:23 KST)으로 올라간다 (실행 검사)');


const { MockD1 } = await import('./fake-d1.mjs');
const { onRequestGet } = await import('../../functions/api/air/manifest.js');
const db = new MockD1();
db.exec("CREATE TABLE air_month_summary (collected_max TEXT)");
db.db.prepare("INSERT INTO air_month_summary VALUES (?), (?)").run(staticIndex.generated_at, D1_GENERATED);
const request = new Request("https://dailyfoodfighter.test/api/air/manifest?view=stamp&fresh=1");
const response = await onRequestGet({ request, env: { AIR_DB: db } });
assert.equal(response.status, 200);
assert.equal((await response.json()).generated_at, D1_GENERATED);
assert.equal(db.stats.queries, 1);
assert.ok(db.stats.log.every(entry => !entry.sql.includes("air_award_dates") && !entry.sql.includes("air_routes")));
const unavailable = await onRequestGet({ request, env: { AIR_DB: new MockD1() } });
assert.equal(unavailable.status, 503);
console.log("PASS: header reads summary only, with no full-table fallback");
