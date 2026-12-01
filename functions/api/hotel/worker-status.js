import { authorized, ensureSchema, json, queueCounts } from '../../_lib/hotel-calendar.js';

/**
 * 힐튼포숙지도 — 월별 달력 워커 상태 보고·조회
 *
 * 집 아이맥의 힐튼 웹큐 워커(hotel/scripts/hilton_queue_worker.py)가 멈출 때·가동 중일 때
 * 마지막 상태를 남긴다. 마일지도의 `/api/air/worker-status` 와 같은 모양이라 밖에서
 * `curl https://dailyfoodfighter.com/api/hotel/worker-status` 한 번으로 확인할 수 있다.
 *
 * GET  /api/hotel/worker-status          (공개 — 토큰 없음)
 *   응답: { ok:true, worker:"hilton_queue_worker", state:"running|stopped|unknown",
 *           reason, detail, stopped_at, resumed_at, reported_at, stale_seconds,
 *           pending, processing, message }
 *
 * POST /api/hotel/worker-status          (Bearer $HOTEL_INGEST_TOKEN || $AIR_INGEST_TOKEN)
 *   body: { state:"running"|"stopped", reason?, detail?,
 *           stopped_at?, pending?, processing?, protocol? }
 *
 * 규칙
 *   · 사유·상세는 저장·노출 전에 정리한다(제어문자 제거, 길이 제한, 토큰 모양 가리기).
 *   · 'running' 보고는 이전 멈춤 사유를 지우고 resumed_at 을 남긴다.
 *   · 테이블은 ensureSchema 가 CREATE TABLE IF NOT EXISTS 로 준비한다.
 */

const WORKER = 'hilton_queue_worker';
const STATES = new Set(['stopped', 'running']);
const STALE_SECONDS = 1800;

function clean(value, limit) {
  return String(value || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/(bearer\s+)[A-Za-z0-9._\-]{6,}/gi, '$1***')
    .replace(/((?:token|secret|password|authorization)["']?\s*[:=]\s*["']?)[^\s"',;]{6,}/gi, '$1***')
    .replace(/\b[A-Za-z0-9_\-]{32,}\b/g, '***')
    .trim()
    .slice(0, limit || 200);
}

export async function onRequestGet({ request, env }) {
  const db = env.HOTEL_DB;
  if (!db) return json({ ok: false, error: 'database_unavailable' }, 503);

  try {
    await ensureSchema(db);
    const row = await db
      .prepare(`SELECT * FROM hotel_worker_status WHERE worker = ?`)
      .bind(WORKER)
      .first();
    const counts = await queueCounts(db);

    if (!row) {
      return json({
        ok: true, worker: WORKER, state: 'unknown',
        message: '힐튼 웹큐 워커가 아직 상태를 보고하지 않았습니다.',
        pending: counts.pending, processing: counts.processing
      });
    }

    const reported = Date.parse(String(row.reported_at));
    const stale = Number.isFinite(reported) ? Math.max(0, Math.round((Date.now() - reported) / 1000)) : null;
    const state = STATES.has(row.state) ? row.state : 'unknown';
    const label = state === 'running' ? '가동 중' : state === 'stopped' ? '멈춤' : '알 수 없음';
    return json({
      ok: true,
      worker: WORKER,
      state,
      reason: row.reason || null,
      detail: row.detail || null,
      stopped_at: row.stopped_at || null,
      resumed_at: row.resumed_at || null,
      reported_at: row.reported_at,
      stale_seconds: stale,
      pending: counts.pending,
      processing: counts.processing,
      message: `힐튼 웹큐 워커 ${label}${row.reason ? ' — ' + row.reason : ''}` +
        ` (마지막 보고 ${String(row.reported_at || '').slice(0, 16).replace('T', ' ')} UTC · 대기 ${counts.pending}건)`
    });
  } catch (err) {
    return json({ ok: false, error: 'status_unavailable', detail: String(err).slice(0, 200) }, 500);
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

  const state = String((body && body.state) || '').trim().toLowerCase();
  if (!STATES.has(state)) return json({ ok: false, error: 'invalid_state' }, 400);

  const reason = clean(body && body.reason, 120) || null;
  const detail = clean(body && body.detail, 300) || null;
  const nowIso = new Date().toISOString();
  const stoppedAt = state === 'stopped'
    ? (body && body.stopped_at ? String(body.stopped_at).slice(0, 40) : nowIso)
    : null;
  const resumedAt = state === 'running' ? nowIso : null;
  const pending = Number.isFinite(body && body.pending) ? Math.max(0, body.pending) : null;
  const processing = Number.isFinite(body && body.processing) ? Math.max(0, body.processing) : null;
  const protocol = Number.isFinite(body && body.protocol) ? body.protocol : 1;

  try {
    await ensureSchema(db);
    await db
      .prepare(
        `INSERT INTO hotel_worker_status
           (worker, state, reason, detail, stopped_at, resumed_at, pending, processing,
            protocol, reported_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (worker) DO UPDATE SET
           state = excluded.state,
           reason = excluded.reason,
           detail = excluded.detail,
           stopped_at = CASE WHEN excluded.state = 'running' THEN NULL ELSE excluded.stopped_at END,
           resumed_at = CASE WHEN excluded.state = 'running' THEN excluded.resumed_at
                             ELSE hotel_worker_status.resumed_at END,
           pending = excluded.pending,
           processing = excluded.processing,
           protocol = excluded.protocol,
           reported_at = excluded.reported_at,
           updated_at = excluded.updated_at`
      )
      .bind(WORKER, state, reason, detail, stoppedAt, resumedAt, pending, processing,
            protocol, nowIso, nowIso)
      .run();

    return json({ ok: true, worker: WORKER, state, reported_at: nowIso });
  } catch (err) {
    return json({ ok: false, error: 'status_report_failed', detail: String(err).slice(0, 200) }, 500);
  }
}

export async function onRequest({ request, env }) {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') return onRequestGet({ request, env });
  if (method === 'POST') return onRequestPost({ request, env });
  return json({ ok: false, error: 'method_not_allowed' }, 405);
}
