/**
 * 노선-월 카드 — 원본 표로 답한 응답과 카드로 답한 응답이 같은지 실제 스냅숏으로 비교한다.
 *   node tests/air-d1/test-scope-cards.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MockD1 } from './fake-d1.mjs';
import { seed } from './seed.mjs';
import * as routes from '../../functions/api/air/routes.js';
import * as changes from '../../functions/api/air/changes.js';
import * as today from '../../functions/api/air/today.js';
import * as queue from '../../functions/api/air/refresh-queue.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cardSql = fs.readFileSync(path.join(root, 'functions/api/air/scope-cards.sql'), 'utf8');
const [createSql, fillSql] = [cardSql.slice(0, cardSql.indexOf('-- ③')), cardSql.slice(cardSql.indexOf('-- ③'))];
const TOKEN = 'test-token';

const plain = new MockD1();
const carded = new MockD1();
const { index } = seed(plain, root);
seed(carded, root);
for (const db of [plain, carded]) {
  db.exec(`DELETE FROM air_month_summary; INSERT INTO air_month_summary (month, total, collected_max, updated_max, source_min)
    SELECT month, COUNT(*), MAX(collected_at), MAX(updated_at), MIN(source_updated_at) FROM air_award_dates GROUP BY month`);
}
const env = db => ({ AIR_DB: db, AIR_INGEST_TOKEN: TOKEN });
const get = async (db, mod, url) => {
  db.resetStats();
  const res = await (mod.onRequest)({ request: new Request(`https://air.test${url}`, { headers: { Authorization: `Bearer ${TOKEN}` } }), env: env(db) });
  return { status: res.status, body: await res.json(), read: db.stats.rowsScanned, log: db.stats.log };
};
const post = async (db, mod, url, body) => {
  const res = await mod.onRequest({ request: new Request(`https://air.test${url}`, {
    method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(body) }), env: env(db) });
  return { status: res.status, body: await res.json() };
};
/* 두 DB 에 따로 쓰므로 서버가 찍는 시각만 몇 ms 다르다. */
const noStamp = value => JSON.parse(JSON.stringify(value, (k, v) => (k === 'updated_at' || k === 'received_at' ? undefined : v)));
const readsSeats = r => r.log.some(q => /FROM (requested AS r CROSS JOIN )?air_award_dates/.test(q.sql));

/* 0. 카드 표가 없어도 업로드·조회가 예전처럼 동작한다. */
const months = carded.db.prepare('SELECT DISTINCT month FROM air_award_dates ORDER BY month').all().map(r => r.month);
const kstToday = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const future = months.filter(m => m > kstToday.slice(0, 7));
const scopeList = carded.db.prepare('SELECT DISTINCT origin, destination, month FROM air_award_dates WHERE month > ? ORDER BY month, origin, destination').all(kstToday.slice(0, 7));
const upload = (scope, over = {}) => {
  const days = new Date(Date.UTC(...scope.month.split('-').map(Number), 0)).getUTCDate();
  const items = [];
  for (let d = 1; d <= days; d += 1) for (const cabin of ['business', 'first']) {
    items.push({ departure_date: `${scope.month}-${String(d).padStart(2, '0')}`, cabin,
      status: (d + (over.shift || 0)) % 3 ? 'unavailable' : 'available', first_combined: d % 2 });
  }
  return { ...scope, coverage: 'full_month', actor: over.actor || 'near-term-first', collected_at: over.at || new Date().toISOString(), items: over.items || items };
};
const both = async body => {
  const [a, b] = [await post(plain, routes, '/api/air/routes', body), await post(carded, routes, '/api/air/routes', body)];
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.deepEqual(noStamp(b), noStamp(a));
  return b.body;
};
await both(upload(scopeList[0]));

/* 1. 표만 만든 상태(배포 직후): 덜 채워진 카드로 답하지 않는다. */
carded.exec(createSql);
await both(upload(scopeList[1]));
assert.equal(carded.db.prepare('SELECT COUNT(*) AS n FROM air_scope_cards').get().n, 1);
const half = await get(carded, routes, `/api/air/routes?month=${scopeList[1].month}&limit=20000`);
assert.deepEqual(noStamp(half.body), noStamp((await get(plain, routes, `/api/air/routes?month=${scopeList[1].month}&limit=20000`)).body));
assert.ok(readsSeats(half), 'half-filled month must use the seat table');
assert.ok((await get(carded, changes, `/api/air/changes?since=${encodeURIComponent(index.generated_at)}&all=1&limit=1500`)).body.scopes[0].runs !== undefined);

