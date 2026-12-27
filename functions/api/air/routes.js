/**
 * 마일지도 (/air/) — D1 보너스 좌석 달력 API (Cloudflare Pages Function)
 *
 * GET  /api/air/routes?origin=ICN&destination=ORD&month=2026-12&cabin=business
 *      선택 필터: origin, destination, month(YYYY-MM), cabin(business|first),
 *                status, from(YYYY-MM-DD), to(YYYY-MM-DD), limit(기본 3000 / 최대 20000),
 *                offset(기본 0 — 20,000행을 넘는 달은 offset 으로 이어 읽는다)
 *      응답: { ok:true, source:"d1", total, has_more, returned, limit, offset, items:[ … ] }
 *
 *      D1 무료 한도(하루 5백만 행 읽기) 보호 (2026-12-01)
 *        · total 은 **노선-월(origin+destination+month)을 모두 지정했을 때만** COUNT(*) 로 센다.
 *          그 밖의 조회는 같은 조건을 한 번 더 훑는 COUNT(*) 가 곧 행 낭비라서(달 단위 조회 한 번이
 *          8만 행 추가) 세지 않고, `limit+1` 행을 읽어 has_more 로 알린다.
 *          total 이 null 이면 클라이언트는 `items.length >= limit`(또는 has_more)로 이어 읽기를 멈춘다.
 *        · 수집기 verify(upload_d1.py)는 origin·destination·month 를 모두 주므로 total 이 그대로 유지된다.
 *
 * GET  /api/air/routes?scopes=ICN-ORD-2026-12,GMP-HND-2026-11
 *      여러 노선-월을 한 번에(최대 50개) 읽는다. 프론트가 정적 스냅숏 위에
 *      바뀐 노선-월만 겹쳐 그릴 때 쓴다. 행은 노선-월당 한 달 전체(수십 행)라
 *      전체 4만 행을 긁지 않는다.
 *
 *      두 GET 모두 Cloudflare 엣지 캐시(caches.default, 데이터 세대별 키)로 감싼다.
 *      같은 조회는 D1 에 닿지 않는다 — 자세한 규칙은 ../_lib/air-cache.js 참고.
 *      `?fresh=1` 또는 `_=난수`(수집기 verify)는 캐시를 건너뛰고 D1 을 직접 읽는다.
 *
 *      정렬은 인덱스 순서 그대로 쓴다(2026-12-10 D1 rows_read 대책).
 *        ORDER BY … cabin ASC 는 idx_air_award_month_order(month, departure_date, origin,
 *        destination, cabin)·idx_air_award_route_month_order(origin, destination, month,
 *        departure_date, cabin)와 같은 순서라, 정렬용 임시 B-TREE 없이 LIMIT 에서 끊긴다.
 *        예전 `CASE cabin WHEN 'business' THEN 0 ELSE 1 END` 는 표현식이라 인덱스를 못 썼고,
 *        달 단위 조회가 그 달 전체를 두 번 읽었다(12-09 하루 4.2M 행의 원인).
 *        등급은 business·first 두 값뿐이고 business < first 라 결과 순서는 같다.
 *
 * POST /api/air/routes   (Authorization: Bearer $AIR_INGEST_TOKEN)
 *      body: { origin:"ICN", destination:"SIN", month:"2027-05",
 *              collected_at?: "2027-05-01T04:20:00+09:00",
 *              items:[ {departure_date, cabin, status, seat_count?, points?,
 *                       first_combined?, source_updated_at?, collected_at?} ] }
 *      해당 (program, origin, destination, month) 범위만 트랜잭션으로 upsert 하고,
 *      그 범위에서 더 이상 오지 않은 출발일 행만 정리한다. 다른 노선·월의 행과
 *      그들의 collected_at 은 건드리지 않는다.
 *      성공하면 매니페스트용 월별 집계(air_month_summary)와 노선 목록(air_routes)도 함께 갱신한다
 *      — /api/air/manifest 가 전체 표를 훑지 않게 하기 위해서다(집계 표가 없으면 건너뛴다).
 *
 * D1 바인딩(AIR_DB)이 없으면 503 database_unavailable.
 * 스키마는 같은 폴더의 schema.sql 참고.
 */

import { scopeRowCache, withEdgeCache } from '../../_lib/air-cache.js';
import {
  cardKey, cardRefreshStatement, cardRows, isCardTableError, readMonthRows, readScopeCards
} from '../../_lib/air-scope-cards.js';
import { authorizeBearer } from '../../_shared/auth.js';
import { json } from '../../_shared/http.js';
import { iata, isoMonth } from '../../_shared/validation.js';

const PROGRAM_DEFAULT = 'KE_SKYPASS';
const CABINS = new Set(['business', 'first']);
const STATUSES = new Set(['available', 'unavailable', 'unknown']);
const WRITE_LIMIT = 1000;
const READ_LIMIT_DEFAULT = 3000;
const READ_LIMIT_MAX = 20000;
const SCOPES_MAX = 50;
const SCOPES_ROW_LIMIT = 20000;
const SCOPES_SQL_CHUNK = 25;

