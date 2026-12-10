/**
 * D1 읽기 계획 점검 — 실제 스키마(air/schema.sql)로 만든 로컬 SQLite 에
 * 실서비스와 같은 규모의 행을 넣고, 핵심 조회의 EXPLAIN QUERY PLAN 과
 * '정렬용 임시 B-TREE 사용 여부'를 비교한다.
 *
 *   node tools/d1-plan-check.mjs
 *
 * D1(rows_read)은 스캔한 행을 센다. ORDER BY 를 인덱스로 만족하지 못하면
 * LIMIT 보다 많은 행을 전부 읽고 정렬하므로, 인덱스 추가 전/후가 여기서 갈린다.
 */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');

const MONTHS = [];
for (let m = 0; m < 14; m += 1) {
  const total = 2026 * 12 + 10 + m;
  MONTHS.push(`${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`);
}
const ROUTES = [];
for (let i = 0; i < 54; i += 1) {
  const dest = ['NRT', 'KIX', 'LAX', 'ORD', 'LHR', 'CDG', 'BOS', 'SIN', 'BKK', 'HKG'][i % 10] + String(i % 9);
  ROUTES.push(['ICN', dest.slice(0, 3) + String.fromCharCode(65 + Math.floor(i / 9))]);
}

function seed(db, withNewIndexes) {
  const schema = readFileSync(path.join(repoRoot, 'functions/api/air/schema.sql'), 'utf8');
  db.exec(schema);
  if (withNewIndexes) db.exec(readFileSync(path.join(repoRoot, 'tools/d1-indexes.sql'), 'utf8'));

  const insert = db.prepare(`INSERT INTO air_award_dates
    (program, origin, destination, departure_date, month, cabin, status, seat_count, points,
     first_combined, operating_status, availability_type, source, source_updated_at, collected_at, updated_at)
    VALUES ('KE_SKYPASS',?,?,?,?,?,?,NULL,NULL,0,'OPERATED','PUBLIC_INDICATOR','X','2026-12-09T09:00:00+09:00','2026-12-09T09:00:00+09:00','2026-12-09T09:00:00+09:00')`);
  db.exec('BEGIN');
  for (const month of MONTHS) {
    const days = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
    for (const [o, d] of ROUTES) {
      for (let day = 1; day <= days; day += 1) {
        const date = `${month}-${String(day).padStart(2, '0')}`;
        for (const cabin of ['business', 'first']) {
          insert.run(o, d, date, month, cabin, day % 3 ? 'unavailable' : 'available');
        }
      }
    }
  }
  db.exec('COMMIT');
  // 갱신 이력·큐도 실서비스 규모로
  const run = db.prepare(`INSERT INTO air_ingest_runs
    (program, origin, destination, month, upserted, pruned, collected_at, received_at, actor)
    VALUES ('KE_SKYPASS',?,?,?,60,0,?,?, 'test')`);
  db.exec('BEGIN');
  for (let i = 0; i < 4000; i += 1) {
    const [o, d] = ROUTES[i % ROUTES.length];
    const stamp = new Date(Date.now() - (4000 - i) * 6 * 60 * 1000).toISOString();
    run.run(o, d, MONTHS[i % MONTHS.length], stamp, stamp);
  }
  db.exec('COMMIT');
  const q = db.prepare(`INSERT INTO air_refresh_queue
    (origin, destination, month, status, requested_at, finished_at, attempts, requester, note)
    VALUES (?,?,?,?,?,?,0,'test',?)`);
  db.exec('BEGIN');
  for (let i = 0; i < 1400; i += 1) {
    const [o, d] = ROUTES[i % ROUTES.length];
    const stamp = new Date(Date.now() - (1400 - i) * 20 * 60 * 1000).toISOString();
    q.run(o, d, MONTHS[i % MONTHS.length], i % 20 === 0 ? 'pending' : 'done', stamp, stamp, i % 20 === 0 ? null : 'ok');
  }
  db.exec('COMMIT');
}

