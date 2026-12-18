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

function monthRouteCalls(calls) {
  return calls.filter(value => {
    if (!value.startsWith('/api/air/routes?')) return false;
    const query = new URL(value, 'https://dailyfoodfighter.test').searchParams;
    return query.has('month') && !query.has('scopes');
  });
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
    if (options.failChanges && target.pathname === '/api/air/changes') {
      return new Response(JSON.stringify({ ok: false, error: 'changes_unavailable' }), {
        status: 503, headers: { 'content-type': 'application/json' }
      });
    }
    if (options.failScopes && target.pathname === '/api/air/routes' && target.searchParams.has('scopes')) {
      return new Response(JSON.stringify({ ok: false, error: 'scopes_unavailable' }), {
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
      const response = await changesHandler.onRequestGet({ request: new Request(target.href), env });
      if (!options.corruptChecked) return response;
      const payload = await response.json();
      for (let i = 0; i < (payload.scopes || []).length; i += 1) {
        if (i % 2) payload.scopes[i].checked_at = 'invalid-stamp';
        else delete payload.scopes[i].checked_at;
      }
      return new Response(JSON.stringify(payload), {
        status: response.status, headers: { 'content-type': 'application/json' }
      });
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
  const todayMonth = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 7);
  const activeMonthCount = new Set(index.files.filter(file => file.month >= todayMonth).map(file => file.month)).size;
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

  /* 오래된 스냅숏의 변경 범위를 확인할 수 없을 때는 정확성을 위해 D1 전체로 전환한다. */
  {
    installCaches();
    const staleIndex = { ...index, generated_at: new Date(Date.now() - 49 * 3600e3).toISOString() };
    const network = makeFetch(env, { failChanges: true });
    const fetchImpl = async (input, init) => {
      const target = new URL(String(input), 'https://dailyfoodfighter.test');
      if (target.pathname === '/air/data/preview/index.json') {
        return new Response(JSON.stringify(staleIndex), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return network.fetchImpl(input, init);
    };
    installBrowserGlobals(fetchImpl, '');
    const Air = await loadApp();
    await Air.loadRows({});
    eq(Air.dataSource(), 'd1', '오래된 스냅숏의 변경 범위를 확인하지 못하면 D1 폴백');
    eq(monthRouteCalls(network.calls).length, activeMonthCount,
      '변경 로그 실패와 단순 노후 경로를 구분한다');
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

  /* 오래된 스냅숏에서 변경 스코프 조회가 실패하면 조용히 낡은 파일을 쓰지 않고 D1 전체로 폴백한다. */
  {
    installCaches();
    const network = makeFetch(env, { failScopes: true });
    const realNow = Date.now;
    Date.now = () => realNow() + 49 * 3600e3;
    try {
      installBrowserGlobals(network.fetchImpl, '');
      const Air = await loadApp();
      await Air.loadRows({});
      eq(Air.dataSource(), 'd1', '오래된 스냅숏의 스코프 조회 실패는 D1 전체 폴백');
      ok(network.calls.some(value => value.startsWith('/api/air/routes?scopes=')),
        '폴백 전에 변경 스코프 조회를 시도한다');
      eq(monthRouteCalls(network.calls).length, activeMonthCount,
        '스코프 조회 실패 뒤 활성 월 전체를 안전하게 읽는다');
    } finally {
      Date.now = realNow;
    }
  }

  /* ------------------------------------- 4) 정적 파일 장애 — D1 전체 경로로 폴백 */
  {
    installCaches();
    const { fetchImpl, calls } = makeFetch(env, { failStatic: true });
    installBrowserGlobals(fetchImpl, '');
    const Air = await loadApp();

    d1.resetStats();
    const payload = await Air.loadRows({});
    ok(payload.rows.length > 1000, '정적 장애 시 D1 에서 읽어 화면을 채운다', payload.rows.length);
    eq(Air.dataSource(), 'd1', '폴백 시 출처 d1');
    eq(monthRouteCalls(calls).length, activeMonthCount, '정적 파일 장애만 월 전체 조회를 일으킨다');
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

  /* -------------------------- 6) 오래된 스냅숏 — 변경 창이 덮으면 정적+오버레이 유지 */
  {
    installCaches();
    /* STATIC_MAX_AGE_HOURS(48시간)보다 오래된 스냅숏이어야 D1 로 넘어간다 */
    const staleIndex = { ...index, generated_at: new Date(Date.now() - 49 * 3600e3).toISOString() };
    const { fetchImpl, calls } = makeFetch(env);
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
    eq(Air.dataSource(), 'static', '오래돼도 변경 로그 범위가 충분하면 정적 스냅숏 유지');
    ok(payload.rows.length > 1000, '정적 스냅숏과 확인된 변경분으로 화면을 채운다', payload.rows.length);
    eq(monthRouteCalls(calls).length, 0, '스냅숏 나이만으로 월 전체 D1 조회를 하지 않는다');
  }

  /* ------------------------- 명시적 D1 선택은 진단 계약대로 월 전체 경로를 유지 */
  {
    installCaches();
    const { fetchImpl, calls } = makeFetch(env);
    installBrowserGlobals(fetchImpl, '?data=d1');
    const Air = await loadApp();
    const payload = await Air.loadRows({});
    eq(Air.dataSource(), 'd1', '?data=d1 은 D1 출처를 명시한다');
    ok(payload.rows.length > 1000, '?data=d1 월 전체 결과 유지');
    eq(monthRouteCalls(calls).length, activeMonthCount, '?data=d1 만 월별 조회를 명시적으로 실행한다');
  }

  /* 확인 시각만 바뀐 스코프는 좌석을 읽지 않고, 실제 변경 201개만 전체 폴백한다. */
  {
    const floodD1 = new MockD1();
    seed(floodD1, repoRoot);
    const floodEnv = { AIR_DB: floodD1, AIR_INGEST_TOKEN: 'test-token-1234567890' };
    const scopes = floodD1.db.prepare(`SELECT DISTINCT origin, destination, month
      FROM air_award_dates WHERE month >= ? ORDER BY month, origin, destination LIMIT 250`).all(todayMonth);
    eq(scopes.length, 250, '확인 시각 폭주 회귀용 250스코프 준비');
    const checkedAt = new Date(Date.parse(index.generated_at) + 4 * 3600e3).toISOString();
    const insertRun = floodD1.db.prepare(`INSERT INTO air_ingest_runs
      (program, origin, destination, month, upserted, pruned, collected_at, received_at, actor)
      VALUES ('KE_SKYPASS', ?, ?, ?, ?, 0, ?, ?, 'full-scope:test')`);
    for (const scope of scopes) insertRun.run(scope.origin, scope.destination, scope.month, 0, checkedAt, checkedAt);

    installCaches();
    let network = makeFetch(floodEnv);
    installBrowserGlobals(network.fetchImpl, '');
    let Air = await loadApp();
    const checkOnly = await Air.loadRows({});
    eq(monthRouteCalls(network.calls).length, 0, '확인 시각만 바뀐 250스코프는 월 전체 폴백하지 않는다');
    ok(!network.calls.some(value => value.startsWith('/api/air/routes?scopes=')),
      '확인 시각만 바뀌면 좌석 스코프도 다시 읽지 않는다');
    const sample = checkOnly.rows.find(row => row.origin === scopes[0].origin &&
      row.destination === scopes[0].destination && row.month === scopes[0].month);
    eq(sample && sample.collectedAt, checkedAt, '좌석 재조회 없이 최신 확인 시각은 화면에 반영한다');

    installCaches();
    const corrupt = makeFetch(floodEnv, { corruptChecked: true });
    installBrowserGlobals(corrupt.fetchImpl, '');
    Air = await loadApp();
    const conservative = await Air.loadRows({});
    const missing = conservative.rows.find(row => row.origin === scopes[0].origin &&
      row.destination === scopes[0].destination && row.month === scopes[0].month);
    const invalid = conservative.rows.find(row => row.origin === scopes[1].origin &&
      row.destination === scopes[1].destination && row.month === scopes[1].month);
    ok(missing && missing.collectedAt !== checkedAt && Date.parse(missing.collectedAt) > 0,
      'checked_at 누락은 정적 행을 1970이나 최신으로 덮지 않는다', missing && missing.collectedAt);
    ok(invalid && invalid.collectedAt !== checkedAt && Date.parse(invalid.collectedAt) > 0,
      '잘못된 checked_at도 정적 행 시각을 보수적으로 유지한다', invalid && invalid.collectedAt);

    const changedAt = new Date(Date.parse(checkedAt) + 60_000).toISOString();
    for (const scope of scopes.slice(0, 201)) {
      insertRun.run(scope.origin, scope.destination, scope.month, 1, changedAt, changedAt);
    }
    installCaches();
    network = makeFetch(floodEnv);
    installBrowserGlobals(network.fetchImpl, '');
    Air = await loadApp();
    await Air.loadRows({});
    eq(Air.dataSource(), 'd1', '실제 콘텐츠 변경 201스코프는 정확성을 위해 D1 폴백');
    eq(monthRouteCalls(network.calls).length, activeMonthCount,
      'OVERLAY_TOO_MANY 경로만 월 전체 조회를 실행한다');
  }


  /* 부분 변경은 해당 행만 갱신하고, cached overlay에는 새 complete-check 시각만 재적용한다. */
  {
    installCaches();
    const target = { origin: 'ICN', destination: 'FRA', month: '2027-12' };
    const targetRows = d1.db.prepare(`SELECT departure_date, cabin, collected_at FROM air_award_dates
      WHERE origin = ? AND destination = ? AND month = ? ORDER BY departure_date, cabin LIMIT 2`)
      .all(target.origin, target.destination, target.month);
    ok(targetRows.length === 2, 'cached overlay 회귀용 대상 행 준비', targetRows.length);
    const fileAt = Math.max(...targetRows.map(row => Date.parse(row.collected_at)));
    const partialAt = new Date(fileAt + 3600e3).toISOString();
    const completeAt = new Date(fileAt + 2 * 3600e3).toISOString();
    const partialNoChangeAt = new Date(fileAt + 3 * 3600e3).toISOString();
    const otherProgramAt = new Date(fileAt + 4 * 3600e3).toISOString();
    const changedRow = targetRows[0];
    d1.db.prepare(`UPDATE air_award_dates SET
      status = CASE status WHEN 'available' THEN 'unavailable' ELSE 'available' END,
      collected_at = ?, updated_at = ?
      WHERE origin = ? AND destination = ? AND month = ? AND departure_date = ? AND cabin = ?`)
      .run(partialAt, partialAt, target.origin, target.destination, target.month,
        changedRow.departure_date, changedRow.cabin);
    const insertRun = d1.db.prepare(`INSERT INTO air_ingest_runs
      (program, origin, destination, month, upserted, pruned, collected_at, received_at, actor)
      VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`);
    insertRun.run('KE_SKYPASS', target.origin, target.destination, target.month, 1, partialAt, partialAt, 'partial:test');

    const network = makeFetch(env);
    const realNow = Date.now;
    const firstNow = Date.parse(completeAt) + 11 * 3600e3 + 40 * 60e3;
    Date.now = () => firstNow;
    try {
      installBrowserGlobals(network.fetchImpl, '');
      const Air = await loadApp();
      const first = await Air.loadRows({ month: target.month });
      const firstChanged = first.rows.find(row => row.origin === target.origin && row.destination === target.destination &&
        row.date === changedRow.departure_date && row.cabinKey === changedRow.cabin);
      const firstUntouched = first.rows.find(row => row.origin === target.origin && row.destination === target.destination &&
        row.date !== changedRow.departure_date);
      eq(firstChanged && firstChanged.collectedAt, partialAt, '부분 변경 행만 새 콘텐츠 시각을 갖는다');
      ok(firstUntouched && firstUntouched.collectedAt !== partialAt,
        '부분 변경의 untouched 행은 기존 시각을 유지한다', firstUntouched && firstUntouched.collectedAt);
      const scopeCallsBefore = network.calls.filter(value => value.startsWith('/api/air/routes?scopes=')).length;

      insertRun.run('KE_SKYPASS', target.origin, target.destination, target.month, 0,
        partialNoChangeAt, partialNoChangeAt, 'partial:test');
      insertRun.run('OTHER_PROGRAM', target.origin, target.destination, target.month, 1,
        otherProgramAt, otherProgramAt, 'full-scope:test');
      insertRun.run('KE_SKYPASS', target.origin, target.destination, target.month, 0,
        completeAt, completeAt, 'full-scope:test');

      const secondNow = Date.parse(completeAt) + 12 * 3600e3 - 60_000;
      Date.now = () => secondNow;
      const second = await Air.loadRows({ month: target.month });
      const secondScoped = second.rows.filter(row => row.origin === target.origin &&
        row.destination === target.destination && row.month === target.month);
      ok(secondScoped.length > 0 && secondScoped.every(row => row.collectedAt === completeAt),
        'static·cached D1 overlay 모두 최신 완전 확인 시각을 적용한다');
      eq(network.calls.filter(value => value.startsWith('/api/air/routes?scopes=')).length, scopeCallsBefore,
        'complete check-only는 cached 좌석을 재사용해 스코프 좌석 읽기 0회');
      eq(Air.refreshFreshness(second.rows, target.origin, target.destination, target.month).fresh, true,
        '완전 확인 후 12시간 경계 직전은 fresh');
      Date.now = () => Date.parse(completeAt) + 12 * 3600e3 + 1;
      eq(Air.refreshFreshness(second.rows, target.origin, target.destination, target.month).fresh, false,
        '완전 확인 12시간 경계를 넘으면 stale');
    } finally {
      Date.now = realNow;
    }
  }

  /* 25스코프: 실제 행 탐색 비용과 확인 시각만 갱신된 뒤의 캐시 비용을 분리한다. */
  {
    installCaches();
    const scopes = d1.db.prepare(`SELECT DISTINCT origin, destination, month
      FROM air_award_dates ORDER BY month, origin, destination LIMIT 25`).all();
    const scopeParam = scopes.map(scope => `${scope.origin}-${scope.destination}-${scope.month}`).join(',');
    const request = () => routesHandler.onRequestGet({
      request: new Request(`https://dailyfoodfighter.test/api/air/routes?scopes=${scopeParam}`), env
    });
    const probeReads = () => d1.stats.log.filter(entry => entry.mode === 'all' &&
      /^WITH requested\(origin, destination, month\) AS \(VALUES/i.test(entry.sql))
      .reduce((sum, entry) => sum + entry.scanned, 0);

    d1.resetStats();
    await request();
    const cold = probeReads();
    d1.resetStats();
    await request();
    const warm = probeReads();
    const addChecks = stamp => {
      const statement = d1.db.prepare(`INSERT INTO air_ingest_runs
        (program, origin, destination, month, upserted, pruned, collected_at, received_at, actor)
        VALUES ('KE_SKYPASS', ?, ?, ?, 0, 0, ?, ?, 'full-scope:test')`);
      for (const scope of scopes) statement.run(scope.origin, scope.destination, scope.month, stamp, stamp);
    };
    addChecks(new Date(Date.now() + 60_000).toISOString());
    d1.resetStats();
    await request();
    const firstCheckRefresh = probeReads();
    addChecks(new Date(Date.now() + 120_000).toISOString());
    d1.resetStats();
    await request();
    const settledCheckRefresh = probeReads();

    const otherAt = new Date(Date.now() + 150_000).toISOString();
    d1.db.prepare(`INSERT INTO air_ingest_runs
      (program, origin, destination, month, upserted, pruned, collected_at, received_at, actor)
      VALUES ('OTHER_PROGRAM', ?, ?, ?, 1, 0, ?, ?, 'full-scope:test')`)
      .run(scopes[0].origin, scopes[0].destination, scopes[0].month, otherAt, otherAt);
    d1.resetStats();
    await request();
    const otherProgramRefresh = probeReads();

    const changedScope = scopes[0];
    const contentAt = new Date(Date.now() + 180_000).toISOString();
    d1.db.prepare(`UPDATE air_award_dates
      SET status = CASE status WHEN 'available' THEN 'unavailable' ELSE 'available' END,
          collected_at = ?, updated_at = ?
      WHERE origin = ? AND destination = ? AND month = ? AND rowid = (
        SELECT rowid FROM air_award_dates WHERE origin = ? AND destination = ? AND month = ? LIMIT 1
      )`).run(contentAt, contentAt, changedScope.origin, changedScope.destination, changedScope.month,
        changedScope.origin, changedScope.destination, changedScope.month);
    d1.db.prepare(`INSERT INTO air_ingest_runs
      (program, origin, destination, month, upserted, pruned, collected_at, received_at, actor)
      VALUES ('KE_SKYPASS', ?, ?, ?, 1, 0, ?, ?, 'full-scope:test')`)
      .run(changedScope.origin, changedScope.destination, changedScope.month, contentAt, contentAt);
    d1.resetStats();
    await request();
    const contentRefresh = probeReads();

    ok(cold > 0, '25스코프 콜드 조회는 요청한 좌석 행을 인덱스로 읽는다', cold);
    eq(warm, 0, '25스코프 웜 조회는 좌석 표를 다시 읽지 않는다');
    ok(firstCheckRefresh < cold, '첫 확인 시각 갱신은 미저장 5스코프만 보강한다', { cold, firstCheckRefresh });
    eq(settledCheckRefresh, 0, '확인 시각만 다시 갱신해도 좌석 캐시를 무효화하지 않는다');
    eq(otherProgramRefresh, 0, '다른 프로그램의 변경도 SKYPASS 좌석 캐시를 무효화하지 않는다');
    ok(contentRefresh > 0 && contentRefresh < cold,
      '실제 신규 적재 뒤에는 바뀐 한 스코프만 다시 읽는다', { cold, contentRefresh });
    console.log(`[8] 25스코프 좌석 읽기: cold ${cold} → warm ${warm} → check ${firstCheckRefresh} → settled ${settledCheckRefresh} → other ${otherProgramRefresh} → one-change ${contentRefresh}`);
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
