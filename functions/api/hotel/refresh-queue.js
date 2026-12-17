import {
  MAX_RETRY,
  activeQueueCounts,
  adultsValue,
  authorized,
  ensureSchema,
  hotelCode,
  hotelKnown,
  isoMonth,
  itemOf,
  json,
  kstMonth,
  monthFreshness,
  monthWindowProblem,
  queueCounts
} from '../../_lib/hotel-calendar.js';
import { routeHandler } from '../../_shared/http.js';
import { sinceIso } from '../../_shared/time.js';

/**
 * 힐튼포숙지도 — 월별 달력 재조회 큐 워커용 엔드포인트 (집 아이맥 전용)
 *
 * GET /api/hotel/refresh-queue                     (Authorization: Bearer $HOTEL_INGEST_TOKEN || $AIR_INGEST_TOKEN)
 *   pending 중 가장 오래된 1건을 원자적으로 가져간다(status → processing).
 *   응답: { ok:true,
 *           item:{id, hotelCode, month, adults, status, retryCount, requestedAt, …} | null,
 *           fresh:{rows, collected_at, hours, fresh},   ← 12시간 안에 확인됐으면 수집 없이 done 보고
 *           counts:{pending, processing},
 *           stale_recovered }
 *
 * GET /api/hotel/refresh-queue?peek=1&limit=5      — 가져가지 않고 대기 목록만 본다(점검용).
 *   전체 24시간 집계가 필요한 인증 작업만 stats=24h 를 추가한다.
 *
 * POST /api/hotel/refresh-queue                    (같은 토큰)
 *   body: { id:12, status:"done"|"failed", reason?:"…", note?:"…" }
 *   응답: { ok:true, requeued:true|false, item:{…}, counts:{…} }
 *
 * 규칙 (마일지도 refresh-queue.js 와 동일)
 *   · 토큰은 `HOTEL_INGEST_TOKEN` 이 있으면 그것, 없으면 기존 `AIR_INGEST_TOKEN`.
 *     토큰이 설정되지 않았으면 503 — 무인증 큐 조작을 열지 않는다.
 *   · processing 인 채 30분이 지난 행은 pending 으로 되돌린다(워커가 죽어도 큐가 막히지 않게).
 *   · 인출 시 지난 달·오늘+24개월 초과·마스터에 없는 호텔은 조회 없이 done(사유 note).
 *   · 인출한 건이 이미 12시간 안에 확인된 상태면 워커는 브라우저를 열지 않고 done 보고한다.
 *   · failed 보고는 **최대 3회까지 맨 뒷순위로 재시도**한다(retry_count 증가, requested_at 갱신).
 *     3회를 다 쓰면 failed 로 끝난다. 실패 사유는 reason 컬럼에 남긴다.
 */

const STALE_PROCESSING_MINUTES = 30;
const CLAIM_ATTEMPTS = 3;
const REPORT_STATUSES = new Set(['done', 'failed']);

/** 30분 넘게 processing 인 행을 pending 으로 되돌린다(워커 중단 복구). */
async function recoverStale(db) {
  try {
    const result = await db
      .prepare(
        `UPDATE hotel_refresh_queue
            SET status = 'pending', started_at = NULL, updated_at = ?,
                reason = COALESCE(reason, 'STALE_PROCESSING_REQUEUED')
          WHERE status = 'processing' AND started_at IS NOT NULL AND started_at < ?`
      )
      .bind(new Date().toISOString(), sinceIso(STALE_PROCESSING_MINUTES))
      .run();
    return (result && result.meta && result.meta.changes) || 0;
  } catch (err) {
    return 0;
  }
}

/** 지난 달·너무 먼 달 pending 을 한 번에 done 처리한다(개별 인출 때도 한 번 더 검사한다). */
async function prunePendingQueue(db) {
  const nowIso = new Date().toISOString();
  const todayMonth = kstMonth();
  try {
    await db
      .prepare(
        `UPDATE hotel_refresh_queue
            SET status = 'done', finished_at = ?, updated_at = ?, reason = NULL, note = 'pruned_past_month'
          WHERE status = 'pending' AND month < ?`
      )
      .bind(nowIso, nowIso, todayMonth)
      .run();
  } catch (err) {
    /* 일괄 정리에 실패해도 개별 인출 검사가 처리한다 */
  }
}

