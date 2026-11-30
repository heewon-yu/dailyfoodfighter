/**
 * 마일지도 (MILEMAP · /air/) — 수집 워커 상태 보고·조회
 *
 * 집 아이맥의 웹 재조회 큐 워커(scripts/live_dom_collector/queue_worker.py)가
 * 403·429·캡차·UI 검증 실패 따위로 **멈출 때** 마지막 사유와 시각을 여기에 남긴다.
 * 밖에서는 토큰 없이 GET 한 번으로 "지금 워커가 왜 멈췄는지"를 볼 수 있다.
 *
 * GET  /api/air/worker-status            (공개 — 토큰 없음)
 *   응답: { ok:true, worker:"queue_worker", state:"running|stopped|unknown",
 *           reason, detail, stopped_at, resumed_at, reported_at, pending, processing,
 *           stale_seconds, message }
 *   아직 한 번도 보고가 없으면 state:"unknown" 이다(토큰 없이 조회만 하므로 남의 상태는
 *   볼 수 있지만, 개인정보·토큰은 저장·노출하지 않는다 — 사유·시각·대기 수뿐이다).
 *
 * POST /api/air/worker-status           (Authorization: Bearer $AIR_INGEST_TOKEN)
 *   body: { worker?:"queue_worker", state:"stopped"|"running", reason?:"…", detail?:"…",
 *           stopped_at?:"2026-11-30T16:54:33+09:00", pending?:23, processing?:0, protocol?:1 }
 *   응답: { ok:true, worker:{…} } / 400 invalid_* / 401 / 403 / 503
 *
 * 규칙
 *   · AIR_INGEST_TOKEN 이 없으면 503 — refresh-queue.js 와 같은 규칙(fail-closed)이다.
 *     토큰 비교도 같은 방식(길이 무관 전 바이트 비교)을 쓴다.
 *   · 저장·노출 전에 reason·detail 을 정리한다: 제어문자 제거, 길이 제한,
 *     Bearer·token·password 류 값과 32자 이상 토큰 모양 문자열은 [redacted] 로 가린다.
 *   · 'running' 보고는 이전 멈춤 사유를 지우고 resumed_at 을 남긴다. 'stopped' 보고는
 *     stopped_at(없으면 현재 시각)과 사유를 남긴다.
 *   · GET 은 워커가 15분마다 보내는 heartbeat 도 함께 보므로, state:"running" 이어도
 *     stale_seconds 가 크고 pending 이 남아 있으면 "워커가 조용히 죽은 것"으로 읽을 수 있다.
 *
 * 스키마: 같은 폴더 schema.sql (테이블 air_worker_status).
 *   테이블이 아직 없으면(원격 D1 에 schema.sql 을 아직 적용하지 않은 경우) 이 함수가
 *   CREATE TABLE IF NOT EXISTS 로 한 번 만들어 준다 — 첫 보고부터 바로 동작한다.
 */

const WORKER = 'queue_worker';
const MAX_REASON = 120;
const MAX_DETAIL = 300;
const STATES = new Set(['stopped', 'running']);

const SCHEMA = `CREATE TABLE IF NOT EXISTS air_worker_status (
  worker       TEXT PRIMARY KEY,
  state        TEXT NOT NULL,
  reason       TEXT,
  detail       TEXT,
  stopped_at   TEXT,
  resumed_at   TEXT,
  pending      INTEGER,
  processing   INTEGER,
  protocol     INTEGER,
  reported_at  TEXT NOT NULL,
  updated_at   TEXT NOT NULL
)`;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

function bearer(request) {
  const header = request.headers.get('Authorization') || '';
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  return m ? m[1].trim() : null;
}

