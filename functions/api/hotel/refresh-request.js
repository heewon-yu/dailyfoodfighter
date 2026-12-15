import {
  FRESH_POLICY,
  activeQueueCounts,
  activeRequest,
  adultsValue,
  authorized,
  ensureSchema,
  hotelCode,
  hotelKnown,
  isoMonth,
  itemOf,
  json,
  latestRequest,
  monthFreshness,
  monthWindowProblem,
  requesterId
} from '../../_lib/hotel-calendar.js';
import { constantTimeEqual, bearerToken } from '../../_shared/auth.js';
import { routeHandler } from '../../_shared/http.js';
import { isoToMs, sinceIso } from '../../_shared/time.js';

/**
 * 힐튼포숙지도 — 월별 달력 재조회 요청 큐 (요청 등록 / 상태 조회)
 *
 * POST /api/hotel/refresh-request      (공개 — 로그인 없이 호출)
 *   body: { hotelCode:"SELCICI", month:"2027-01", adults:2 }
 *   응답: { ok:true, status:"queued" | "deduped" | "fresh_enough" | "failed_cooldown",
 *           item:{id, hotelCode, month, adults, status, requestedAt, …} | null,
 *           fresh:{rows, collected_at, hours, fresh, fresh_policy, fresh_hours},
 *           queue:{pending, processing},
 *           retry_after_seconds? }
 *
 * GET /api/hotel/refresh-request?hotelCode=SELCICI&month=2027-01&adults=2   (공개)
 *   프론트 상태 조회: 해당 요청이 없으면 "none". requestId 로 자신의 요청을
 *   지정하면 기본키로 찾고, statusOnly=1 이거나 처리 중에는 신선도 계산을 생략한다.
 *
 * 재조회 기준 (rolling 12시간)
 *   · 그 호텔-월의 관측(observed_at) 또는 성공한 조회(finished_at)가 12시간 안이면 큐에 넣지 않고
 *     "fresh_enough" 로 끝난다(화면은 저장된 달력을 그대로 보여 준다).
 *   · 같은 호텔-월의 pending/processing 이 있으면 새로 넣지 않는다(deduped).
 *     부분 유니크 인덱스(idx_hotel_refresh_queue_active)가 동시 요청도 막는다.
 *   · 최근 30분 안에 실패한 요청이 있으면 failed_cooldown 으로 잠시 쉰다.
 *
 * 검증 (400)
 *   invalid_hotel_code · invalid_month · invalid_adults · **unknown_hotel**
 *   past_month_not_allowed · month_too_far(오늘+24개월 초과)
 * D1 바인딩(HOTEL_DB)이 없으면 503 database_unavailable.
 *
 * 운영자 강제 재수집 (2026-12-02 추가)
 *   12시간 신선도에 걸려 `fresh_enough` 로 막히는 경우가 있다. 잘못된 값이 들어간 호텔·월은
 *   바로 다시 받아야 하므로, **수집 토큰**(Authorization: Bearer)을 함께 주고 body 에
 *   `force: true` 를 넣으면 신선도 패스를 건너뛰고 큐에 넣는다(대기·처리 중이면 그대로 deduped).
 *   public 경로는 그대로다 — 토큰 없는 강제 요청은 무시된다.
 *
 * 방문자 레이트 리밋 (2026-12-15 — /air/ 와 같은 수준)
 *   · 마지막 단계(4)의 적재를 **한 문장짜리 원자적 INSERT … SELECT** 로 바꿔, 한도 판정과 적재가
 *     같은 SQL 안에서 끝난다. 같은 방문자가 동시에 서로 다른 호텔·월을 요청해도 상한을 넘지 못한다.
 *   · 세는 대상은 **새 행을 만든 요청뿐**이다. fresh_enough·deduped·failed_cooldown 은 1)~3)에서
 *     끝나 새 행이 없으므로 한도에 들어가지 않는다.
 *   · 상한: 10분 2건(per_10m) · 24시간 10건(per_24h). 적재된 행이 0건이면 HTTP 429 로
 *     { ok:false, status:"rate_limited", error:"requester_rate_limited", limit_window,
 *       retry_after_seconds, limits, queue, fresh, fresh_policy } 를 돌려준다(Retry-After 헤더 동봉).
 *   · 요청자 구분은 IP 원문을 저장하지 않고 해시 앞 12자(requesterId)만 쓴다. IP 헤더가 없는
 *     로컬·프리뷰(requester="anon")는 서로를 막지 않도록 상한을 적용하지 않는다.
 *   · 관리자(유희원 님) 예외: 헤더 `x-hotel-admin-token` 또는 `Authorization: Bearer` 값이
 *     HOTEL_ADMIN_TOKEN 과 같을 때만 상한을 건너뛴다(fail-closed, 별도 토큰 — 수집 토큰과 분리).
 *     URL 쿼리로는 받지 않는다(로그·리퍼러 노출).
 */