async function finishWithoutCollect(db, row, note) {
  await db
    .prepare(
      `UPDATE hotel_refresh_queue
          SET status = 'done', finished_at = ?, updated_at = ?, reason = NULL, note = ?
        WHERE id = ? AND status = 'processing'`
    )
    .bind(new Date().toISOString(), new Date().toISOString(), String(note).slice(0, 300), row.id)
    .run();
}

export async function onRequestGet({ request, env }) {
  const db = env.HOTEL_DB;
  if (!db) return json({ ok: false, error: 'database_unavailable' }, 503);

  const auth = authorized(request, env);
  if (auth.response) return auth.response;

  const url = new URL(request.url);
  const peek = ['1', 'true', 'yes'].includes(String(url.searchParams.get('peek') || '').toLowerCase());
  const historicalStats = peek && url.searchParams.get('stats') === '24h';
  let limit = Number.parseInt(url.searchParams.get('limit'), 10);
  if (!Number.isFinite(limit) || limit < 1) limit = 5;
  if (limit > 50) limit = 50;

  try {
    await ensureSchema(db);

    if (peek) {
      const { results } = await db
        .prepare(
          `SELECT * FROM hotel_refresh_queue
            WHERE status = 'pending'
            ORDER BY requested_at ASC, id ASC
            LIMIT ?`
        )
        .bind(limit)
        .all();
      return json({
        ok: true,
        mode: 'peek',
        item: null,
        pending: (results || []).map(itemOf),
        counts: historicalStats ? await queueCounts(db) : await activeQueueCounts(db)
      });
    }

    const staleRecovered = await recoverStale(db);
    await prunePendingQueue(db);

    for (let attempt = 0; attempt < CLAIM_ATTEMPTS; attempt += 1) {
      const candidate = await db
        .prepare(
          `SELECT * FROM hotel_refresh_queue
            WHERE status = 'pending'
            ORDER BY requested_at ASC, id ASC
            LIMIT 1`
        )
        .first();

      if (!candidate) {
        return json({ ok: true, item: null, fresh: null, counts: await activeQueueCounts(db),
                      stale_recovered: staleRecovered });
      }

      const nowIso = new Date().toISOString();
      const claimed = await db
        .prepare(
          `UPDATE hotel_refresh_queue
              SET status = 'processing', started_at = ?, updated_at = ?, reason = NULL
            WHERE id = ? AND status = 'pending'`
        )
        .bind(nowIso, nowIso, candidate.id)
        .run();

      const changes = (claimed && claimed.meta && claimed.meta.changes) || 0;
      if (!changes) continue; // 다른 워커가 먼저 가져갔다 — 다음 후보로.

      const row = await db.prepare(`SELECT * FROM hotel_refresh_queue WHERE id = ?`).bind(candidate.id).first();

      const code = hotelCode(row.hotel_code);
      const month = isoMonth(row.month);
      const adults = adultsValue(row.adults, 2);
      if (!code || !month) {
        await finishWithoutCollect(db, row, 'pruned_invalid_scope');
        continue;
      }
      const windowProblem = monthWindowProblem(month);
      if (windowProblem) {
        await finishWithoutCollect(db, row, `pruned_${windowProblem}`);
        continue;
      }
      const known = await hotelKnown(db, code);
      if (!known.known) {
        await finishWithoutCollect(db, row, 'pruned_unknown_hotel');
        continue;
      }

      const fresh = await monthFreshness(db, code, month, adults);
      if (fresh && fresh.fresh === true) {
        await finishWithoutCollect(db, row, `skipped_fresh_server collected_at=${fresh.collected_at || ''}`);
        continue;
      }

      return json({ ok: true, item: itemOf(row), fresh, counts: await activeQueueCounts(db),
                    stale_recovered: staleRecovered });
    }

    return json({ ok: true, item: null, fresh: null, counts: await activeQueueCounts(db),
                  stale_recovered: staleRecovered });
  } catch (err) {
    const detail = String(err);
    const quota = /D1_DAILY_(READ|WRITE)_LIMIT/i.test(detail) ||
      (/D1/i.test(detail) && /daily/i.test(detail) &&
       /row[s _-]*(?:read|writ)/i.test(detail) && /limit|quota|exceed/i.test(detail));
    if (quota) {
      const now = Date.now();
      const reset = (Math.floor(now / 86400000) + 1) * 86400000;
      const retry = Math.max(1, Math.ceil((reset - now) / 1000));
      return json({ ok: false, error: 'd1_daily_quota', retry_at: new Date(reset).toISOString() },
        503, 'no-store', { 'Retry-After': String(retry) });
    }
    return json({ ok: false, error: 'queue_unavailable', detail: detail.slice(0, 200) }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  const db = env.HOTEL_DB;
  if (!db) return json({ ok: false, error: 'database_unavailable' }, 503);

  const auth = authorized(request, env);
  if (auth.response) return auth.response;

  let body;
  try {
    body = await request.json();
  } catch (err) {
    return json({ ok: false, error: 'invalid_json' }, 400);
  }

  const id = Number.parseInt(body && body.id, 10);
  if (!Number.isFinite(id) || id < 1) return json({ ok: false, error: 'invalid_id' }, 400);

  const status = String((body && body.status) || '').trim().toLowerCase();
  if (!REPORT_STATUSES.has(status)) return json({ ok: false, error: 'invalid_status' }, 400);

  const reason = String((body && (body.reason || body.error_msg)) || '').slice(0, 300) || null;
  const note = String((body && body.note) || '').slice(0, 300) || null;
  const nowIso = new Date().toISOString();

  try {
    await ensureSchema(db);

    const row = await db.prepare(`SELECT * FROM hotel_refresh_queue WHERE id = ?`).bind(id).first();
    if (!row) return json({ ok: false, error: 'not_found' }, 404);
    if (row.status !== 'processing') {
      return json({ ok: false, error: 'not_processing', item: itemOf(row) }, 409);
    }

    if (status === 'failed') {
      const attempts = Number.isFinite(row.retry_count) ? row.retry_count : 0;
      const duplicate = await db
        .prepare(
          `SELECT id FROM hotel_refresh_queue
            WHERE hotel_code = ? AND month = ? AND adults = ?
              AND id != ? AND status IN ('pending', 'processing')
            LIMIT 1`
        )
        .bind(row.hotel_code, row.month, row.adults, id)
        .first();

      if (attempts < MAX_RETRY && !duplicate) {
        await db
          .prepare(
            `UPDATE hotel_refresh_queue
                SET status = 'pending', retry_count = retry_count + 1,
                    requested_at = ?, started_at = NULL, finished_at = NULL,
                    updated_at = ?, reason = ?, note = ?
              WHERE id = ? AND status = 'processing'`
          )
          .bind(nowIso, nowIso, reason,
                (note ? `${note} ` : '') + `(auto_retry #${attempts + 1})`, id)
          .run();
        const saved = await db.prepare(`SELECT * FROM hotel_refresh_queue WHERE id = ?`).bind(id).first();
        return json({ ok: true, requeued: true, item: itemOf(saved), counts: await activeQueueCounts(db) });
      }
    }

    await db
      .prepare(
        `UPDATE hotel_refresh_queue
            SET status = ?, finished_at = ?, updated_at = ?, reason = ?, note = ?
          WHERE id = ? AND status = 'processing'`
      )
      .bind(status, nowIso, nowIso, reason, note, id)
      .run();

    const saved = await db.prepare(`SELECT * FROM hotel_refresh_queue WHERE id = ?`).bind(id).first();
    return json({ ok: true, requeued: false, item: itemOf(saved), counts: await activeQueueCounts(db) });
  } catch (err) {
    return json({ ok: false, error: 'report_failed', detail: String(err).slice(0, 200) }, 500);
  }
}

export const onRequest = routeHandler({ get: onRequestGet, post: onRequestPost });