/* 오래된 행 정리 주기·보관 기간 (2026-12-10 D1 읽기 절감 — runMaintenance 참고) */
const MAINTENANCE_INTERVAL_MS = 6 * 3600 * 1000;
const QUEUE_RETENTION_DAYS = 7;
const INGEST_RUNS_KEEP = 3000;
let lastMaintenanceAt = 0;

function isoDate(value) {
  const v = String(value || '').trim();
  return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v) ? v : null;
}

function intOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : null;
}

function boolInt(value) {
  return value === true || value === 1 || value === '1' || value === 'true' ? 1 : 0;
}

function collectedAtForItem(rowAt, checkedAt) {
  const checkedMs = Date.parse(String(checkedAt || ''));
  if (!Number.isFinite(checkedMs)) return rowAt;
  const rowMs = Date.parse(String(rowAt || ''));
  return !Number.isFinite(rowMs) || checkedMs > rowMs ? checkedAt : rowAt;
}

function rowToItem(row, checkedAt = null) {
  return {
    program: row.program,
    origin: row.origin,
    destination: row.destination,
    departure_date: row.departure_date,
    month: row.month,
    cabin: row.cabin,
    status: row.status,
    seat_count: row.seat_count,
    points: row.points,
    first_combined: row.first_combined === 1,
    operating_status: row.operating_status || null,
    availability_type: row.availability_type || null,
    source: row.source || null,
    source_updated_at: row.source_updated_at || null,
    collected_at: collectedAtForItem(row.collected_at, checkedAt),
    updated_at: row.updated_at
  };
}

const COMPLETE_SCOPE_ACTOR_PREFIX = 'full-scope:';

/**
 * 내용이 바뀌지 않은 좌석 행의 collected_at 을 다시 쓰지 않고도, 완전 조회가 성공한
 * 노선·월의 최신 확인 시각을 응답에 겹쳐 준다. partial/legacy ingest run 은 제외한다.
 */
async function latestCompleteChecks(db, scopes, program = PROGRAM_DEFAULT) {
  if (!scopes.length) return new Map();
  const clause = scopes.map(() => '(origin = ? AND destination = ? AND month = ?)').join(' OR ');
  const args = [];
  for (const scope of scopes) args.push(scope.origin, scope.destination, scope.month);
  try {
    const { results } = await db
      .prepare(
        `SELECT origin, destination, month, MAX(collected_at) AS collected_at
           FROM air_ingest_runs
          WHERE program = ? AND actor LIKE ? AND (${clause})
          GROUP BY origin, destination, month`
      )
      .bind(program, `${COMPLETE_SCOPE_ACTOR_PREFIX}%`, ...args)
      .all();
    return new Map((results || []).map(row => [
      `${row.origin}-${row.destination}-${row.month}`,
      row.collected_at || null
    ]));
  } catch (err) {
    return new Map();
  }
}

function daysInMonth(month) {
  const [year, value] = month.split('-').map(Number);
  return new Date(Date.UTC(year, value, 0)).getUTCDate();
}

/** 완전 조회 표식은 현재 KST 기준 남은 날짜가 두 등급 모두 있을 때만 인정한다. */
function completeScopeCoverage(rows, month, now = Date.now()) {
  const today = new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 10);
  const todayMonth = today.slice(0, 7);
  if (month < todayMonth) return false;
  const firstDay = month === todayMonth ? Number(today.slice(8, 10)) : 1;
  const expected = new Set();
  for (let day = firstDay; day <= daysInMonth(month); day += 1) {
    const date = `${month}-${String(day).padStart(2, '0')}`;
    for (const cabin of CABINS) expected.add(`${date}|${cabin}`);
  }
  const actual = new Set(rows.map(row => `${row.departure_date}|${row.cabin}`));
  return actual.size === rows.length && actual.size === expected.size && [...expected].every(key => actual.has(key));
}

const CONTENT_FIELDS = [
  'status',
  'seat_count',
  'points',
  'first_combined',
  'operating_status',
  'availability_type',
  'source'
];

function sameSeatContent(stored, incoming) {
  return CONTENT_FIELDS.every(field => (stored[field] ?? null) === (incoming[field] ?? null));
}

