/** 항공 D1 쓰기 최소화·완전 조회 보호 검증. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MockD1 } from './fake-d1.mjs';
import { routeMonthFreshness } from '../../functions/_lib/air-refresh-freshness.js';
import * as routes from '../../functions/api/air/routes.js';
import * as changes from '../../functions/api/air/changes.js';

const db = new MockD1();
db.exec(fs.readFileSync(new URL('../../functions/api/air/schema.sql', import.meta.url), 'utf8'));
const env = { AIR_DB: db, AIR_INGEST_TOKEN: 'test-token-1234567890' };
globalThis.caches = { default: { match: async () => undefined, put: async () => {}, delete: async () => true } };

const now = new Date(Date.now() + 9 * 3600 * 1000);
const future = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
const month = future.toISOString().slice(0, 7);
const [year, monthNumber] = month.split('-').map(Number);
const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
const firstCollected = new Date(Date.now() - 60_000).toISOString();
const secondCollected = new Date(Date.now()).toISOString();

function items(collectedAt, changed = false) {
  const out = [];
  for (let day = 1; day <= days; day += 1) {
    const date = `${month}-${String(day).padStart(2, '0')}`;
    out.push({
      departure_date: date,
      cabin: 'business',
      status: changed && day === 1 ? 'available' : 'unavailable',
      seat_count: null,
      points: null,
      first_combined: false,
      operating_status: 'OPERATED',
      availability_type: 'PUBLIC_INDICATOR',
      collected_at: collectedAt
    });
    out.push({
      departure_date: date,
      cabin: 'first',
      status: 'unknown',
      seat_count: null,
      points: null,
      first_combined: false,
      operating_status: 'OPERATED',
      availability_type: 'PUBLIC_INDICATOR',
      collected_at: collectedAt
    });
  }
  return out;
}

async function upload(body) {
  const response = await routes.onRequestPost({
    request: new Request('https://dailyfoodfighter.com/api/air/routes', {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token-1234567890', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origin: 'ICN', destination: 'TEST'.slice(0, 3), month, program: 'KE_SKYPASS',
        source: 'KOREAN_AIR_PUBLIC_AWARD_CALENDAR', ...body
      })
    }),
    env
  });
  return { response, payload: await response.json() };
}

const first = await upload({ coverage: 'full_month', collected_at: firstCollected, items: items(firstCollected) });
assert.equal(first.response.status, 200);
assert.equal(first.payload.upserted, days * 2);
assert.equal(first.payload.coverage_complete, true);

const storedBefore = db.db.prepare(`SELECT collected_at, updated_at FROM air_award_dates
  WHERE origin='ICN' AND destination='TES' AND departure_date=? AND cabin='business'`)
  .get(`${month}-01`);
const writesBefore = db.db.prepare('SELECT COUNT(*) AS n FROM air_ingest_runs').get().n;

const same = await upload({ coverage: 'full_month', collected_at: secondCollected, items: items(secondCollected) });
assert.equal(same.response.status, 200);
assert.equal(same.payload.upserted, 0, '조회 시각만 바뀌면 좌석 행은 0행 쓴다');
assert.equal(same.payload.unchanged, days * 2);
const storedAfter = db.db.prepare(`SELECT collected_at, updated_at FROM air_award_dates
  WHERE origin='ICN' AND destination='TES' AND departure_date=? AND cabin='business'`)
  .get(`${month}-01`);
assert.deepEqual(storedAfter, storedBefore, '좌석 행의 시각도 다시 쓰지 않는다');
assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM air_ingest_runs').get().n, writesBefore + 1,
  '완전 조회 메타데이터만 1행 추가한다');
const afterCheck = await changes.onRequestGet({
  request: new Request(`https://dailyfoodfighter.com/api/air/changes?since=${encodeURIComponent(firstCollected)}&all=1`),
  env
});
const afterCheckPayload = await afterCheck.json();
const afterCheckScope = afterCheckPayload.scopes.find(scope => scope.origin === 'ICN' && scope.destination === 'TES');
assert.equal(afterCheckScope.collected_at, secondCollected, 'changes는 최신 확인 시각을 제공한다');
assert.equal(afterCheckScope.checked_at, secondCollected, '완전 조회 시각은 별도 필드로 제공한다');
assert.equal(afterCheckScope.content_at, firstCollected, '내용이 같으면 콘텐츠 버전은 바뀌지 않는다');

const fresh = await routeMonthFreshness(db, 'KE_SKYPASS', 'ICN', 'TES', month);
assert.equal(fresh.fresh, true);
assert.equal(fresh.collected_at, secondCollected, '메타데이터 시각이 12시간 신선도에 사용된다');
const read = await routes.onRequestGet({
  request: new Request(`https://dailyfoodfighter.com/api/air/routes?origin=ICN&destination=TES&month=${month}&fresh=1`),
  env
});
const readPayload = await read.json();
assert.ok(readPayload.items.every(row => row.collected_at === secondCollected),
  '조회 응답은 좌석 행을 다시 쓰지 않고 노선·월 확인 시각을 표시한다');

const partialCollected = new Date(Date.parse(secondCollected) + 60_000).toISOString();
const changed = await upload({ collected_at: partialCollected, items: [items(partialCollected, true)[0]] });
assert.equal(changed.payload.upserted, 1, '부분 조회도 실제 좌석 변경 행만 쓴다');
assert.equal(changed.payload.coverage_complete, false, '부분 조회는 완전 확인 시각을 만들지 않는다');

const partialUnchangedAt = new Date(Date.parse(secondCollected) + 120_000).toISOString();
const partialUnchanged = await upload({ collected_at: partialUnchangedAt, items: [items(partialUnchangedAt, true)[0]] });
assert.equal(partialUnchanged.payload.upserted, 0, '부분 조회의 동일 내용은 좌석 행을 다시 쓰지 않는다');

const otherProgramAt = new Date(Date.parse(secondCollected) + 180_000).toISOString();
db.db.prepare(`INSERT INTO air_ingest_runs
  (program, origin, destination, month, upserted, pruned, collected_at, received_at, actor)
  VALUES ('OTHER_PROGRAM', 'ICN', 'TES', ?, 1, 0, ?, ?, 'full-scope:test')`)
  .run(month, otherProgramAt, otherProgramAt);

const mixedChanges = await changes.onRequestGet({
  request: new Request(`https://dailyfoodfighter.com/api/air/changes?since=${encodeURIComponent(firstCollected)}&all=1&fresh=1`),
  env
});
const mixedScope = (await mixedChanges.json()).scopes.find(scope => scope.origin === 'ICN' && scope.destination === 'TES');
assert.equal(mixedScope.collected_at, otherProgramAt, '호환 필드는 모든 최신 실행을 유지한다');
assert.equal(mixedScope.checked_at, secondCollected, '부분 조회·다른 프로그램은 완전 SKYPASS 시각을 갱신하지 않는다');
assert.equal(mixedScope.content_at, partialCollected, '부분 조회의 실제 SKYPASS 변경은 콘텐츠 버전에 반영한다');

const mixedRead = await routes.onRequestGet({
  request: new Request(`https://dailyfoodfighter.com/api/air/routes?origin=ICN&destination=TES&month=${month}&fresh=1`),
  env
});
const mixedItems = (await mixedRead.json()).items;
const changedItem = mixedItems.find(row => row.departure_date === `${month}-01` && row.cabin === 'business');
const untouchedItem = mixedItems.find(row => row.departure_date === `${month}-02` && row.cabin === 'business');
assert.equal(changedItem.collected_at, partialCollected, '부분 변경 행은 자신의 더 최신 시각을 유지한다');
assert.equal(untouchedItem.collected_at, secondCollected, '부분 조회의 untouched 행은 마지막 완전 확인 시각만 사용한다');

db.db.prepare(`INSERT INTO air_award_dates
  (program, origin, destination, departure_date, month, cabin, status, seat_count, points,
   first_combined, operating_status, availability_type, source, source_updated_at, collected_at, updated_at)
  SELECT program, origin, destination, '1999-01-01', month, cabin, status, seat_count, points,
         first_combined, operating_status, availability_type, source, source_updated_at, collected_at, updated_at
    FROM air_award_dates
   WHERE origin='ICN' AND destination='TES' AND month=? LIMIT 1`).run(month);
const pruneCollected = new Date(Date.parse(secondCollected) + 240_000).toISOString();
const pruned = await upload({ coverage: 'full_month', collected_at: pruneCollected, items: items(pruneCollected, true) });
assert.equal(pruned.payload.upserted, 0, '삭제만 있는 완전 조회는 좌석 UPSERT 0행');
assert.equal(pruned.payload.pruned, 1, '완전 조회 범위 밖의 오래된 행 1개를 정리한다');
const pruneLog = db.db.prepare(`SELECT upserted, pruned, collected_at FROM air_ingest_runs
  WHERE origin='ICN' AND destination='TES' ORDER BY id DESC LIMIT 1`).get();
assert.equal(pruneLog.upserted, 0, '삭제 로그의 UPSERT 수는 0이다');
assert.equal(pruneLog.pruned, 1, '삭제 수를 같은 ingest 로그에 기록한다');
assert.equal(pruneLog.collected_at, pruneCollected, '삭제 로그가 해당 조회 시각을 유지한다');

const rowCount = db.db.prepare(`SELECT COUNT(*) AS n FROM air_award_dates
  WHERE origin='ICN' AND destination='TES' AND month=?`).get(month).n;
const partialItems = items(new Date().toISOString(), true).slice(0, -2);
const rejected = await upload({ coverage: 'full_month', collected_at: new Date().toISOString(), items: partialItems });
assert.equal(rejected.response.status, 400);
assert.equal(rejected.payload.error, 'incomplete_scope');
assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM air_award_dates
  WHERE origin='ICN' AND destination='TES' AND month=?`).get(month).n, rowCount,
  '부분 조회 실패가 기존 날짜를 삭제하지 않는다');

const legacyPartial = await upload({ collected_at: new Date().toISOString(), items: [items(new Date().toISOString(), true)[0]] });
assert.equal(legacyPartial.response.status, 200);
assert.equal(legacyPartial.payload.coverage_complete, false);
assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM air_award_dates
  WHERE origin='ICN' AND destination='TES' AND month=?`).get(month).n, rowCount,
  '완전 조회 표식 없는 요청도 누락 날짜를 보존한다');

console.log(`PASS: same input ${days * 2}→0 seat writes + 1 metadata row; actual change 1 row; partial scope protected`);
