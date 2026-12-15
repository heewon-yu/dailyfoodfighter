import { routeMonthFreshness, FRESH_POLICY } from '../../_lib/air-refresh-freshness.js';
import { bearerToken, constantTimeEqual } from '../../_shared/auth.js';
import { json, routeHandler } from '../../_shared/http.js';
import { anonymizedRequester } from '../../_shared/requester.js';
import { isoToMs, sinceIso } from '../../_shared/time.js';
import { iata, isoMonth } from '../../_shared/validation.js';

/**
 * 마일지도 (/air/) — 웹 재조회 요청 큐 (요청 등록 / 상태 조회)
 *
 * POST /api/air/refresh-request        (공개 — 로그인 없이 호출)
 *   body: { origin:"ICN", destination:"ORD", month:"2026-12" }
 *   응답: { ok:true, status:"queued" | "deduped" | "fresh_enough" | "failed_cooldown",
 *           item:{id, origin, destination, month, status, requested_at,
 *                 started_at, finished_at, error_msg, attempts},
 *           fresh:{rows, collected_at, hours, fresh, fresh_policy, fresh_date, today},
 *           fresh_policy:"rolling_12h", fresh_hours:null, ← fresh_hours 는 호환용 null
 *           queue:{daily_limit:null, requester_limit:{per_10m:2, per_24h:10}, fresh_policy},
 *           ← 큐 개수는 워커 전용 API 에서만
 *           retry_after_seconds? }
 *
 *   레이트 리밋 (2026-12-15 — 방문자별 도배 방지)
 *     위 세 가지로 끝나는 요청(fresh_enough·deduped·failed_cooldown)은 새 행을 만들지 않으므로
 *     그대로 통과시키고, 마지막 단계에서 **한 문장짜리 원자적 INSERT … SELECT** 로 적재한다.
 *     한도 판정(10분 2건=per_10m · 24시간 10건=per_24h)과 적재가 같은 SQL 안에서 끝나므로
 *     같은 방문자가 동시에 서로 다른 노선을 요청해도 상한을 넘을 수 없다.
 *     적재된 행이 0건이면 한도 초과이므로 그때 창(10m/24h)과 retry_after_seconds 를 계산해 HTTP 429 로
 *     { ok:false, status:"rate_limited", error:"requester_rate_limited",
 *       limit_window:"10m"|"24h", retry_after_seconds, limits:{per_10m:2, per_24h:10},
 *       queue, fresh, fresh_policy } 를 돌려준다(Retry-After 헤더 동봉).
 *     세는 대상은 새 행을 만든 요청뿐이고(requester 는 INSERT 때만 기록), IP 헤더가 없는
 *     로컬·프리뷰 요청(requester="anon")은 서로를 막지 않도록 상한을 적용하지 않는다.
 *     관리자(유희원 님) 예외: 헤더 `x-air-admin-token: <토큰>` 또는 `Authorization: Bearer <토큰>`
 *     값이 AIR_ADMIN_TOKEN 과 같을 때만 상한을 건너뛴다.
 *     · 레이트 리밋 우회 **전용** 토큰이다 — 적재용 AIR_INGEST_TOKEN 은 여기서 쓰지 않는다(권한 분리).
 *     · AIR_ADMIN_TOKEN 이 설정돼 있지 않으면 예외도 없다(fail-closed). URL 쿼리로는 받지 않는다.
 *
 * GET /api/air/refresh-request?origin=ICN&destination=ORD&month=2026-12   (공개)
 *   프론트가 상태 배지를 갱신할 때 쓰는 상태 조회. 같은 모양(ok/status/item/fresh/queue)을
 *   돌려주되, 큐에 아무 요청도 없으면 status 는 "none" 이다.
 *   최근 요청이 pending/processing 이면 fresh 는 null 이다(신선도는 워커가 인출 때 판정).
 *
 * 재조회 기준 (rolling 12시간)
 *   · 그 노선-월의 좌석 수집(collected_at) 또는 실제 성공 조회(finished_at)가
 *     12시간 이내면 큐에 넣지 않고 최근 조회 결과를 그대로 보여 준다(fresh_enough).
 *     성공한 조회 기록도 좌석 기록도 없으면 큐에 넣는다.
 *   · 같은 노선-월은 먼저 조회한 결과가 12시간 안에 반영되면 다른 사람의 요청도 fresh_enough
 *     로 끝나므로 도배가 쌓이지 않는다.
 *   · 요청자별 상한은 10분 2건·24시간 10건이다(위 레이트 리밋 — 2026-12-15).
 *
 * 안전장치 (Akamai 403 · D1 무료 한도 보호)
 *   · 최근 12시간 안에 조회된 노선-월은 다시 넣지 않는다(fresh_enough).
 *   · 같은 노선-월에 pending/processing 이 있으면 새로 넣지 않는다(deduped).
 *     부분 유니크 인덱스(idx_air_refresh_queue_active)가 동시 요청도 막는다.
 *   · 최근 FAILED_COOLDOWN_MINUTES(30분) 안에 실패한 요청이 있으면 다시 넣지 않는다.
 *     (같은 403/캡차를 반복 요청하지 않도록)
 *
 * 스키마: 같은 폴더 schema.sql (테이블 air_refresh_queue)
 * D1 바인딩(AIR_DB)이 없으면 503 database_unavailable.
 */