/** 노선·월을 한 번 읽어 실제 내용이 달라진 행만 UPSERT 대상으로 남긴다. */
async function changedSeatRows(db, rows, program, origin, destination, month) {
  try {
    const { results } = await db
      .prepare(
        `SELECT departure_date, cabin, status, seat_count, points, first_combined,
                operating_status, availability_type, source
           FROM air_award_dates
          WHERE program = ? AND origin = ? AND destination = ? AND month = ?`
      )
      .bind(program, origin, destination, month)
      .all();
    const stored = new Map((results || []).map(row => [`${row.departure_date}|${row.cabin}`, row]));
    return rows.filter(row => {
      const current = stored.get(`${row.departure_date}|${row.cabin}`);
      return !current || !sameSeatContent(current, row);
    });
  } catch (err) {
    // 읽기 실패 시에도 누락을 만들지 않는다. SQL WHERE 가 동일 행의 쓰기를 다시 막는다.
    return rows;
  }
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const origin = url.searchParams.get('origin');
  const destination = url.searchParams.get('destination');
  const month = url.searchParams.get('month');
  const cabin = url.searchParams.get('cabin');
  const status = url.searchParams.get('status');
  const program = url.searchParams.get('program');
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');

  const where = [];
  const args = [];

  if (origin) {
    const v = iata(origin);
    if (!v) return json({ ok: false, error: 'invalid_origin' }, 400);
    where.push('origin = ?');
    args.push(v);
  }
  if (destination) {
    const v = iata(destination);
    if (!v) return json({ ok: false, error: 'invalid_destination' }, 400);
    where.push('destination = ?');
    args.push(v);
  }
  if (month) {
    const v = isoMonth(month);
    if (!v) return json({ ok: false, error: 'invalid_month' }, 400);
    where.push('month = ?');
    args.push(v);
  }
  if (cabin) {
    const v = String(cabin).trim().toLowerCase();
    if (!CABINS.has(v)) return json({ ok: false, error: 'invalid_cabin' }, 400);
    where.push('cabin = ?');
    args.push(v);
  }
  if (status) {
    const v = String(status).trim().toLowerCase();
    if (!STATUSES.has(v)) return json({ ok: false, error: 'invalid_status' }, 400);
    where.push('status = ?');
    args.push(v);
  }
  if (program) {
    where.push('program = ?');
    args.push(String(program).trim().toUpperCase());
  }
  if (from) {
    const v = isoDate(from);
    if (!v) return json({ ok: false, error: 'invalid_from' }, 400);
    where.push('departure_date >= ?');
    args.push(v);
  }
  if (to) {
    const v = isoDate(to);
    if (!v) return json({ ok: false, error: 'invalid_to' }, 400);
    where.push('departure_date <= ?');
    args.push(v);
  }

  let limit = Number.parseInt(url.searchParams.get('limit'), 10);
  if (!Number.isFinite(limit) || limit < 1) limit = READ_LIMIT_DEFAULT;
  if (limit > READ_LIMIT_MAX) limit = READ_LIMIT_MAX;

  let offset = Number.parseInt(url.searchParams.get('offset'), 10);
  if (!Number.isFinite(offset) || offset < 0) offset = 0;

  const db = env.AIR_DB;
  if (!db) return json({ ok: false, error: 'database_unavailable' }, 503);

  const scopesParam = url.searchParams.get('scopes');
  if (scopesParam) return scopedGet(request, env, scopesParam);

  /* 달도 노선도 없는 조회는 정렬하느라 표 전체(한 번에 16만 행)를 읽는다. 30번이면 계정 하루 한도가 찬다.
     색인으로 몇십 행만 읽는 '일등석 좌석 있음'만 달 없이 받는다. */
  const firstOpen = where.includes('cabin = ?') && String(cabin).trim().toLowerCase() === 'first' &&
    where.includes('status = ?') && String(status).trim().toLowerCase() === 'available';
  if (!month && !(origin && destination) && !firstOpen) {
    return json({ ok: false, error: 'filter_required', detail: 'month=YYYY-MM 또는 origin과 destination을 함께 지정하세요.' }, 400);
  }

  const clause = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  /* COUNT(*) 는 같은 조건을 한 번 더 훑는다(달 단위 조회면 전체 표 8만 행).
     노선-월을 모두 지정한 수집기 verify 만 정확한 total 이 필요하므로 그때만 센다. */
  const needTotal = Boolean(origin && destination && month);

  /* 노선을 다 정하지 않은 달 조회는 노선-월 카드로 답한다 — 6천 행 대신 노선 수(약 100행)만 읽는다. */
  const monthOnly = month && !(origin && destination) ? isoMonth(month) : null;
  const matches = row =>
    (!origin || row.origin === iata(origin)) &&
    (!destination || row.destination === iata(destination)) &&
    (!cabin || row.cabin === String(cabin).trim().toLowerCase()) &&
    (!status || row.status === String(status).trim().toLowerCase()) &&
    (!program || row.program === String(program).trim().toUpperCase()) &&
    (!from || row.departure_date >= isoDate(from)) &&
    (!to || row.departure_date <= isoDate(to));

  return withEdgeCache(request, env, {
    name: 'routes',
    ttl: 300,
    params: { origin, destination, month, cabin, status, program, from, to, limit, offset },
    produce: async () => {
      try {
        const monthRows = monthOnly ? await readMonthRows(db, monthOnly) : null;
        const page = monthRows
          ? { results: monthRows.filter(matches).slice(offset, offset + limit + 1) }
          : await db
            .prepare(
              `SELECT * FROM air_award_dates${clause}
               ORDER BY departure_date ASC, origin ASC, destination ASC, cabin ASC
               LIMIT ? OFFSET ?`
            )
            .bind(...args, limit + 1, offset)
            .all();
        const fetched = (page && page.results) || [];
        const hasMore = fetched.length > limit;
        /* 끝까지 읽었으면 행 수가 곧 total 이다. 더 남았거나 offset 이 끝을 넘었을 때만 따로 센다. */
        const countRow = needTotal && (hasMore || (offset > 0 && !fetched.length))
          ? await db.prepare(`SELECT COUNT(*) AS n FROM air_award_dates${clause}`).bind(...args).first()
          : null;
        let checkedAt = null;
        if (origin && destination && month) {
          const normalizedOrigin = iata(origin);
          const normalizedDestination = iata(destination);
          const normalizedMonth = isoMonth(month);
          const normalizedProgram = program ? String(program).trim().toUpperCase() : PROGRAM_DEFAULT;
          const checks = await latestCompleteChecks(db, [{
            origin: normalizedOrigin,
            destination: normalizedDestination,
            month: normalizedMonth
          }], normalizedProgram);
          checkedAt = checks.get(`${normalizedOrigin}-${normalizedDestination}-${normalizedMonth}`) || null;
        }
        const items = (hasMore ? fetched.slice(0, limit) : fetched)
          .map(row => rowToItem(row, checkedAt));

        return json(
          {
            ok: true,
            source: 'd1',
            total: needTotal
              ? (countRow && Number.isFinite(countRow.n) ? countRow.n : offset + items.length)
              : (hasMore ? null : offset + items.length),
            has_more: hasMore,
            returned: items.length,
            limit,
            offset,
            items
          },
          200,
          'public, max-age=60'
        );
      } catch (err) {
        return json({ ok: false, error: 'query_failed', detail: String(err).slice(0, 200) }, 500);
      }
    }
  });
}

