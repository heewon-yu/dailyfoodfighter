/**
 * /air/ 노선-월 데이터 버전 회귀 테스트 (2026-12-13).
 *   다른 노선만 배포돼 스냅숏 generated_at 이 늦어져도, 파일에 아직 반영되지 않은
 *   노선-월 D1 업로드(좌석 표식 추가·삭제)가 화면에 반영되는지 확인한다.
 *   node tests/air-d1/test-scope-version.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MockD1 } from './fake-d1.mjs';
import { seed, addRefreshUpload, loadIndex } from './seed.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

const manifestHandler = await import(path.join(repoRoot, 'functions/api/air/manifest.js'));
const routesHandler = await import(path.join(repoRoot, 'functions/api/air/routes.js'));
const changesHandler = await import(path.join(repoRoot, 'functions/api/air/changes.js'));

let passed = 0;
const failures = [];

function ok(condition, message, detail) {
  if (condition) { passed += 1; return; }
  failures.push({ message, detail });
  console.error(`FAIL  ${message}`, detail === undefined ? '' : JSON.stringify(detail).slice(0, 400));
}

function eq(actual, expected, message) {
  ok(actual === expected, message, { actual, expected });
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

const MIME = {
  '.json': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8'
};

/**
 * 브라우저 fetch 대역 — /api/air/* 는 실제 Pages Function 핸들러로, 나머지는 저장소 파일로 응답한다.
 */
function makeFetch(env, options = {}) {
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const target = new URL(String(input), 'https://dailyfoodfighter.test');
    calls.push(target.pathname + target.search);

    if (options.failD1 && target.pathname.startsWith('/api/air/')) {
      return new Response(JSON.stringify({ ok: false, error: 'database_unavailable' }), {
        status: 503, headers: { 'content-type': 'application/json' }
      });
    }

    if (target.pathname === '/api/air/manifest') {
      return manifestHandler.onRequestGet({ request: new Request(target.href), env });
    }
    if (target.pathname === '/api/air/routes') {
      return routesHandler.onRequestGet({ request: new Request(target.href), env });
    }
    if (target.pathname === '/api/air/changes') {
      return changesHandler.onRequestGet({ request: new Request(target.href), env });
    }
    if (target.pathname === '/api/air/refresh-request') {
      return new Response(JSON.stringify({ ok: false, error: 'skipped_in_test' }), { status: 503, headers: { 'content-type': 'application/json' } });
    }

    if (options.failStatic && target.pathname.startsWith('/air/data/')) {
      return new Response('not found', { status: 404 });
    }

    const file = path.join(repoRoot, decodeURIComponent(target.pathname));
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return new Response('not found', { status: 404 });
    const ext = path.extname(file);
    return new Response(fs.readFileSync(file), {
      status: 200,
      headers: { 'content-type': MIME[ext] || 'application/octet-stream' }
    });
  };
  return { fetchImpl, calls };
}

function installBrowserGlobals(fetchImpl, search = '') {
  const listeners = new Map();
  globalThis.window = globalThis;
  globalThis.location = {
    origin: 'https://dailyfoodfighter.test',
    href: `https://dailyfoodfighter.test/air/${search}`,
    search,
    pathname: '/air/'
  };
  globalThis.document = {
    readyState: 'loading',
    addEventListener(name, handler) { listeners.set(name, handler); },
    removeEventListener() {},
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement(tag) {
      return {
        tagName: String(tag).toUpperCase(),
        style: {},
        dataset: {},
        classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
        children: [],
        append() {}, appendChild() {}, replaceChildren() {}, remove() {},
        setAttribute() {}, getAttribute() { return null; },
        addEventListener() {}, removeEventListener() {},
        insertBefore() {}
      };
    }
  };
  const storage = new Map();
  globalThis.sessionStorage = {
    getItem: key => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key)
  };
  globalThis.fetch = fetchImpl;
  globalThis.history = { replaceState() {}, pushState() {} };
}

async function loadApp() {
  /* 캐시된 모듈 없이 매번 새로 평가한다. */
  const file = path.join(repoRoot, 'air/assets/app.js');
  const code = fs.readFileSync(file, 'utf8');
  const vm = await import('node:vm');
  const context = vm.createContext(globalThis);
  vm.runInContext(code, context, { filename: 'air/assets/app.js' });
  return globalThis.window.Air;
}

const TARGET = { origin: 'ICN', destination: 'FRA', month: '2027-12' };

function pickFlips(index) {
  /* 스냅숏 파일에서 대상 노선-월의 프레스티지 available 1일, unavailable 1일을 고른다. */
  const items = [];
  for (const entry of index.files) {
    if (entry.month !== TARGET.month) continue;
    const part = JSON.parse(fs.readFileSync(path.join(repoRoot, 'air/data/preview', entry.path), 'utf8'));
    for (const item of part.items) {
      if (item.origin === TARGET.origin && item.destination === TARGET.destination && item.cabin === 'business') items.push(item);
    }
  }
  const todayKst = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const future = items.filter(item => item.departure_date >= todayKst).sort((a, b) => a.departure_date.localeCompare(b.departure_date));
  const removeMark = future.find(item => item.status === 'available');
  const addMark = future.find(item => item.status === 'unavailable');
  return { items, removeMark, addMark };
}

