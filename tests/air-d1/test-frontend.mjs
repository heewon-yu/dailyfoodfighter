/**
 * /air/ 프론트(app.js) 데이터 계층 통합 테스트.
 *   실제 app.js 를 그대로 로드해, 정적 스냅숏 + D1 변경분 오버레이가
 *   화면에 넘기는 행을 만들고 D1 읽기량을 잰다.
 *   node tests/air-d1/test-frontend.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MockD1 } from './fake-d1.mjs';
import { seed, addRefreshUpload, loadIndex } from './seed.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

const manifestHandler = await import('../../functions/api/air/manifest.js');
const routesHandler = await import('../../functions/api/air/routes.js');
const changesHandler = await import('../../functions/api/air/changes.js');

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

async function main() {
  installCaches();
  const d1 = new MockD1();
  const seeded = seed(d1, repoRoot);
  const index = loadIndex(repoRoot);
  const env = { AIR_DB: d1, AIR_INGEST_TOKEN: 'test-token-1234567890' };

  /* ---------------------------------------------------- 1) 정적 스냅숏 우선 */
  {
    const { fetchImpl, calls } = makeFetch(env);
    installBrowserGlobals(fetchImpl, '');
    const Air = await loadApp();

    d1.resetStats();
    const payload = await Air.loadRows({});
    const d1Rows = d1.stats.rowsScanned;

    eq(payload.rows.length, seeded.rowCount, '정적 스냅숏 전체 행 수 유지');
    eq(Air.dataSource(), 'static', '기본 데이터 출처는 정적 스냅숏');
    /* D1 읽기(과금 단위=읽은 행)는 변경 로그 스캔 창(기본 800행) + 몇 행이다. 노선-월 행은 읽지 않는다. */
    ok(d1Rows <= 810, 'D1 읽기는 변경 로그 창 이하(변경분 확인만)', d1Rows);
    ok(!calls.some(url => url.startsWith('/api/air/routes')), '파일이 최신이면 노선-월 행(routes)을 읽지 않는다', calls.filter(u => u.includes('routes')));
    ok(!calls.some(url => url.startsWith('/api/air/manifest')), 'D1 매니페스트는 호출하지 않는다', calls.filter(u => u.includes('manifest')));
    ok(calls.some(url => url.startsWith('/api/air/changes')), 'changes 는 호출한다');

    const meta = await Air.manifestMeta();
    eq(meta.dataSource, 'static', 'manifestMeta dataSource=static');
    ok(meta.generatedAt === index.generated_at, '기준 시각은 스냅숏 generated_at');

    console.log(`[1] 정적 우선: 행 ${payload.rows.length.toLocaleString()} · D1 ${d1Rows}행 · 요청 ${calls.length}건`);
  }

  /* -------------------------------- 2) 재조회 큐가 한 노선-월을 D1 에만 올린 경우 */
  {
    const target = { origin: 'ICN', destination: 'ORD', month: '2026-12' };

    /* 먼저 스냅숏만으로 그 노선-월의 행 수를 센다(교체 전 기준). */
    installCaches();
    const snapshotOnly = makeFetch(env, { failD1: true });
    installBrowserGlobals(snapshotOnly.fetchImpl, '');
    const SnapshotAir = await loadApp();
    const before = await SnapshotAir.loadRows({});
    const staticScoped = before.rows.filter(row =>
      row.origin === target.origin && row.destination === target.destination && row.month === target.month).length;
    const staticOther = before.rows.length - staticScoped;

    const collectedAt = new Date(Date.parse(index.generated_at) + 3 * 3600e3).toISOString();
    addRefreshUpload(d1, { ...target, collected_at: collectedAt, status: 'available' });

    installCaches();
    const { fetchImpl } = makeFetch(env);
    installBrowserGlobals(fetchImpl, '');
    const Air = await loadApp();

    d1.resetStats();
    const payload = await Air.loadRows({});
    const d1Rows = d1.stats.rowsScanned;

    const scoped = payload.rows.filter(row =>
      row.origin === target.origin && row.destination === target.destination && row.month === target.month);

    const todayKst = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    const visibleDays = Array.from({ length: 31 }, (_, index) => `${target.month}-${String(index + 1).padStart(2, '0')}`)
      .filter(date => date >= todayKst).length;
    const expectedScoped = visibleDays * 2;
    eq(scoped.length, expectedScoped, '오버레이한 노선-월 행 수(지난 날짜 제외 × 2등급)');
    ok(scoped.every(row => row.status === 'available'), '오버레이 행은 D1 상태를 따른다');
    ok(scoped.every(row => row.collectedAt === collectedAt), '오버레이 행은 D1 수집 시각을 따른다');
    eq(payload.rows.filter(row =>
      !(row.origin === target.origin && row.destination === target.destination && row.month === target.month)).length,
      staticOther, '대상 밖의 미래 스냅숏 행은 유지');
    eq(payload.rows.length, staticOther + expectedScoped,
      `다른 노선-월은 스냅숏 그대로(교체 ${staticScoped} → ${expectedScoped}행)`);
    ok(d1Rows <= 810 + 70, '오버레이 포함 D1 읽기는 창 + 그 노선-월 행(62행)', d1Rows);

    console.log(`[2] 오버레이: ${target.origin}-${target.destination}-${target.month} ${expectedScoped}행 교체 · 총 ${payload.rows.length.toLocaleString()}행 · D1 ${d1Rows}행`);
  }

  /* --------------------------------------------- 3) D1 장애 — 스냅숏만으로 동작 */
  {
    installCaches();
    const { fetchImpl } = makeFetch(env, { failD1: true });
    installBrowserGlobals(fetchImpl, '');
    const Air = await loadApp();

    const payload = await Air.loadRows({});
    eq(payload.rows.length, seeded.rowCount, 'D1 장애에도 스냅숏 전체 행을 보여 준다');
    eq(Air.dataSource(), 'static', 'D1 장애 시 출처 static');
  }

  /* ------------------------------------- 4) 정적 파일 장애 — D1 전체 경로로 폴백 */
  {
    installCaches();
    const { fetchImpl } = makeFetch(env, { failStatic: true });
    installBrowserGlobals(fetchImpl, '');
    const Air = await loadApp();

    d1.resetStats();
    const payload = await Air.loadRows({});
    ok(payload.rows.length > 1000, '정적 장애 시 D1 에서 읽어 화면을 채운다', payload.rows.length);
    eq(Air.dataSource(), 'd1', '폴백 시 출처 d1');
  }

  /* ------------------------------------- 5) ?data=static — D1 을 한 번도 부르지 않는다 */
  {
    installCaches();
    const { fetchImpl, calls } = makeFetch(env);
    installBrowserGlobals(fetchImpl, '?data=static');
    const Air = await loadApp();

    await Air.loadRows({});
    ok(!calls.some(url => url.startsWith('/api/air/')), '?data=static 은 D1 API 호출 0', calls);
  }

  /* ------------------------------- 6) 오래된 스냅숏 — D1 매니페스트·전체 조회로 전환 */
  {
    installCaches();
    /* STATIC_MAX_AGE_HOURS(48시간)보다 오래된 스냅숏이어야 D1 로 넘어간다 */
    const staleIndex = { ...index, generated_at: new Date(Date.now() - 49 * 3600e3).toISOString() };
    const { fetchImpl } = makeFetch(env);
    globalThis.fetch = async (input, init) => {
      const target = new URL(String(input), 'https://dailyfoodfighter.test');
      if (target.pathname === '/air/data/preview/index.json') {
        return new Response(JSON.stringify(staleIndex), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return fetchImpl(input, init);
    };
    installBrowserGlobals(globalThis.fetch, '');
    const Air = await loadApp();

    d1.resetStats();
    const payload = await Air.loadRows({});
    eq(Air.dataSource(), 'd1', '오래된 스냅숏은 D1 우선');
    ok(payload.rows.length > 1000, 'D1 에서 행을 읽는다', payload.rows.length);
  }

  /* Route detail keeps the same rows, while its D1 fallback never loads whole months. */
  {
    async function run(route) {
      installCaches();
      const { fetchImpl, calls } = makeFetch(env);
      installBrowserGlobals(fetchImpl, '?data=d1');
      const Air = await loadApp();
      d1.resetStats();
      const payload = await Air.data(route ? { route } : {});
      const reads = d1.stats.log.filter(entry => entry.mode === 'all' &&
        (/^SELECT \* FROM air_award_dates WHERE month =/i.test(entry.sql) ||
         /^WITH requested\(origin, destination, month\) AS \(VALUES/i.test(entry.sql)))
        .reduce((sum, entry) => sum + entry.scanned, 0);
      return { rows: payload.rows, reads, allReads: d1.stats.rowsScanned, calls };
    }
    const route = { origin: 'ICN', destination: 'ORD' };
    const match = (row, pair) => row.origin === pair.origin && row.destination === pair.destination;
    const baseline = await run();
    const scoped = await run(route);
    const expected = baseline.rows.filter(row => match(row, route));
    ok(expected.length > 0, 'route regression fixture is nonempty');
    const signature = row => [row.date, row.cabinKey, row.status, row.collectedAt].join('|');
    eq(JSON.stringify(scoped.rows.map(signature).sort()), JSON.stringify(expected.map(signature).sort()),
      'route detail preserves date, cabin, availability and collection timestamp');
    const routeCalls = scoped.calls.filter(url => url.startsWith('/api/air/routes?'));
    ok(routeCalls.length > 0 && routeCalls.every(url => {
      const scopes = new URL(url, 'https://dailyfoodfighter.test').searchParams.get('scopes');
      return scopes && scopes.split(',').every(scope => scope.startsWith('ICN-ORD-'));
    }), 'selected route fallback only requests its own scopes', routeCalls);
    ok(scoped.reads > 0 && scoped.reads < baseline.reads / 5, 'selected route reads fewer than 20% of baseline', { baseline: baseline.reads, scoped: scoped.reads });
    const reverse = await window.Air.data({ route: { origin: 'ORD', destination: 'ICN' } });
    ok(reverse.rows.length > 0 && reverse.rows.every(row => row.origin === 'ORD' && row.destination === 'ICN'),
      'route change is isolated from the previous route cache');
    console.log(`[7] D1 route detail: ${baseline.reads} → ${scoped.reads} seat-table reads, ${scoped.rows.length} rows unchanged (all queries ${baseline.allReads} → ${scoped.allReads})`);
  }

  {
    const savedPrepare = d1.prepare.bind(d1);
    const plans = [];
    d1.prepare = sql => {
      const statement = savedPrepare(sql);
      if (!sql.includes('CROSS JOIN air_award_dates')) return statement;
      return { bind(...args) {
        plans.push({ size: args.length, details: d1.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args).map(row => row.detail) });
        return statement.bind(...args);
      } };
    };
    try {
      const keys = d1.db.prepare('SELECT DISTINCT origin, destination, month FROM air_award_dates ORDER BY month, origin, destination LIMIT 50').all()
        .map(row => `${row.origin}-${row.destination}-${row.month}`);
      const ask = async scopes => {
        const query = new URLSearchParams({ scopes: scopes.join(','), fresh: '1' });
        const response = await routesHandler.onRequestGet({
          request: new Request(`https://dailyfoodfighter.test/api/air/routes?${query}`), env
        });
        return response.json();
      };
      const full = await ask(keys);
      ok(full.ok && full.scopes.length === 50 && full.items.length > 0, '50 scopes work within the D1 parameter bound');
      eq(plans.length, 2, '50 scopes split across two SQL statements');
      ok(plans.every(plan => plan.size <= 100 &&
        plan.details.some(detail => /^SEARCH a USING INDEX .*origin=\? AND destination=\? AND month=\?/.test(detail)) &&
        !plan.details.some(detail => /^SCAN a(?: |$)/.test(detail))), 'scope plan uses exact index probes, not an award-table scan', plans);
      const repeated = await ask([...keys.slice(0, 49), keys[0]]);
      const deduped = await ask(keys.slice(0, 49));
      eq(repeated.items.length, deduped.items.length, 'repeated scopes do not duplicate seat rows');
    } finally { d1.prepare = savedPrepare; }
  }

  /* --------------------------------------------------------------- 결과 */
  if (failures.length) {
    console.error(`\n${failures.length}개 실패 / ${passed}개 통과`);
    for (const failure of failures) console.error(' -', failure.message, JSON.stringify(failure.detail || {}).slice(0, 300));
    process.exitCode = 1;
    return;
  }
  console.log(`\n전부 통과: ${passed}개 검사`);
}

await main();