/** scopes=ICN-ORD-2026-12,GMP-HND-2026-11 — 여러 노선-월을 한 번에 읽는다. */
function parseScopes(raw) {
  const list = [];
  for (const part of String(raw || '').split(',')) {
    const value = part.trim().toUpperCase();
    if (!value) continue;
    const match = /^([A-Z]{3})-([A-Z]{3})-(\d{4}-(?:0[1-9]|1[0-2]))$/.exec(value);
    if (!match) return { error: 'invalid_scopes', value: part };
    if (match[1] === match[2]) return { error: 'invalid_scopes', value: part };
    list.push({ origin: match[1], destination: match[2], month: match[3] });
  }
  return { list };
}


const calendarScopeKey = ({ origin, destination, month }) => `${origin}-${destination}-${month}`;

function calendarScopeFilter(scopes) {
  return {
    clause: scopes.map(() => '(origin = ? AND destination = ? AND month = ?)').join(' OR '),
    args: scopes.flatMap(({ origin, destination, month }) => [origin, destination, month])
  };
}

const SCOPE_SORT_FIELDS = ['month', 'origin', 'destination', 'departure_date', 'cabin'];
function compareScopeRows(a, b) {
  for (const field of SCOPE_SORT_FIELDS) {
    if (a[field] < b[field]) return -1;
    if (a[field] > b[field]) return 1;
  }
  return 0;
}

async function readScopeRows(db, scopes) {
  const unique = [...new Map(scopes.map(scope => [calendarScopeKey(scope), scope])).values()];
  const rows = [];
  for (let i = 0; i < unique.length; i += SCOPES_SQL_CHUNK) {
    const chunk = unique.slice(i, i + SCOPES_SQL_CHUNK);
    const values = chunk.map(() => '(?, ?, ?)').join(', ');
    const args = chunk.flatMap(({ origin, destination, month }) => [origin, destination, month]);
    // Drive from the requested keys so ORDER BY cannot select a full award-table index scan.
    const { results } = await db.prepare(
      `WITH requested(origin, destination, month) AS (VALUES ${values})
       SELECT a.* FROM requested AS r CROSS JOIN air_award_dates AS a
        WHERE a.origin = r.origin AND a.destination = r.destination AND a.month = r.month
        ORDER BY a.month, a.origin, a.destination, a.departure_date, a.cabin
        LIMIT ?`
    ).bind(...args, SCOPES_ROW_LIMIT).all();
    rows.push(...(results || []));
  }
  return rows.sort(compareScopeRows).slice(0, SCOPES_ROW_LIMIT);
}

async function readScopeChecks(db, scopes) {
  const checks = new Map();
  for (let i = 0; i < scopes.length; i += SCOPES_SQL_CHUNK) {
    for (const [key, checkedAt] of await latestCompleteChecks(db, scopes.slice(i, i + SCOPES_SQL_CHUNK))) {
      checks.set(key, checkedAt);
    }
  }
  return checks;
}

async function inBatches(items, fn) {
  // Keep concurrent edge operations under the Workers connection limit.
  for (let i = 0; i < items.length; i += 5) await Promise.all(items.slice(i, i + 5).map(fn));
}

/** 노선-월 카드로 답한다(노선-월당 1행). 카드가 없는 노선-월만 원본 표에서 읽는다. */
async function readCardScopeRows(db, scopes) {
  const unique = [...new Map(scopes.map(scope => [calendarScopeKey(scope), scope])).values()];
  const cards = await readScopeCards(db, unique);
  if (!cards || !cards.size) return null;
  const misses = unique.filter(scope => !cards.has(cardKey(scope)));
  const rows = [...cards.values()].flatMap(cardRows);
  const checks = new Map([...cards].map(([key, card]) => [key, card.checked_at]));
  if (misses.length) {
    rows.push(...await readScopeRows(db, misses));
    for (const [key, checkedAt] of await readScopeChecks(db, misses)) checks.set(key, checkedAt);
  }
  return { rows: rows.sort(compareScopeRows).slice(0, SCOPES_ROW_LIMIT), checks };
}

