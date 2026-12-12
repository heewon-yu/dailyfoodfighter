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
import { routeHandler } from '../../_shared/http.js';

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
 */

const FAILED_COOLDOWN_MINUTES = 30;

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

    // 4) 등록 — 요청자 해시는 추적용으로만 남긴다.
    const nowIso = new Date().toISOString();
    const requester = await requesterId(request);
    const note = force ? 'forced_by_operator' : null;
    let inserted;
    try {
      inserted = await db
        .prepare(
          `INSERT INTO hotel_refresh_queue
             (hotel_code, month, adults, status, retry_count, requested_at, updated_at, requester, note)
           VALUES (?, ?, ?, 'pending', 0, ?, ?, ?, ?)`
        )
        .bind(code, month, adults, nowIso, nowIso, requester, note)
        .run();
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

    const id = inserted && inserted.meta ? inserted.meta.last_row_id : null;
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