const PROGRAM = 'KE_SKYPASS';
const FAILED_COOLDOWN_MINUTES = 30;
const EXCLUDED_AIRPORTS = new Set(['CNX', 'MEL']);

/** 방문자(요청자 해시)별 재조회 요청 상한 — 2026-12-15 유희원 님 지시. */
const RATE_LIMIT = Object.freeze({ per_10m: 2, per_24h: 10 });
const RATE_WINDOW_10M_MINUTES = 10;
const RATE_WINDOW_24H_MINUTES = 24 * 60;
const ADMIN_TOKEN_HEADER = 'x-air-admin-token';

/**
 * 관리자(유희원 님) 예외 — 요청 헤더의 토큰이 AIR_ADMIN_TOKEN 과 같을 때만 레이트 리밋을 건너뛴다.
 *
 * 2026-12-15 리뷰 반영: 적재용 시크릿(AIR_INGEST_TOKEN)을 우회 키로 쓰지 않는다. 큐 적재 권한과
 * 레이트 리밋 우회 권한을 분리해야 하고, 적재 토큰을 브라우저에 넣는 사고가 곧 큐 조작 권한 노출이 된다.
 * 토큰은 URL 쿼리로 받지 않고(로그·리퍼러 노출), AIR_ADMIN_TOKEN 이 없으면 예외도 없다(fail-closed).
 */
function isAdminRequest(request, env) {
  const expected = env && env.AIR_ADMIN_TOKEN ? String(env.AIR_ADMIN_TOKEN) : '';
  if (!expected) return false;
  const provided = String(request.headers.get(ADMIN_TOKEN_HEADER) || '').trim() || bearerToken(request);
  if (!provided) return false;
  return constantTimeEqual(provided, expected);
}

/**
 * 요청자별 사용량 — 인덱스 (requester, requested_at) 한 번으로 두 윈도우를 같이 센다.
 * 반환: { n10, n24, oldest10Ms, oldest24Ms } (ISO Z 문자열은 사전순 = 시간순).
 */