async function readCachedScopeRows(request, db, scopes) {
  const unique = [...new Map(scopes.map(scope => [calendarScopeKey(scope), scope])).values()];
  const cache = unique.length <= 25 ? scopeRowCache(request) : null;
  if (!cache) return null;

  const { clause, args } = calendarScopeFilter(unique);
  let metadata;
  try {
    const { results } = await db.prepare(
      `SELECT origin, destination, month,
              MAX(CASE WHEN program = 'KE_SKYPASS' AND (upserted > 0 OR pruned > 0) THEN id END) AS revision,
              MAX(CASE WHEN program = 'KE_SKYPASS' AND actor LIKE 'full-scope:%'
                       THEN collected_at END) AS checked_at
         FROM air_ingest_runs WHERE ${clause}
        GROUP BY origin, destination, month`
    ).bind(...args).all();
    metadata = new Map((results || []).map(row => [calendarScopeKey(row), row]));
  } catch {
    return null; // Keep the original route when metadata is unavailable.
  }

  const byScope = new Map();
  await inBatches(unique, async scope => {
    const key = calendarScopeKey(scope);
    const revision = metadata.get(key)?.revision;
    if (!Number.isSafeInteger(revision) || revision < 1) return;
    const rows = await cache.read(key, revision);
    if (rows !== null) byScope.set(key, rows);
  });

  const misses = unique.filter(scope => !byScope.has(calendarScopeKey(scope)));
  if (misses.length) {
    const fresh = await readScopeRows(db, misses);
    if (fresh.length >= SCOPES_ROW_LIMIT) return null; // Never store a truncated calendar.
    const groups = new Map(misses.map(scope => [calendarScopeKey(scope), []]));
    for (const row of fresh) groups.get(calendarScopeKey(row)).push(row);
    for (const [key, rows] of groups) byScope.set(key, rows);
    // At most 25 matches + 20 puts, leaving room for the aggregate cache and D1 calls.
    const writes = [...groups].filter(([key]) => Number.isSafeInteger(metadata.get(key)?.revision)).slice(0, 20);
    await inBatches(writes, ([key, rows]) => cache.write(key, metadata.get(key).revision, rows));
  }

  const rows = [...byScope.values()].flat().sort(compareScopeRows).slice(0, SCOPES_ROW_LIMIT);
  return {
    rows,
    checks: new Map([...metadata].map(([key, row]) => [key, row.checked_at]))
  };
}

function scopedGet(request, env, raw) {
  const parsed = parseScopes(raw);
  if (parsed.error) return json({ ok: false, error: 'invalid_scopes', value: parsed.value }, 400);
  const scopes = parsed.list;
  if (!scopes.length) return json({ ok: false, error: 'scopes_required' }, 400);
  if (scopes.length > SCOPES_MAX) return json({ ok: false, error: 'too_many_scopes', limit: SCOPES_MAX }, 400);

  const db = env.AIR_DB;
  if (!db) return json({ ok: false, error: 'database_unavailable' }, 503);

  return withEdgeCache(request, env, {
    name: 'routes-scopes',
    ttl: 300,
    params: { scopes: scopes.map(scope => `${scope.origin}-${scope.destination}-${scope.month}`).join(',') },
    produce: async () => {
      try {
        const cached = await readCardScopeRows(db, scopes) || await readCachedScopeRows(request, db, scopes);
        const rows = cached ? cached.rows : await readScopeRows(db, scopes);
        const checks = cached ? cached.checks : await readScopeChecks(db, scopes);
        const items = rows.map(row => rowToItem(
          row,
          checks.get(`${row.origin}-${row.destination}-${row.month}`) || null
        ));
        return json(
          {
            ok: true,
            source: 'd1',
            scopes: scopes.map(scope => `${scope.origin}-${scope.destination}-${scope.month}`),
            total: items.length,
            returned: items.length,
            items
          },
          200,
          'public, max-age=60'
        );
      } catch (err) {
        return json({ ok: false, error: 'query_failed', detail: String(err).slice(0, 200) }, 500);
      }
    }
  });
}

/** 노선-월 한 개의 행 수·최신 수집 시각·최초 출처 시각.
 *  (origin, destination, month) 인덱스로 그 노선-월 수십 행만 읽는다. 실패하면 null. */
async function routeMonthStats(db, program, origin, destination, month) {
  try {
    const row = await db
      .prepare(
        `SELECT COUNT(*) AS n,
                MAX(collected_at) AS collected_max,
                MIN(source_updated_at) AS source_min
           FROM air_award_dates
          WHERE program = ? AND origin = ? AND destination = ? AND month = ?`
      )
      .bind(program, origin, destination, month)
      .first();
    if (!row) return null;
    return {
      n: Number.isFinite(row.n) ? row.n : 0,
      collected_max: row.collected_max || null,
      source_min: row.source_min || null
    };
  } catch (err) {
    return null;
  }
}