/* 2. 채우기 — 두 번 실행해도 같고, 모든 카드가 원본과 같다. */
const checkCards = () => {
  const bad = carded.db.prepare(`
    SELECT COUNT(*) AS n FROM (SELECT month, origin, destination, COUNT(*) AS n FROM air_award_dates GROUP BY 1, 2, 3) s
    LEFT JOIN air_scope_cards c USING (month, origin, destination) WHERE c.n IS NOT s.n`).get().n;
  assert.equal(bad, 0);
};
carded.exec(fillSql); checkCards();
const snapshot = carded.db.prepare('SELECT * FROM air_scope_cards ORDER BY month, origin, destination').all();
carded.exec(fillSql);
assert.deepEqual(carded.db.prepare('SELECT * FROM air_scope_cards ORDER BY month, origin, destination').all(), snapshot);

/* 월별 집계가 몇 행 어긋나 있어도 카드로 답한다(운영 DB 에 실제로 있던 상태). */
carded.exec('UPDATE air_month_summary SET total = total + 2');

const report = {};
const note = (name, a, b) => { const r = report[name] ||= [0, 0]; r[0] += a.read; r[1] += b.read; };
const same = async (name, mod, url, { seats = false } = {}) => {
  const [a, b] = [await get(plain, mod, url), await get(carded, mod, url)];
  assert.equal(b.status, a.status, url);
  assert.deepEqual(noStamp(b.body), noStamp(a.body), url);
  if (!seats) assert.ok(!readsSeats(b), `${url} must not read the seat table`);
  note(name, a, b);
  return b.body;
};
const changesSame = async (since, limit = 1500) => {
  const url = `/api/air/changes?since=${encodeURIComponent(since)}&all=1&limit=${limit}`;
  const [a, b] = [await get(plain, changes, url), await get(carded, changes, url)];
  const pick = list => Object.fromEntries(list.map(s => [`${s.origin}-${s.destination}-${s.month}`, [s.collected_at, s.checked_at, s.content_at]]));
  assert.deepEqual(pick(b.body.scopes), pick(a.body.scopes));
  for (const key of ['ok', 'source', 'since', 'mode', 'count', 'truncated', 'scanned']) assert.deepEqual(b.body[key], a.body[key], key);
  note('바뀐 노선 목록', a, b);
  const again = await get(carded, changes, url);
  assert.deepEqual(again.body, b.body);
  assert.ok(again.read <= 4, `shared result should be a few rows, read ${again.read}`);
};

const compareAll = async () => {
  for (const m of months) await same('한 달 달력', routes, `/api/air/routes?month=${m}&limit=20000`);
  for (const q of ['cabin=first', 'status=available', 'cabin=business&status=unavailable', 'program=KE_SKYPASS', 'program=XX',
    `from=${future[0]}-10&to=${future[0]}-12`, 'limit=100&offset=250', 'limit=7', 'limit=100&offset=999999', '']) {
    await same('한 달 달력(조건)', routes, `/api/air/routes?month=${future[0]}&${q}`);
  }
  /* 노선을 한쪽만 정한 달 조회도 카드로 답한다. */
  for (const q of [`origin=${scopeList[0].origin}`, `destination=${scopeList[0].destination}&cabin=first`, 'origin=ZZZ']) {
    await same('한 달 달력(한쪽 공항)', routes, `/api/air/routes?month=${future[0]}&${q}`);
  }
  /* 달도 노선도 없는 조회는 표를 읽지 않고 거절한다. */
  for (const q of ['', '?limit=1', '?origin=ICN', '?destination=LAX', '?cabin=first', '?status=available', '?cabin=business&status=available',
    '?program=KE_SKYPASS', '?from=2026-01-01&to=2030-01-01', '?offset=20000&limit=20000', '?month=', '?scopes=']) {
    for (const db of [plain, carded]) {
      const r = await get(db, routes, `/api/air/routes${q}`);
      assert.equal(r.status, 400, q); assert.equal(r.body.error, 'filter_required', q); assert.equal(r.read, 0, q);
    }
  }
  /* 달 없이도 받는 두 가지 */
  assert.equal((await get(carded, routes, '/api/air/routes?cabin=first&status=available')).status, 200);
  assert.equal((await get(carded, routes, `/api/air/routes?origin=${scopeList[0].origin}&destination=${scopeList[0].destination}`)).status, 200);
  for (let i = 0; i + 25 <= scopeList.length && i < 500; i += 100) {
    const text = list => list.map(s => `${s.origin}-${s.destination}-${s.month}`).join(',');
    await same('노선 묶음', routes, `/api/air/routes?scopes=${text(scopeList.slice(i, i + 25))}`);
    await same('노선 하나', routes, `/api/air/routes?scopes=${text(scopeList.slice(i, i + 1))}`);
  }
  await same('노선 묶음', routes, `/api/air/routes?scopes=${scopeList[3].origin}-${scopeList[3].destination}-${scopeList[3].month},ICN-ZZZ-${future[0]}`, { seats: true });
  const s = scopeList[5];
  await same('올린 뒤 확인', routes, `/api/air/routes?origin=${s.origin}&destination=${s.destination}&month=${s.month}&limit=1000&_=1`, { seats: true });
  await same('올린 뒤 확인', routes, `/api/air/routes?origin=${s.origin}&destination=${s.destination}&month=${s.month}&limit=10`, { seats: true });
  await same('올린 뒤 확인', routes, `/api/air/routes?origin=${s.origin}&destination=${s.destination}&month=${s.month}&limit=10&offset=500`, { seats: true });
  await same('오늘 확인한 노선', today, '/api/air/today');
  await changesSame(index.generated_at);
  await changesSame(new Date().toISOString());
  await changesSame('2020-01-01T00:00:00Z', 10);
};
await compareAll();