async function requesterUsage(db, requester, now = Date.now()) {
  const since10 = sinceIso(RATE_WINDOW_10M_MINUTES, now);
  const since24 = sinceIso(RATE_WINDOW_24H_MINUTES, now);
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n24,
              SUM(CASE WHEN requested_at >= ? THEN 1 ELSE 0 END) AS n10,
              MIN(requested_at) AS oldest24,
              MIN(CASE WHEN requested_at >= ? THEN requested_at END) AS oldest10
         FROM air_refresh_queue
        WHERE requester = ? AND requested_at >= ?`
    )
    .bind(since10, since10, requester, since24)
    .first();
  return {
    n10: row && Number.isFinite(row.n10) ? row.n10 : 0,
    n24: row && Number.isFinite(row.n24) ? row.n24 : 0,
    oldest10Ms: row ? isoToMs(row.oldest10) : null,
    oldest24Ms: row ? isoToMs(row.oldest24) : null
  };
}

/** 윈도우에서 가장 오래된 요청이 만료될 때까지 남은 초(최소 1초). */
function retryAfterSeconds(oldestMs, windowMinutes, now) {
  if (oldestMs === null) return 1;
  const until = oldestMs + windowMinutes * 60 * 1000;
  return Math.max(1, Math.ceil((until - now) / 1000));
}

/**
 * 한도 판정 — 먼저 찬 창(10m → 24h)과 그 창이 풀릴 때까지 남은 초. 여유가 있으면 null.
 * @returns {{ window: '10m'|'24h', retry_after_seconds: number } | null}
 */
function limitState(usage, now) {
  if (usage.n10 >= RATE_LIMIT.per_10m) {
    return {
      window: '10m',
      retry_after_seconds: retryAfterSeconds(usage.oldest10Ms, RATE_WINDOW_10M_MINUTES, now)
    };
  }
  if (usage.n24 >= RATE_LIMIT.per_24h) {
    return {
      window: '24h',
      retry_after_seconds: retryAfterSeconds(usage.oldest24Ms, RATE_WINDOW_24H_MINUTES, now)
    }
  }
  return null;
}

/**
 * 원자적 적재 — 한도 판정과 INSERT 를 한 문장으로 합친다(2026-12-15 리뷰 반영).
 *
 * `SELECT` 로 건수를 센 뒤 별도 `INSERT` 를 실행하면, 같은 방문자가 동시에 서로 다른 노선을
 * 요청할 때 두 요청이 모두 '아직 0건'을 보고 상한(2건/10건)을 넘길 수 있다. 아래 한 문장은
 * D1 이 한 번의 쓰기로 평가하므로 한도 조건을 통과한 요청만 실제 행이 된다.
 *
 * · bypass=1  : requester='anon'(IP 헤더 없는 로컬·프리뷰) 또는 관리자( AIR_ADMIN_TOKEN ) — 상한 없음
 * · bypass=0  : 같은 requester 의 10분 창 < per_10m **그리고** 24시간 창 < per_24h 일 때만 적재
 * · 반환      : 적재된 행 수(0 이면 한도 초과). 같은 노선-월 활성 행과 겹치면 UNIQUE 오류가 난다.
 */
async function insertRequest(db, { origin, destination, month, requester, nowIso, since10, since24, bypass }) {
  const result = await db
    .prepare(
      `INSERT INTO air_refresh_queue
         (origin, destination, month, status, requested_at, attempts, requester)
       SELECT ?, ?, ?, 'pending', ?, 0, ?
        WHERE ? = 1
           OR ((SELECT COUNT(*) FROM air_refresh_queue
                 WHERE requester = ? AND requested_at >= ?) < ?
               AND (SELECT COUNT(*) FROM air_refresh_queue
                 WHERE requester = ? AND requested_at >= ?) < ?)`
    )
    .bind(
      origin, destination, month, nowIso, requester,
      bypass ? 1 : 0,
      requester, since10, RATE_LIMIT.per_10m,
      requester, since24, RATE_LIMIT.per_24h
    )
    .run();
  return {
    changes: (result && result.meta && result.meta.changes) || 0,
    id: (result && result.meta && Number(result.meta.last_row_id)) || null
  };
}

/** 429 rate_limited 응답 — 본문·Retry-After 헤더를 한 곳에서 만든다. */
function rateLimitedResponse(limited, fresh) {
  return json(
    {
      ok: false,
      status: 'rate_limited',
      error: 'requester_rate_limited',
      limit_window: limited.window,
      retry_after_seconds: limited.retry_after_seconds,
      limits: { ...RATE_LIMIT },
      queue: queueSummary(),
      fresh,
      fresh_policy: FRESH_POLICY
    },
    429,
    'no-store',
    { 'Retry-After': String(limited.retry_after_seconds) }
  );
}

/** 요청자 구분값 — 원본 IP 는 저장하지 않고 해시 앞 12자만 쓴다. */
async function requesterId(request) {
  return anonymizedRequester(request, 'air-refresh');
}

function itemOf(row) {
  if (!row) return null;
  return {
    id: row.id,
    origin: row.origin,
    destination: row.destination,
    month: row.month,
    status: row.status,
    requested_at: row.requested_at || null,
    started_at: row.started_at || null,
    finished_at: row.finished_at || null,
    error_msg: row.error_msg || null,
    attempts: Number.isFinite(row.attempts) ? row.attempts : 0
  };
}

/** 그 노선-월의 D1 수집 시각과 신선도(오늘 KST 에 이미 확인했는지). */
async function freshness(db, origin, destination, month) {
  return routeMonthFreshness(db, PROGRAM, origin, destination, month);
}

/**
 * 응답의 queue 필드 — 호환용 정책 값만 돌려준다(D1 질의 없음).
 * 2026-12-13: pending·processing·24시간 요청 수 COUNT 3개를 뺐다. 프론트(air/assets/app.js)와
 * 워커 모두 이 숫자를 쓰지 않는데, 상태 폴링(20초 간격)마다 대기 행 전체와 24시간 요청 행을 읽었다.
 * 큐 현황은 워커 전용 GET /api/air/refresh-queue 의 counts 로 본다.
 */
const QUEUE_POLICY = Object.freeze({
  daily_limit: null,
  requester_limit: RATE_LIMIT,
  fresh_policy: FRESH_POLICY
});

function queueSummary() {
  return { ...QUEUE_POLICY };
}

const ACTIVE_STATUSES = new Set(['pending', 'processing']);

/** 같은 노선-월의 가장 최근 요청 1건(상태 무관). */
async function latestRequest(db, origin, destination, month) {
  return db
    .prepare(
      `SELECT * FROM air_refresh_queue
        WHERE origin = ? AND destination = ? AND month = ?
        ORDER BY id DESC LIMIT 1`
    )
    .bind(origin, destination, month)
    .first();
}

async function activeRequest(db, origin, destination, month) {
  return db
    .prepare(
      `SELECT * FROM air_refresh_queue
        WHERE origin = ? AND destination = ? AND month = ?
          AND status IN ('pending', 'processing')
        ORDER BY id DESC LIMIT 1`
    )
    .bind(origin, destination, month)
    .first();
}

function readScope(source) {
  const origin = iata(source.origin);
  const destination = iata(source.destination);
  const month = isoMonth(source.month);
  if (!origin) return { error: 'invalid_origin' };
  if (!destination) return { error: 'invalid_destination' };
  if (!month) return { error: 'invalid_month' };
  const todayMonth = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 7);
  if (month < todayMonth) return { error: 'past_month_not_allowed' };
  if (origin === destination) return { error: 'same_origin_destination' };
  if (EXCLUDED_AIRPORTS.has(origin) || EXCLUDED_AIRPORTS.has(destination)) {
    return { error: 'excluded_route' };
  }
  return { origin, destination, month };
}

export async function onRequestPost({ request, env }) {
  const db = env.AIR_DB;
  if (!db) return json({ ok: false, error: 'database_unavailable' }, 503);

  let body;
  try {
    body = await request.json();
  } catch (err) {
    return json({ ok: false, error: 'invalid_json' }, 400);
  }

  const scope = readScope(body || {});
  if (scope.error) return json({ ok: false, error: scope.error }, 400);
  const { origin, destination, month } = scope;

  try {
    const fresh = await freshness(db, origin, destination, month);

    // 1) 최근 12시간 안에 이미 조회됨 — 큐에 넣지 않고 최근 결과를 그대로 보여 준다.
    if (fresh.fresh) {
      const current = await activeRequest(db, origin, destination, month);
      return json({
        ok: true,
        status: 'fresh_enough',
        item: itemOf(current),
        fresh,
        queue: queueSummary(),
        fresh_policy: FRESH_POLICY,
        fresh_hours: null
      });
    }

    // 2) 이미 대기/처리 중 — 중복 적재하지 않는다.
    const active = await activeRequest(db, origin, destination, month);
    if (active) {
      return json({
        ok: true,
        status: 'deduped',
        item: itemOf(active),
        fresh,
        queue: queueSummary(),
        fresh_policy: FRESH_POLICY,
        fresh_hours: null
      });
    }

    // 3) 최근 실패 — 같은 실패를 반복하지 않도록 잠시 쉰다.
    const latest = await latestRequest(db, origin, destination, month);
    const failedAt = latest && latest.status === 'failed' ? isoToMs(latest.finished_at || latest.requested_at) : null;
    if (failedAt !== null && Date.now() - failedAt < FAILED_COOLDOWN_MINUTES * 60 * 1000) {
      const retryAfter = Math.max(
        1,
        Math.ceil((FAILED_COOLDOWN_MINUTES * 60 * 1000 - (Date.now() - failedAt)) / 1000)
      );
      return json({
        ok: true,
        status: 'failed_cooldown',
        item: itemOf(latest),
        fresh,
        queue: queueSummary(),
        retry_after_seconds: retryAfter,
        fresh_policy: FRESH_POLICY,
        fresh_hours: null
      });
    }

    // 4) 등록 — 한도 판정과 적재를 **한 문장짜리 원자적 INSERT … SELECT** 로 처리한다.
    //    당일(KST) 이미 조회된 노선-월·중복·실패 직후 요청은 위 1)~3)에서 끝나므로 여기 오지 않는다.
    //    같은 방문자가 동시에 여러 노선을 요청해도 한도 조건과 INSERT 사이에 끼어들 틈이 없다.
    //    부분 유니크 인덱스가 동시 요청의 중복도 막는다.
    const requester = await requesterId(request);
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const since10 = sinceIso(RATE_WINDOW_10M_MINUTES, now);
    const since24 = sinceIso(RATE_WINDOW_24H_MINUTES, now);
    // anon(IP 헤더 없는 로컬·프리뷰)과 관리자 토큰 요청은 상한을 건너뛴다(fail-closed).
    const bypass = requester === 'anon' || isAdminRequest(request, env);

    let inserted = { changes: 0, id: null };
    let limited = null;
    try {
      // 한도에 여유가 보이는데 적재가 막힌 경우(창 경계의 동시 요청)에만 한 번 다시 시도한다.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        inserted = await insertRequest(db, { origin, destination, month, requester, nowIso, since10, since24, bypass });
        if (inserted.changes > 0 || bypass) break;
        limited = limitState(await requesterUsage(db, requester, now), now);
        if (limited) break;
      }
    } catch (err) {
      if (String(err).toUpperCase().includes('UNIQUE')) {
        const current = await activeRequest(db, origin, destination, month);
        return json({
          ok: true,
          status: 'deduped',
          item: itemOf(current),
          fresh,
          queue: queueSummary(),
          fresh_policy: FRESH_POLICY,
          fresh_hours: null
        });
      }
      throw err;
    }

    if (inserted.changes === 0) {
      // 적재 0건 = 한도 초과. limitState 가 null 인 경우(창 경계)는 1초 뒤 다시 시도하게 안내한다.
      return rateLimitedResponse(limited || { window: '10m', retry_after_seconds: 1 }, fresh);
    }

    const saved = inserted.id
      ? await db.prepare(`SELECT * FROM air_refresh_queue WHERE id = ?`).bind(inserted.id).first()
      : await activeRequest(db, origin, destination, month);

    return json({
      ok: true,
      status: 'queued',
      item: itemOf(saved),
      fresh,
      queue: queueSummary(),
      fresh_policy: FRESH_POLICY,
      fresh_hours: null
    });
  } catch (err) {
    return json({ ok: false, error: 'queue_unavailable', detail: String(err).slice(0, 200) }, 500);
  }
}

export async function onRequestGet({ request, env }) {
  const db = env.AIR_DB;
  if (!db) return json({ ok: false, error: 'database_unavailable' }, 503);

  const url = new URL(request.url);
  const scope = readScope({
    origin: url.searchParams.get('origin'),
    destination: url.searchParams.get('destination'),
    month: url.searchParams.get('month')
  });
  if (scope.error) return json({ ok: false, error: scope.error }, 400);
  const { origin, destination, month } = scope;

  try {
    // 대기·처리 중이면 신선도를 다시 재지 않는다 — 워커가 인출할 때 같은 12시간 규칙으로 판정하고,
    // 프론트는 done 이 되면 fresh.collected_at 으로 표시를 갱신한다(폴링마다 신선도 질의 3개 절약).
    const latest = await latestRequest(db, origin, destination, month);
    const active = Boolean(latest && ACTIVE_STATUSES.has(latest.status));
    const fresh = active ? null : await freshness(db, origin, destination, month);

    return json({
      ok: true,
      status: latest ? latest.status : 'none',
      item: itemOf(latest),
      fresh,
      queue: queueSummary(),
      fresh_policy: FRESH_POLICY,
      fresh_hours: null
    });
  } catch (err) {
    return json({ ok: false, error: 'queue_unavailable', detail: String(err).slice(0, 200) }, 500);
  }
}

export const onRequest = routeHandler({ get: onRequestGet, post: onRequestPost });