/** 그 달 전체를 한 번 세어 집계 한 행을 다시 만든다 — 월 첫 업로드·델타 계산 실패 때만. */
async function recountMonth(db, month) {
  await db
    .prepare(
      `INSERT INTO air_month_summary (month, total, collected_max, updated_max, source_min)
       SELECT ?, COUNT(*), MAX(collected_at), MAX(updated_at), MIN(source_updated_at)
         FROM air_award_dates
        WHERE month = ?
       ON CONFLICT(month) DO UPDATE SET
         total = excluded.total,
         collected_max = excluded.collected_max,
         updated_max = excluded.updated_max,
         source_min = excluded.source_min`
    )
    .bind(month, month)
    .run();
}

/**
 * /api/air/manifest 가 전체 표(약 8만 행)를 GROUP BY 하지 않도록 월별 집계를 유지한다.
 *  · air_month_summary : 달 1행(total·최신 수집/갱신 시각·최초 출처 시각)
 *  · air_routes         : 노선(출발-도착) 목록
 *
 * 2026-12-10 (D1 rows_read 일일 한도 초과 대책)
 *   예전에는 업로드 1건마다 `SELECT COUNT(*) … WHERE month = ?` 로 **그 달 전체**를 다시 셌다.
 *   하루 230여 업로드 × 그 달 6천여 행 = 약 150만 행/일 — 무료 한도(5백만 행/일)의 30%였고,
 *   달이 채워질수록 매일 비싸졌다. 지금은 업로드 전/후의 **노선-월 한 개** 행 수 차이만 total 에 더한다.
 *   (읽기 약 120행/업로드 → 약 3만 행/일)
 *   집계 표에 그 달 행이 아직 없을 때만 예전 방식으로 한 번 세어 만든다(달에 1회).
 *   쓰기가 실패해도 업로드 응답은 성공으로 남긴다(집계는 다음 업로드에서 다시 맞춰진다).
 */
async function refreshManifestSummary(db, scope) {
  const { program, origin, destination, month, beforeStats } = scope;

  try {
    const afterStats = await routeMonthStats(db, program, origin, destination, month);
    if (!beforeStats || !afterStats) {
      await recountMonth(db, month);
    } else {
      const delta = afterStats.n - beforeStats.n;
      const nowIso = new Date().toISOString();
      const updated = await db
        .prepare(
          `UPDATE air_month_summary
              SET total = MAX(0, total + ?),
                  collected_max = CASE
                    WHEN ? IS NULL THEN collected_max
                    WHEN collected_max IS NULL OR collected_max < ? THEN ?
                    ELSE collected_max END,
                  updated_max = ?,
                  source_min = CASE
                    WHEN ? IS NULL THEN source_min
                    WHEN source_min IS NULL OR source_min > ? THEN ?
                    ELSE source_min END
            WHERE month = ?`
        )
        .bind(
          delta,
          afterStats.collected_max, afterStats.collected_max, afterStats.collected_max,
          nowIso,
          afterStats.source_min, afterStats.source_min, afterStats.source_min,
          month
        )
        .run();
      /* 그 달 집계 행이 아직 없으면(월 첫 업로드) 이때 한 번 전체를 센다. */
      if (!updated || !updated.meta || !updated.meta.changes) await recountMonth(db, month);
    }
  } catch (err) {
    try { await recountMonth(db, month); } catch (ignored) { /* 집계 표가 없으면 폴백 경로로 동작한다 */ }
  }

  try {
    await db
      .prepare('INSERT OR IGNORE INTO air_routes (origin, destination) VALUES (?, ?)')
      .bind(origin, destination)
      .run();
  } catch (err) {
    /* 집계 표가 없거나 쓰기 한도에 걸린 경우 — 매니페스트는 폴백 경로로 정확히 동작한다. */
  }
}

/* ─────────────────────────────── 오래된 행 정리 (2026-12-10 D1 읽기 절감)
   큐와 갱신 이력 표가 무한히 커지면 COUNT·스캔 비용이 매일 늘어난다(12-08~09 악화의 원인).
   · air_refresh_queue 의 끝난(done/failed) 행은 7일만 남긴다 — 신선도 12시간·실패 쿨타임 30분,
     중복 방지(대기/처리 중) 판정에 7일보다 오래된 행은 쓰이지 않는다.
   · air_ingest_runs 는 최근 3,000건(약 12일)만 남긴다 — /api/air/changes 는 그보다 최근 구간만 본다.
   업로드(POST)마다 부르지만 6시간에 한 번만 실제로 지운다(삭제할 행이 없으면 0행 읽기). */