const FAILED_COOLDOWN_MINUTES = 30;

/** 방문자(요청자 해시)별 재조회 요청 상한 — /air/ refresh-request.js 와 같은 값(2026-12-15). */
const RATE_LIMIT = Object.freeze({ per_10m: 2, per_24h: 10 });
const RATE_WINDOW_10M_MINUTES = 10;
const RATE_WINDOW_24H_MINUTES = 24 * 60;
const ADMIN_TOKEN_HEADER = 'x-hotel-admin-token';

/** 관리자(유희원 님) 예외 — 토큰이 HOTEL_ADMIN_TOKEN 과 같을 때만 레이트 리밋을 건너뛴다. */
function isAdminRequest(request, env) {
  const expected = env && env.HOTEL_ADMIN_TOKEN ? String(env.HOTEL_ADMIN_TOKEN) : '';
  if (!expected) return false;
  const provided = String(request.headers.get(ADMIN_TOKEN_HEADER) || '').trim() || bearerToken(request);
  if (!provided) return false;
  return constantTimeEqual(provided, expected);
}

// 두 창 중 더 늦게 풀리는 시간을 안내한다(관리자 요청 등으로 상한을 넘은 이력도 처리).
async function limitState(db, requester, now) {
  const row = await db.prepare(
    `SELECT (SELECT requested_at FROM hotel_refresh_queue
               WHERE requester = ? ORDER BY requested_at DESC LIMIT 1 OFFSET ?) AS short_at,
            (SELECT requested_at FROM hotel_refresh_queue
               WHERE requester = ? ORDER BY requested_at DESC LIMIT 1 OFFSET ?) AS day_at`
  ).bind(requester, RATE_LIMIT.per_10m - 1, requester, RATE_LIMIT.per_24h - 1).first();
  let limit = null;
  for (const [window, at, minutes] of [
    ['10m', row?.short_at, RATE_WINDOW_10M_MINUTES],
    ['24h', row?.day_at, RATE_WINDOW_24H_MINUTES]
  ]) {
    const time = isoToMs(at);
    if (time === null) continue;
    const seconds = Math.ceil((time + minutes * 60000 - now) / 1000);
    if (seconds > (limit?.retry_after_seconds || 0)) limit = { window, retry_after_seconds: seconds };
  }
  return limit;
}

/**
 * 원자적 적재 — 한도 판정과 INSERT 를 한 문장으로 합친다(/air/ refresh-request.js 와 같은 방식).
 *  · bypass=1 : requester='anon'(IP 헤더 없는 로컬·프리뷰) 또는 관리자 토큰 — 상한 없음
 *  · bypass=0 : 같은 requester 의 10분 창 < 2 **그리고** 24시간 창 < 10 일 때만 적재
 *  · 반환     : 적재된 행 수(0 이면 한도 초과)
 */