/** 대상 노선-월이 at 시각에 D1 에 다시 올라온 상황(일일 증분) — 표식 1개 삭제·1개 추가. */
function dailyUpload(d1, at, flips) {
  d1.db.exec('BEGIN');
  d1.db.prepare(`UPDATE air_award_dates SET collected_at = ?, updated_at = ?
                  WHERE origin = ? AND destination = ? AND month = ?`)
    .run(at, at, TARGET.origin, TARGET.destination, TARGET.month);
  const set = d1.db.prepare(`UPDATE air_award_dates SET status = ?
                              WHERE origin = ? AND destination = ? AND departure_date = ? AND cabin = 'business'`);
  set.run('unavailable', TARGET.origin, TARGET.destination, flips.removeMark.departure_date);
  set.run('available', TARGET.origin, TARGET.destination, flips.addMark.departure_date);
  d1.db.prepare(`INSERT INTO air_ingest_runs
                   (program, origin, destination, month, upserted, pruned, collected_at, received_at, actor)
                 VALUES ('KE_SKYPASS', ?, ?, ?, 62, 0, ?, ?, 'daily')`)
    .run(TARGET.origin, TARGET.destination, TARGET.month, at, at);
  d1.db.exec('COMMIT');
}

/** 스냅숏 index.json 만 바꿔서 내려 준다(다른 노선 배포로 generated_at 만 늦어진 상황). */
function withIndex(fetchImpl, mutate) {
  return async (input, init) => {
    const target = new URL(String(input), 'https://dailyfoodfighter.test');
    if (target.pathname === '/air/data/preview/index.json') {
      const index = JSON.parse(fs.readFileSync(path.join(repoRoot, 'air/data/preview/index.json'), 'utf8'));
      return new Response(JSON.stringify(mutate(index)), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return fetchImpl(input, init);
  };
}

function businessStatus(rows, date) {
  const row = rows.find(r => r.origin === TARGET.origin && r.destination === TARGET.destination &&
    r.date === date && r.cabinKey === 'business');
  return row ? row.status : null;
}

async function main() {
  const index = loadIndex(repoRoot);
  const flips = pickFlips(index);
  ok(flips.removeMark && flips.addMark, '대상 노선-월에 available·unavailable 날짜가 모두 있다', flips.items.length);
  if (!flips.removeMark || !flips.addMark) return report();

  const fileVersion = flips.items.reduce((max, item) => (item.collected_at > max ? item.collected_at : max), '');
  const now = Date.now();
  const uploadAt = new Date(now - 2 * 3600e3).toISOString();          // 일일 증분 업로드
  const laterGenerated = new Date(now - 1 * 3600e3).toISOString();    // 그 뒤 다른 노선만 배포
  ok(Date.parse(fileVersion) < Date.parse(uploadAt), '파일 버전은 업로드보다 이르다', { fileVersion, uploadAt });

  /* ------------------------------ 1) 다른 노선 배포로 generated_at 이 업로드보다 늦어진 경우 */
  {
    installCaches();
    const d1 = new MockD1();
    seed(d1, repoRoot);
    dailyUpload(d1, uploadAt, flips);
    const env = { AIR_DB: d1, AIR_INGEST_TOKEN: 'test-token-1234567890' };

    const { fetchImpl, calls } = makeFetch(env);
    const fetchLater = withIndex(fetchImpl, idx => ({ ...idx, generated_at: laterGenerated, last_success_at: laterGenerated }));
    installBrowserGlobals(fetchLater, '');
    const Air = await loadApp();

    d1.resetStats();
    const payload = await Air.loadRows({});
    eq(Air.dataSource(), 'static', '출처는 정적 스냅숏(+오버레이)');
    eq(businessStatus(payload.rows, flips.removeMark.departure_date), 'unavailable',
      `표식 삭제 반영: ${flips.removeMark.departure_date} available → unavailable`);
    eq(businessStatus(payload.rows, flips.addMark.departure_date), 'available',
      `표식 추가 반영: ${flips.addMark.departure_date} unavailable → available`);
    const scoped = payload.rows.filter(r => r.origin === TARGET.origin && r.destination === TARGET.destination && r.month === TARGET.month);
    ok(scoped.length > 0 && scoped.every(r => r.collectedAt === uploadAt), '대상 노선-월 행은 모두 D1 업로드 버전', scoped.length);
    const scopeCalls = calls.filter(u => u.startsWith('/api/air/routes'));
    eq(scopeCalls.length, 1, '노선-월 행 조회는 1회(바뀐 노선-월만)');
    ok(scopeCalls.every(u => decodeURIComponent(u).includes(`${TARGET.origin}-${TARGET.destination}-${TARGET.month}`) &&
      !decodeURIComponent(u).includes(',')), '조회 대상은 그 노선-월 하나', scopeCalls);
    ok(d1.stats.rowsScanned <= 810 + 70, 'D1 읽기는 변경 로그 창 + 그 노선-월 행', d1.stats.rowsScanned);
    ok(!calls.some(u => u.startsWith('/api/air/refresh-request')), '새 조회 요청(웹큐)을 만들지 않는다');

    /* 다른 노선-월은 스냅숏 그대로 */
    installCaches();
    const staticOnly = makeFetch(env, { failD1: true });
    installBrowserGlobals(withIndex(staticOnly.fetchImpl, idx => ({ ...idx, generated_at: laterGenerated })), '');
    const Plain = await loadApp();
    const plain = await Plain.loadRows({});
    const key = r => `${r.origin}-${r.destination}-${r.date}-${r.cabinKey}-${r.status}`;
    const others = rows => rows.filter(r => !(r.origin === TARGET.origin && r.destination === TARGET.destination && r.month === TARGET.month)).map(key).sort();
    ok(JSON.stringify(others(payload.rows)) === JSON.stringify(others(plain.rows)), '대상 밖 노선-월은 스냅숏과 동일');
    console.log(`[1] generated_at 지연: ${TARGET.origin}-${TARGET.destination}-${TARGET.month} 표식 삭제·추가 반영 · D1 ${d1.stats.rowsScanned}행 · routes ${scopeCalls.length}회`);
  }

  /* ------------------------------ 2) 파일이 이미 그 버전을 담고 있으면 D1 행을 읽지 않는다 */
  {
    installCaches();
    const d1 = new MockD1();
    seed(d1, repoRoot);
    /* 파일 버전과 같은 시각의 업로드 이력 — 이미 배포 파일에 들어 있는 데이터 */
    d1.db.prepare(`INSERT INTO air_ingest_runs (program, origin, destination, month, upserted, pruned, collected_at, received_at, actor)
                   VALUES ('KE_SKYPASS', ?, ?, ?, 62, 0, ?, ?, 'daily')`)
      .run(TARGET.origin, TARGET.destination, TARGET.month, fileVersion, new Date(now - 1800e3).toISOString());
    const env = { AIR_DB: d1, AIR_INGEST_TOKEN: 'test-token-1234567890' };
    const { fetchImpl, calls } = makeFetch(env);
    installBrowserGlobals(withIndex(fetchImpl, idx => ({ ...idx, generated_at: laterGenerated })), '');
    const Air = await loadApp();
    d1.resetStats();
    const payload = await Air.loadRows({});
    ok(!calls.some(u => u.startsWith('/api/air/routes')), '파일이 최신이면 routes 를 부르지 않는다', calls.filter(u => u.includes('routes')));
    eq(businessStatus(payload.rows, flips.removeMark.departure_date), 'available', '파일 값 유지');
    console.log(`[2] 파일 최신: routes 0회 · D1 ${d1.stats.rowsScanned}행`);
  }

  /* ------------------------------ 3) 파일보다 오래된 D1 값으로 덮지 않는다 */
  {
    installCaches();
    const d1 = new MockD1();
    seed(d1, repoRoot);
    const older = new Date(Date.parse(fileVersion) - 3600e3).toISOString();
    dailyUpload(d1, older, flips);
    const env = { AIR_DB: d1, AIR_INGEST_TOKEN: 'test-token-1234567890' };
    const { fetchImpl, calls } = makeFetch(env);
    installBrowserGlobals(withIndex(fetchImpl, idx => ({ ...idx, generated_at: laterGenerated })), '');
    const Air = await loadApp();
    const payload = await Air.loadRows({});
    eq(businessStatus(payload.rows, flips.removeMark.departure_date), 'available', '더 오래된 D1 값은 무시(파일 값 유지)');
    ok(!calls.some(u => u.startsWith('/api/air/routes')), '오래된 D1 값은 읽지도 않는다');
  }

  /* ------------------------------ 4) 월 필터(달력)에서도 같은 판단 */
  {
    installCaches();
    const d1 = new MockD1();
    seed(d1, repoRoot);
    dailyUpload(d1, uploadAt, flips);
    const env = { AIR_DB: d1, AIR_INGEST_TOKEN: 'test-token-1234567890' };
    const { fetchImpl } = makeFetch(env);
    installBrowserGlobals(withIndex(fetchImpl, idx => ({ ...idx, generated_at: laterGenerated })), '');
    const Air = await loadApp();
    const payload = await Air.loadRows({ month: TARGET.month });
    eq(businessStatus(payload.rows, flips.removeMark.departure_date), 'unavailable', '월 필터: 표식 삭제 반영');
    eq(businessStatus(payload.rows, flips.addMark.departure_date), 'available', '월 필터: 표식 추가 반영');
    const target = payload.rows.find(r => r.origin === TARGET.origin && r.destination === TARGET.destination);
    ok(target && target.region === 'europe', '갈아 끼운 행도 원래 권역(europe)을 유지', target && target.region);
  }

  return report();
}

function report() {
  if (failures.length) {
    console.error(`\n${failures.length}개 실패 / ${passed}개 통과`);
    process.exitCode = 1;
    return;
  }
  console.log(`\n전부 통과: ${passed}개 검사`);
}

await main();