async function runMaintenance(db) {
  const now = Date.now();
  if (now - lastMaintenanceAt < MAINTENANCE_INTERVAL_MS) return;
  lastMaintenanceAt = now;

  try {
    await db
      .prepare(
        `DELETE FROM air_refresh_queue
          WHERE status IN ('done', 'failed')
            AND finished_at IS NOT NULL
            AND finished_at < ?`
      )
      .bind(new Date(now - QUEUE_RETENTION_DAYS * 86400000).toISOString())
      .run();
  } catch (err) {
    /* 정리 실패는 업로드에 영향을 주지 않는다 */
  }

  try {
    const head = await db.prepare('SELECT MAX(id) AS id FROM air_ingest_runs').first();
    const maxId = head && Number.isFinite(head.id) ? head.id : 0;
    if (maxId > INGEST_RUNS_KEEP) {
      await db.prepare('DELETE FROM air_ingest_runs WHERE id <= ?').bind(maxId - INGEST_RUNS_KEEP).run();
    }
  } catch (err) {
    /* 정리 실패는 업로드에 영향을 주지 않는다 */
  }
}

export async function onRequestPost({ request, env }) {
  const auth = authorizeBearer(request, env, ['AIR_INGEST_TOKEN']);
  if (auth.response) return auth.response;

  let body;
  try {
    body = await request.json();
  } catch (err) {
    return json({ ok: false, error: 'invalid_json' }, 400);
  }

  const origin = iata(body.origin);
  const destination = iata(body.destination);
  const month = isoMonth(body.month);
  const program = String(body.program || PROGRAM_DEFAULT).trim().toUpperCase();
  const actor = String(body.actor || request.headers.get('CF-Connecting-IP') || 'api').slice(0, 120);

  if (!origin) return json({ ok: false, error: 'invalid_origin' }, 400);
  if (!destination) return json({ ok: false, error: 'invalid_destination' }, 400);
  if (!month) return json({ ok: false, error: 'invalid_month' }, 400);
  if (origin === destination) return json({ ok: false, error: 'same_origin_destination' }, 400);

  const items = Array.isArray(body.items) ? body.items : null;
  if (!items || items.length === 0) return json({ ok: false, error: 'items_required' }, 400);
  if (items.length > WRITE_LIMIT) {
    return json({ ok: false, error: 'too_many_items', limit: WRITE_LIMIT }, 413);
  }

  const nowIso = new Date().toISOString();
  const rows = [];
  for (const [i, raw] of items.entries()) {
    if (!raw || typeof raw !== 'object') {
      return json({ ok: false, error: 'invalid_item', index: i }, 400);
    }
    const departureDate = isoDate(raw.departure_date || raw.departureDate || raw.date);
    if (!departureDate) return json({ ok: false, error: 'invalid_departure_date', index: i }, 400);
    if (departureDate.slice(0, 7) !== month) {
      return json({ ok: false, error: 'departure_date_outside_month', index: i, departure_date: departureDate }, 400);
    }
    const cabin = String(raw.cabin || '').trim().toLowerCase();
    if (!CABINS.has(cabin)) return json({ ok: false, error: 'invalid_cabin', index: i }, 400);
    const status = String(raw.status || '').trim().toLowerCase();
    if (!STATUSES.has(status)) return json({ ok: false, error: 'invalid_status', index: i }, 400);
    const rowOrigin = raw.origin ? iata(raw.origin) : origin;
    const rowDestination = raw.destination ? iata(raw.destination) : destination;
    if (rowOrigin !== origin || rowDestination !== destination) {
      return json({ ok: false, error: 'item_route_mismatch', index: i }, 400);
    }
    const collectedAt = String(raw.collected_at || raw.collectedAt || body.collected_at || '').trim();
    rows.push({
      program,
      origin,
      destination,
      departure_date: departureDate,
      month,
      cabin,
      status,
      seat_count: intOrNull(raw.seat_count ?? raw.seatCount),
      points: intOrNull(raw.points),
      first_combined: boolInt(raw.first_combined ?? raw.firstCombined),
      operating_status: raw.operating_status ? String(raw.operating_status).slice(0, 40) : null,
      availability_type: raw.availability_type ? String(raw.availability_type).slice(0, 60) : null,
      source: String(raw.source || body.source || 'KOREAN_AIR_PUBLIC_AWARD_CALENDAR').slice(0, 80),
      source_updated_at: raw.source_updated_at || body.source_updated_at || null,
      collected_at: collectedAt || nowIso,
      updated_at: nowIso
    });
  }

  const db = env.AIR_DB;
  if (!db) return json({ ok: false, error: 'database_unavailable' }, 503);

  const completeRequested = body.coverage === 'full_month';
  const coverageComplete = completeRequested && completeScopeCoverage(rows, month);
  if (completeRequested && !coverageComplete) {
    return json({
      ok: false,
      error: 'incomplete_scope',
      detail: 'full_month_requires_all_remaining_dates_and_cabins'
    }, 400);
  }

  const insertSql = `INSERT INTO air_award_dates
      (program, origin, destination, departure_date, month, cabin, status, seat_count, points,
       first_combined, operating_status, availability_type, source, source_updated_at,
       collected_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (program, origin, destination, departure_date, cabin) DO UPDATE SET
      month = excluded.month,
      status = excluded.status,
      seat_count = excluded.seat_count,
      points = excluded.points,
      first_combined = excluded.first_combined,
      operating_status = excluded.operating_status,
      availability_type = excluded.availability_type,
      source = excluded.source,
      source_updated_at = excluded.source_updated_at,
      collected_at = excluded.collected_at,
      updated_at = excluded.updated_at
    WHERE air_award_dates.status IS NOT excluded.status
       OR air_award_dates.seat_count IS NOT excluded.seat_count
       OR air_award_dates.points IS NOT excluded.points
       OR air_award_dates.first_combined IS NOT excluded.first_combined
       OR air_award_dates.operating_status IS NOT excluded.operating_status
       OR air_award_dates.availability_type IS NOT excluded.availability_type
       OR air_award_dates.source IS NOT excluded.source`;

  const dates = [...new Set(rows.map(r => r.departure_date))];  const collectedAt = rows[0].collected_at;

  const rowsToWrite = await changedSeatRows(db, rows, program, origin, destination, month);
  const statements = rowsToWrite.map(r =>
    db
      .prepare(insertSql)
      .bind(
        r.program,
        r.origin,
        r.destination,
        r.departure_date,
        r.month,
        r.cabin,
        r.status,
        r.seat_count,
        r.points,
        r.first_combined,
        r.operating_status,
        r.availability_type,
        r.source,
        r.source_updated_at,
        r.collected_at,
        r.updated_at
      )
  );

  // 완전 조회가 검증된 요청만 누락 날짜를 정리한다. 부분/legacy 요청은 기존 날짜를 보호한다.
  if (coverageComplete) {
    const pruneSql = `DELETE FROM air_award_dates
       WHERE program = ? AND origin = ? AND destination = ? AND month = ?
         AND departure_date NOT IN (${dates.map(() => '?').join(',')})`;
    statements.push(db.prepare(pruneSql).bind(program, origin, destination, month, ...dates));
  }

  /* 완전 조회의 DELETE 바로 다음 문장에서 changes()를 읽으면 실제 삭제 수를 추가 쓰기 없이
     변경 로그에 남길 수 있다. 그래야 삭제만 일어난 노선도 콘텐츠 버전이 바뀐다. */
  const ingestSql = coverageComplete
    ? `INSERT INTO air_ingest_runs
         (program, origin, destination, month, upserted, pruned, collected_at, received_at, actor)
       VALUES (?, ?, ?, ?, ?, changes(), ?, ?, ?)`
    : `INSERT INTO air_ingest_runs
         (program, origin, destination, month, upserted, pruned, collected_at, received_at, actor)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`;
  statements.push(
    db.prepare(ingestSql).bind(
      program,
      origin,
      destination,
      month,
      rowsToWrite.length,
      collectedAt,
      nowIso,
      coverageComplete ? `${COMPLETE_SCOPE_ACTOR_PREFIX}${actor}`.slice(0, 120) : actor
    )
  );

  /* 월별 집계(air_month_summary)는 이번 노선-월의 '행 수 변화분'만 반영한다.
     업로드 전/후 행 수를 한 번씩(노선-월 수십 행) 재는 것이라, 예전처럼 업로드마다
     그 달 전체(6천여 행)를 COUNT(*) 하지 않는다(2026-12-10 D1 rows_read 대책). */
  const beforeStats = await routeMonthStats(db, program, origin, destination, month);

  try {
    let results;
    try {
      results = await db.batch([...statements, cardRefreshStatement(db)]);
    } catch (err) {
      /* 카드 표가 없는 DB — batch 는 통째로 되돌아갔으므로 카드 없이 다시 쓴다. */
      if (!isCardTableError(err)) throw err;
      results = await db.batch(statements);
    }
    const changedRows = results.slice(0, rowsToWrite.length)
      .reduce((total, result) => total + Number(result?.meta?.changes || 0), 0);
    const pruneResult = coverageComplete ? results[rowsToWrite.length] : null;
    const pruned = Number(pruneResult?.meta?.changes || 0);
    /* 월별 집계 유지(2026-12-01 D1 읽기 한도 대책) — /api/air/manifest 가 전체 표를 GROUP BY 하지
       않도록 ingest 가 그 달 집계 한 행과 노선 목록만 갱신한다. 표가 아직 없으면 조용히 건너뛴다. */
    if (changedRows || pruned) {
      await refreshManifestSummary(db, { program, origin, destination, month, beforeStats });
    }
    await runMaintenance(db);
    return json(
      {
        ok: true,
        source: 'd1',
        scope: { program, origin, destination, month },
        upserted: changedRows,
        unchanged: rows.length - changedRows,
        pruned,
        coverage_complete: coverageComplete,
        collected_at: collectedAt,
        updated_at: nowIso
      },
      200,
      'no-store'
    );
  } catch (err) {
    return json({ ok: false, error: 'write_failed', detail: String(err).slice(0, 300) }, 500);
  }
}

export async function onRequest({ request, env }) {
  const method = request.method.toUpperCase();
  if (method === 'GET') return onRequestGet({ request, env });
  if (method === 'POST') return onRequestPost({ request, env });
  return json({ ok: false, error: 'method_not_allowed' }, 405);
}