async function insertRequest(db, { code, month, adults, requester, nowIso, since10, since24, bypass, note }) {
  const result = await db
    .prepare(
      `INSERT INTO hotel_refresh_queue
         (hotel_code, month, adults, status, retry_count, requested_at, updated_at, requester, note)
       SELECT ?, ?, ?, 'pending', 0, ?, ?, ?, ?
        WHERE ? = 1
           OR ((SELECT COUNT(*) FROM hotel_refresh_queue
                 WHERE requester = ? AND requested_at > ?) < ?
               AND (SELECT COUNT(*) FROM hotel_refresh_queue
                 WHERE requester = ? AND requested_at > ?) < ?)`
    )
    .bind(
      code, month, adults, nowIso, nowIso, requester, note,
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

function operatorRequest(request, env) {
  return !authorized(request, env).response;
}

function scopeOf(source) {
  const code = hotelCode(source && source.hotelCode);
  const month = isoMonth(source && source.month);
  const adultsRaw = source ? source.adults : undefined;
  const adults = adultsValue(adultsRaw, 2);
  if (!code) return { error: 'invalid_hotel_code' };
  if (!month) return { error: 'invalid_month' };
  if (adultsRaw !== undefined && adultsRaw !== null && String(adultsRaw).trim() !== ''
      && String(adults) !== String(adultsRaw).trim()) {
    return { error: 'invalid_adults' };
  }
  return { code, month, adults };
}

function failedCooldown(item) {
  const finished = item && item.status === 'failed' ? Date.parse(String(item.finished_at || item.requested_at)) : NaN;
  if (!Number.isFinite(finished)) return null;
  const elapsed = Date.now() - finished;
  if (elapsed >= FAILED_COOLDOWN_MINUTES * 60 * 1000) return null;
  return Math.max(1, Math.ceil((FAILED_COOLDOWN_MINUTES * 60 * 1000 - elapsed) / 1000));
}

export async function onRequestPost({ request, env }) {
  const db = env.HOTEL_DB;
  if (!db) return json({ ok: false, error: 'database_unavailable' }, 503);

  let body;
  try {
    body = await request.json();
  } catch (err) {
    return json({ ok: false, error: 'invalid_json' }, 400);
  }

  const scope = scopeOf(body);
  if (scope.error) return json({ ok: false, error: scope.error }, 400);
  const { code, month, adults } = scope;

  const windowProblem = monthWindowProblem(month);
  if (windowProblem) return json({ ok: false, error: windowProblem }, 400);

  try {
    await ensureSchema(db);

    const known = await hotelKnown(db, code);
    if (!known.known) return json({ ok: false, error: 'unknown_hotel' }, 400);

    const fresh = await monthFreshness(db, code, month, adults);

    // 1) 12시간 안에 이미 확인됨 — 큐에 넣지 않는다(운영자 force 만 예외).
    const force = Boolean(body && (body.force === true || body.force === 1))
      && operatorRequest(request, env);
    if (fresh.fresh && !force) {
      const current = await activeRequest(db, code, month, adults);
      return json({
        ok: true, status: 'fresh_enough', item: itemOf(current), fresh,
        queue: await activeQueueCounts(db), fresh_policy: FRESH_POLICY
      });
    }

    // 2) 이미 대기/처리 중 — 중복 적재하지 않는다.
    const active = await activeRequest(db, code, month, adults);
    if (active) {
      return json({
        ok: true, status: 'deduped', item: itemOf(active), fresh,
        queue: await activeQueueCounts(db), fresh_policy: FRESH_POLICY
      });
    }

    // 3) 최근 실패 — 같은 403/캡차를 반복 요청하지 않도록 30분 쉰다.
    const latest = await latestRequest(db, code, month, adults);
    const retryAfter = failedCooldown(latest);
    if (retryAfter !== null) {
      return json({
        ok: true, status: 'failed_cooldown', item: itemOf(latest), fresh,
        queue: await activeQueueCounts(db), retry_after_seconds: retryAfter,
        fresh_policy: FRESH_POLICY
      });
    }

    // 4) 등록 — 한도 판정과 적재를 **한 문장짜리 원자적 INSERT … SELECT** 로 처리한다(2026-12-15).
    //    fresh_enough·deduped·failed_cooldown 은 위 1)~3)에서 끝나므로 여기 오지 않는다.
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const since10 = sinceIso(RATE_WINDOW_10M_MINUTES, now);
    const since24 = sinceIso(RATE_WINDOW_24H_MINUTES, now);
    const requester = await requesterId(request);
    // anon(IP 헤더 없는 로컬·프리뷰)과 관리자 토큰 요청은 상한을 건너뛴다(fail-closed).
    const bypass = requester === 'anon' || isAdminRequest(request, env);
    const note = force ? 'forced_by_operator' : null;

    let inserted = { changes: 0, id: null };
    let limited = null;
    try {
      // 한도에 여유가 보이는데 적재가 막힌 경우(창 경계의 동시 요청)에만 한 번 다시 시도한다.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        inserted = await insertRequest(db, { code, month, adults, requester, nowIso, since10, since24, bypass, note });
        if (inserted.changes > 0 || bypass) break;
        // 같은 호텔·월의 경쟁 요청이 마지막 자리를 차지했다면 429 대신 접수 상태를 돌려준다.
        const current = await activeRequest(db, code, month, adults);
        if (current) {
          return json({
            ok: true, status: 'deduped', item: itemOf(current), fresh,
            queue: await activeQueueCounts(db), fresh_policy: FRESH_POLICY
          });
        }
        limited = await limitState(db, requester, now);
        if (limited) break;
      }
    } catch (err) {
      if (String(err).toUpperCase().includes('UNIQUE')) {
        const current = await activeRequest(db, code, month, adults);
        return json({
          ok: true, status: 'deduped', item: itemOf(current), fresh,
          queue: await activeQueueCounts(db), fresh_policy: FRESH_POLICY
        });
      }
      throw err;
    }

    if (inserted.changes === 0) {
      // 적재 0건 = 한도 초과. 창 경계(limitState null)면 1초 뒤 다시 시도하게 안내한다.
      const limit = limited || { window: '10m', retry_after_seconds: 1 };
      return json(
        {
          ok: false,
          status: 'rate_limited',
          error: 'requester_rate_limited',
          limit_window: limit.window,
          retry_after_seconds: limit.retry_after_seconds,
          limits: { ...RATE_LIMIT },
          queue: await activeQueueCounts(db),
          fresh,
          fresh_policy: FRESH_POLICY
        },
        429,
        'no-store',
        { 'Retry-After': String(limit.retry_after_seconds) }
      );
    }

    const id = inserted.id;
    const saved = id ? await db.prepare(`SELECT * FROM hotel_refresh_queue WHERE id = ?`).bind(id).first() : null;

    return json({
      ok: true, status: force ? 'queued_force' : 'queued', item: itemOf(saved), fresh,
      queue: await activeQueueCounts(db), fresh_policy: FRESH_POLICY
    });
  } catch (err) {
    return json({ ok: false, error: 'queue_unavailable', detail: String(err).slice(0, 200) }, 500);
  }
}

export async function onRequestGet({ request, env }) {
  const db = env.HOTEL_DB;
  if (!db) return json({ ok: false, error: 'database_unavailable' }, 503);

  const url = new URL(request.url);
  const scope = scopeOf({
    hotelCode: url.searchParams.get('hotelCode'),
    month: url.searchParams.get('month'),
    adults: url.searchParams.get('adults')
  });
  if (scope.error) return json({ ok: false, error: scope.error }, 400);
  const { code, month, adults } = scope;

  try {
    await ensureSchema(db);
    const idText = url.searchParams.get('requestId') || '';
    const requestId = /^\d+$/.test(idText) ? Number(idText) : 0;
    const specified = Number.isSafeInteger(requestId) && requestId > 0
      ? await db.prepare(`SELECT * FROM hotel_refresh_queue
          WHERE id = ? AND hotel_code = ? AND month = ? AND adults = ?`)
          .bind(requestId, code, month, adults).first()
      : null;
    const item = specified || await activeRequest(db, code, month, adults)
      || await latestRequest(db, code, month, adults);
    const status = item?.status || 'none';
    const statusOnly = url.searchParams.get('statusOnly') === '1';
    const fresh = statusOnly || status === 'pending' || status === 'processing'
      ? null : await monthFreshness(db, code, month, adults);
    return json({ ok: true, status, item: itemOf(item), fresh, fresh_policy: FRESH_POLICY });
  } catch (err) {
    return json({ ok: false, error: 'queue_unavailable', detail: String(err).slice(0, 200) }, 500);
  }
}

export const onRequest = routeHandler({ get: onRequestGet, post: onRequestPost });