/* 3. 업로드가 이어져도 카드가 원본을 그대로 따라간다. */
for (let i = 0; i < 40; i += 1) {
  const scope = scopeList[(i * 37) % scopeList.length];
  const started = new Date(Date.now() - 1000).toISOString();
  await both(upload(scope, { shift: i % 4, actor: i % 5 ? 'near-term-first' : 'daily' }));
  if (i % 3 === 0) for (const db of [plain, carded]) db.db.prepare(`INSERT INTO air_refresh_queue
    (origin, destination, month, status, requested_at, started_at, finished_at) VALUES (?, ?, ?, 'done', ?, ?, ?)`)
    .run(scope.origin, scope.destination, scope.month, started, started, new Date(Date.now() + 1000).toISOString());
}
const again = upload(scopeList[0], { shift: 1 });
await both(again);
assert.equal((await both({ ...again, collected_at: new Date().toISOString() })).upserted, 0, 'no-op upload');
await both(upload(scopeList[2], { at: '2026-01-01T00:00:00Z' })); // 뒤늦게 도착한 오래된 수집
const partial = upload(scopeList[4]); delete partial.coverage; partial.items = partial.items.slice(0, 3);
await both(partial);
checkCards();
await compareAll();
assert.ok((await get(carded, today, '/api/air/today')).log.every(q => !/WITH recent/.test(q.sql)), 'today answers from cards');
const list = await same('오늘 확인한 노선', today, '/api/air/today');
assert.ok(list.items.length > 20 && list.items.some(i => i.source === 'queue') && list.items.some(i => i.business_date));

/* 4. 카드 쓰기가 실패해도 업로드는 원본에 남는다. */
carded.exec('DROP TABLE air_scope_cards');
assert.equal((await post(carded, routes, '/api/air/routes', upload(scopeList[6], { shift: 2 }))).status, 200);
assert.equal((await get(carded, today, '/api/air/today')).status, 200);

/* 5. 대기열 — 지난 달 요청은 맨 앞에 왔을 때 한꺼번에 정리하고, 대기 수는 그대로 맞다. */
const q = carded.db.prepare(`INSERT INTO air_refresh_queue (origin, destination, month, status, requested_at) VALUES (?, ?, ?, 'pending', ?)`);
q.run('ICN', 'NRT', '2020-01', '2026-12-01T00:00:00.000Z');
q.run('ICN', 'CNX', future[0], '2026-12-01T00:00:01.000Z');
const unseen = scopeList.slice(-3);
carded.exec("UPDATE air_ingest_runs SET collected_at = '2026-12-01T00:00:00Z'; UPDATE air_award_dates SET collected_at = '2026-12-01T00:00:00Z'");
unseen.forEach((s, i) => q.run(s.origin, s.destination, s.month, `2026-12-02T00:00:0${i}.000Z`));
const claim = await get(carded, queue, '/api/air/refresh-queue');
assert.equal(claim.body.item.month, unseen[0].month);
assert.deepEqual(claim.body.counts, { pending: 2, processing: 1 });
assert.equal(carded.db.prepare("SELECT COUNT(*) AS n FROM air_refresh_queue WHERE note = 'pruned_invalid_scope'").get().n, 2);

carded.exec("DELETE FROM air_refresh_queue");
for (let i = 0; i < 40; i += 1) {
  const s = scopeList[(i * 61) % scopeList.length];
  const at = m => new Date(Date.now() - m * 60000).toISOString();
  carded.db.prepare(`INSERT OR IGNORE INTO air_refresh_queue (origin, destination, month, status, requested_at, started_at)
    VALUES (?, ?, ?, 'pending', ?, ?)`).run(s.origin, s.destination, s.month, at((i * 7) % 60), i % 4 ? null : at((i * 3) % 50));
}
for (let i = 0; i < 25; i += 1) {
  const next = (await get(carded, queue, '/api/air/refresh-queue?peek=1&limit=1')).body.pending[0];
  const got = (await get(carded, queue, '/api/air/refresh-queue')).body;
  assert.equal(got.item.id, next.id, 'claim order equals peek order');
  assert.equal(got.counts.pending, carded.db.prepare("SELECT COUNT(*) AS n FROM air_refresh_queue WHERE status = 'pending'").get().n);
}

console.log('읽은 줄 (이전 → 카드)');
for (const [name, [a, b]] of Object.entries(report)) console.log(`  ${name}: ${a} → ${b}`);
console.log('PASS: 카드 응답이 원본 표 응답과 같다');