function authorized(request, env) {
  const expected = env.AIR_INGEST_TOKEN;
  if (!expected) return { response: json({ ok: false, error: 'ingest_token_not_configured' }, 503) };

  const provided = bearer(request);
  if (!provided) return { response: json({ ok: false, error: 'unauthorized' }, 401) };
  if (provided.length !== expected.length) return { response: json({ ok: false, error: 'forbidden' }, 403) };

  let mismatch = 0;
  for (let i = 0; i < expected.length; i += 1) {
    mismatch |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  if (mismatch !== 0) return { response: json({ ok: false, error: 'forbidden' }, 403) };
  return {};
}

/** 저장·노출 전 정리 — 제어문자 제거, 길이 제한, 토큰 모양 문자열 마스킹. */
export function sanitize(value, max) {
  let text = String(value === undefined || value === null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;
  text = text
    .replace(/(bearer)\s+\S+/gi, '$1 [redacted]')
    .replace(/((?:token|secret|password|passwd|api[_-]?key|authorization)\s*[=:]\s*)\S+/gi, '$1[redacted]')
    .replace(/[A-Za-z0-9+/_\-]{32,}/g, '[redacted]');
  return text.slice(0, max) || null;
}

function integer(value) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function isoOrNull(value) {
  if (!value) return null;
  const t = Date.parse(String(value));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

function workerOf(row) {
  if (!row) {
    return {
      worker: WORKER,
      state: 'unknown',
      reason: null,
      detail: null,
      stopped_at: null,
      resumed_at: null,
      pending: null,
      processing: null,
      reported_at: null,
      stale_seconds: null,
      message: '아직 워커 상태 보고가 없습니다.'
    };
  }
  const reportedMs = Date.parse(String(row.reported_at || ''));
  const staleSeconds = Number.isFinite(reportedMs)
    ? Math.max(0, Math.round((Date.now() - reportedMs) / 1000))
    : null;
  return {
    worker: row.worker || WORKER,
    state: row.state || 'unknown',
    reason: row.reason || null,
    detail: row.detail || null,
    stopped_at: row.stopped_at || null,
    resumed_at: row.resumed_at || null,
    pending: Number.isFinite(row.pending) ? row.pending : null,
    processing: Number.isFinite(row.processing) ? row.processing : null,
    reported_at: row.reported_at || null,
    stale_seconds: staleSeconds,
    message: messageOf(row)
  };
}

function messageOf(row) {
  const at = kstText(row.stopped_at || row.reported_at);
  const queue = Number.isFinite(row.pending) ? ` (대기 ${row.pending}건)` : '';
  if (row.state === 'stopped') {
    return `웹큐 워커 정지: ${row.reason || '사유 미기록'}${at ? ` — ${at}` : ''}${queue}`;
  }
  if (row.state === 'running') {
    return `웹큐 워커 가동 중 — 마지막 보고 ${kstText(row.reported_at) || ''}${queue}`;
  }
  return '워커 상태 미보고';
}

/** ISO 시각 → 'YYYY-MM-DD HH:MM:SS KST'(휴대폰에서 바로 읽히게). */
function kstText(value) {
  const ms = Date.parse(String(value || ''));
  if (!Number.isFinite(ms)) return null;
  const kst = new Date(ms + 9 * 3600 * 1000).toISOString();
  return `${kst.slice(0, 10)} ${kst.slice(11, 19)} KST`;
}

/** 테이블이 없으면 한 번 만들어 다시 시도한다(원격 D1 에 schema.sql 미적용 대비). */
async function withTable(db, run) {
  try {
    return await run();
  } catch (err) {
    if (!/no such table/i.test(String(err))) throw err;
    await db.prepare(SCHEMA).run();
    return run();
  }
}

async function readRow(db) {
  return withTable(db, () =>
    db.prepare(`SELECT * FROM air_worker_status WHERE worker = ?`).bind(WORKER).first()
  );
}

export async function onRequestGet({ request, env }) {
  const db = env.AIR_DB;
  if (!db) return json({ ok: false, error: 'database_unavailable' }, 503);

  try {
    const row = await readRow(db);
    return json({ ok: true, ...workerOf(row) });
  } catch (err) {
    return json({ ok: false, error: 'status_unavailable', detail: String(err).slice(0, 200) }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  const db = env.AIR_DB;
  if (!db) return json({ ok: false, error: 'database_unavailable' }, 503);

  const auth = authorized(request, env);
  if (auth.response) return auth.response;

  let body;
  try {
    body = await request.json();
  } catch (err) {
    return json({ ok: false, error: 'invalid_json' }, 400);
  }
  if (!body || typeof body !== 'object') return json({ ok: false, error: 'invalid_body' }, 400);

  const state = String(body.state || '').trim().toLowerCase();
  if (!STATES.has(state)) return json({ ok: false, error: 'invalid_state' }, 400);

  const worker = WORKER; // 이 프로젝트에는 웹큐 워커 한 대뿐이다(다른 이름은 받지 않는다).
  const nowIso = new Date().toISOString();
  const reason = sanitize(body.reason, MAX_REASON);
  const detail = sanitize(body.detail, MAX_DETAIL);
  const pending = integer(body.pending);
  const processing = integer(body.processing);
  const protocol = integer(body.protocol);
  const stoppedAt = isoOrNull(body.stopped_at);

  try {
    const existing = await readRow(db);
    const row =
      state === 'stopped'
        ? {
            state,
            reason,
            detail,
            stopped_at: stoppedAt || nowIso,
            resumed_at: existing ? existing.resumed_at || null : null,
            pending: pending === null && existing ? existing.pending : pending,
            processing: processing === null && existing ? existing.processing : processing
          }
        : {
            state,
            reason: null,
            detail,
            stopped_at: null,
            resumed_at: nowIso,
            pending: pending === null && existing ? existing.pending : pending,
            processing: processing === null && existing ? existing.processing : processing
          };

    await withTable(db, () =>
      db
        .prepare(
          `INSERT INTO air_worker_status
             (worker, state, reason, detail, stopped_at, resumed_at, pending, processing,
              protocol, reported_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(worker) DO UPDATE SET
             state = excluded.state, reason = excluded.reason, detail = excluded.detail,
             stopped_at = excluded.stopped_at, resumed_at = excluded.resumed_at,
             pending = excluded.pending, processing = excluded.processing,
             protocol = excluded.protocol, reported_at = excluded.reported_at,
             updated_at = excluded.updated_at`
        )
        .bind(
          worker,
          row.state,
          row.reason,
          row.detail,
          row.stopped_at,
          row.resumed_at,
          row.pending,
          row.processing,
          protocol,
          nowIso,
          nowIso
        )
        .run()
    );

    const saved = await readRow(db);
    return json({ ok: true, ...workerOf(saved) });
  } catch (err) {
    return json({ ok: false, error: 'status_write_failed', detail: String(err).slice(0, 200) }, 500);
  }
}

export async function onRequest({ request, env }) {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') return onRequestGet({ request, env });
  if (method === 'POST') return onRequestPost({ request, env });
  return json({ ok: false, error: 'method_not_allowed' }, 405);
}