const QUERIES = {
  '월 단위(routes?month=YYYY-MM)': {
    sql: `SELECT * FROM air_award_dates WHERE month = ?
          ORDER BY departure_date ASC, origin ASC, destination ASC, cabin ASC
          LIMIT ? OFFSET ?`,
    args: [MONTHS[2], 20001, 0]
  },
  '노선-월(routes?origin&destination&month)': {
    sql: `SELECT * FROM air_award_dates WHERE origin = ? AND destination = ? AND month = ?
          ORDER BY departure_date ASC, origin ASC, destination ASC, cabin ASC
          LIMIT ? OFFSET ?`,
    args: [ROUTES[0][0], ROUTES[0][1], MONTHS[0], 3001, 0]
  },
  'scopes(26개 노선-월)': {
    sql: `SELECT * FROM air_award_dates
          WHERE ${Array.from({ length: 26 }, () => '(origin = ? AND destination = ? AND month = ?)').join(' OR ')}
          ORDER BY month ASC, origin ASC, destination ASC, departure_date ASC, cabin ASC
          LIMIT ?`,
    args: [...Array.from({ length: 26 }, (_, i) => [ROUTES[i][0], ROUTES[i][1], MONTHS[i % MONTHS.length]]).flat(), 20000]
  },
  'changes(air_ingest_runs 창)': {
    sql: `SELECT origin, destination, month, MAX(collected_at) AS collected_at, MAX(received_at) AS received_at,
                 SUM(upserted) AS upserted, SUM(pruned) AS pruned, COUNT(*) AS runs, MIN(id) AS first_id
            FROM air_ingest_runs
           WHERE id > ? AND datetime(collected_at) > datetime(?)
           GROUP BY origin, destination, month
           ORDER BY received_at DESC LIMIT ?`,
    args: [2000, new Date(Date.now() - 48 * 3600 * 1000).toISOString(), 61]
  },
  '큐 done 24시간(COUNT)': {
    sql: `SELECT COUNT(*) AS n FROM air_refresh_queue WHERE status = 'done' AND finished_at >= ?`,
    args: [new Date(Date.now() - 24 * 3600 * 1000).toISOString()]
  },
  '큐 pending(COUNT)': {
    sql: `SELECT COUNT(*) AS n FROM air_refresh_queue WHERE status = 'pending'`,
    args: []
  },
  '노선-월 행 수(freshness COUNT)': {
    sql: `SELECT COUNT(*) AS n, MAX(collected_at) AS latest FROM air_award_dates
           WHERE program = ? AND origin = ? AND destination = ? AND month = ?`,
    args: ['KE_SKYPASS', ROUTES[0][0], ROUTES[0][1], MONTHS[0]]
  }
};

function plan(db, sql, args) {
  const rows = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args);
  return rows.map(row => row.detail).join(' | ');
}

function timed(db, sql, args) {
  const stmt = db.prepare(sql);
  const start = process.hrtime.bigint();
  const rows = stmt.all(...args);
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  return { rows: rows.length, ms: Math.round(ms * 100) / 100 };
}

for (const withNewIndexes of [false, true]) {
  console.log(`\n=== ${withNewIndexes ? '인덱스 추가 후' : '현재(인덱스 추가 전)'} ===`);
  const db = new DatabaseSync(':memory:');
  seed(db, withNewIndexes);
  const total = db.prepare('SELECT COUNT(*) AS n FROM air_award_dates').get().n;
  console.log(`air_award_dates ${total.toLocaleString()}행 / air_refresh_queue ${db.prepare('SELECT COUNT(*) AS n FROM air_refresh_queue').get().n}행`);
  for (const [name, q] of Object.entries(QUERIES)) {
    const detail = plan(db, q.sql, q.args);
    const { rows, ms } = timed(db, q.sql, q.args);
    const sorted = /TEMP B-TREE FOR ORDER BY/i.test(detail);
    console.log(`\n· ${name}\n  반환 ${rows}행 / ${ms}ms / 정렬용 임시B-TREE ${sorted ? '사용(느림)' : '없음(인덱스 순서)'}`);
    console.log(`  ${detail}`);
  }
  db.close();
}
