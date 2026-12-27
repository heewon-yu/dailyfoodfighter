import { routeMonthFreshness } from '../../_lib/air-refresh-freshness.js';
import { authorizeBearer } from '../../_shared/auth.js';
import { json, routeHandler } from '../../_shared/http.js';
import { isoToMs, sinceIso } from '../../_shared/time.js';

/**
 * 마일지도 (/air/) — 재조회 큐 워커용 엔드포인트 (집 PC 전용)
 *
 * GET /api/air/refresh-queue            (Authorization: Bearer $AIR_INGEST_TOKEN)
 *   pending 중 가장 오래된 1건을 원자적으로 가져간다(status → processing, attempts +1).
 *   응답: { ok:true,
 *           item:{id, origin, destination, month, requested_at, attempts} | null,
 *           fresh:{rows, collected_at, hours, fresh},   ← 이미 최신이면 수집 없이 done 보고
 *           counts:{pending, processing},   ← done_24h·failed_24h 는 peek 에서만
 *           stale_recovered }
 *
 * GET /api/air/refresh-queue?peek=1&limit=5
 *   가져가지 않고 대기 목록만 본다(점검·모니터링용). counts 에 done_24h·failed_24h 도 담는다.
 *
 * POST /api/air/refresh-queue           (Authorization: Bearer $AIR_INGEST_TOKEN)
 *   body: { id:12, status:"done"|"failed", error_msg?:"…", collected_at?:"…", note?:"…" }
 *   워커가 수집·D1 업서트를 마친 뒤 결과를 보고한다.
 *   응답: { ok:true, item:{…} } / 404 not_found / 409 not_processing
 *
 * 규칙
 *   · AIR_INGEST_TOKEN(Pages 시크릿)이 없으면 503 — 무인증 큐 조작을 열지 않는다.
 *   · processing 인 채 STALE_PROCESSING_MINUTES(30분)를 넘긴 행은 다시 pending 으로 돌린다
 *     (워커가 꺼지거나 크롤 도중 죽었을 때 큐가 막히지 않도록). 회수 사유는 error_msg 에 남긴다.
 *   · 토큰 비교는 길이와 무관하게 전체 바이트를 비교한다(조기 종료 없음).
 *
 * 인출 순서 (claim · peek 공통, 2026-12-09)
 *   1) 30분 이상 대기한 요청이 먼저 — 기아(starvation) 방지.
 *      정렬 기준 시각(`COALESCE(started_at, requested_at)`)이 (지금 − 30분) 이하이면 0, 아니면 1.
 *      두 열 모두 `toISOString()`(UTC·Z)으로 저장되므로(등록·자동 재큐 모두) 같은 폭의 문자열 비교가 곧 시간 비교다.
 *   2) 그다음 일등석을 실제로 운영하는 노선 — LAX·ORD·LHR·CDG·BOS(양방향).
 *      2026-12-09 스냅숏(a18592173ef9c99e, 78개 파일)에서 cabin='first' & status='available'
 *      행이 있는 방향이 이 5개 목적지(양방향 9개 방향)뿐이고 나머지는 일등석이 전부 unknown 이다.
 *   3) 같은 그룹 안에서는 오래된 요청 순(FIFO) — 정렬 기준 시각 ASC, id ASC.
 *
 * 정렬 기준 시각을 `COALESCE(started_at, requested_at)` 로 두는 이유 (2026-12-15 리뷰 반영)
 *   · `requested_at` 은 최초 접수 시각이다. 방문자 레이트 리밋(10분 2건·24시간 10건)이 이 값을
 *     기준으로 건수를 세므로, 재시도나 stale 복구가 이 값을 지금으로 덮어쓰면 같은 요청이 두 번
 *     세어지거나 창이 밀려 한도가 늦게 풀린다. 그래서 어느 경로에서도 덮어쓰지 않는다.
 *   · 재시도한 행이 곧바로 맨 앞으로 돌아와 같은 노선을 연속으로 치지 않도록, 한 번이라도
 *     인출된 행은 마지막 인출 시각(`started_at`)을 정렬 기준으로 쓴다. 한 번도 인출되지 않은 행은
 *     `started_at` 이 NULL 이므로 자연히 접수 시각(`requested_at`) 순서가 된다.
 *   · 스키마 변경은 없다. 인출 순서만 바뀌고 응답 형식은 그대로다(워커 의존).
 *   요청 횟수 카운터는 두지 않는다(스키마 변경 없음). 응답 형식은 바꾸지 않는다(워커 의존).
 *
 * 스키마: 같은 폴더 schema.sql (테이블 air_refresh_queue)
 */

const PROGRAM = 'KE_SKYPASS';
const STALE_PROCESSING_MINUTES = 30;
/** 이 시간(분) 이상 기다린 요청은 노선과 무관하게 먼저 처리한다(기아 방지). */
const STARVATION_MINUTES = 30;
/**
 * 일등석을 실제로 운영하는 노선(목적지 기준, 양방향 적용).
 * 최신 스냅숏 air/data/preview/snapshots/a18592173ef9c99e 의 78개 파일에서
 * cabin='first' && status='available' 행이 존재한 목적지가 이 5곳이다(양방향 9개 방향).
 * 나머지 노선은 일등석 행이 전부 unknown 이라 뒤로 둔다.
 * 코드 안의 상수이며 사용자 입력이 아니므로 SQL 리터럴로 넣는다(바인딩 순서 어긋남 없음).
 */
const FIRST_CLASS_DESTINATIONS = ['LAX', 'ORD', 'LHR', 'CDG', 'BOS'];
/**
 * 한 번의 GET 에서 최신(12시간 내)·범위 밖 후보를 건너뛰며 시도할 최대 건수.
 * 시도 1건 ≈ D1 질의 7개라, 5건이어도 recoverStale·정리·counts 를 합쳐 41개로
 * D1 무료 플랜의 호출당 질의 상한(50) 안이다.
 */
const CLAIM_ATTEMPTS = 5;
const MAX_RETRY_ATTEMPTS = 3;
const REPORT_STATUSES = new Set(['done', 'failed']);
const EXCLUDED_AIRPORTS = new Set(['CNX', 'MEL']);

function authorized(request, env) {
  return authorizeBearer(request, env, ['AIR_INGEST_TOKEN']);
}

const FIRST_CLASS_SET_SQL = FIRST_CLASS_DESTINATIONS.filter(code => /^[A-Z]{3}$/.test(code))
  .map(code => `'${code}'`)
  .join(', ');

/**
 * 인출·미리보기 공용 ORDER BY. 바인딩은 기준 시각 1개뿐이라 순서가 어긋날 수 없다.
 * 정렬 기준 시각은 `COALESCE(started_at, requested_at)` — 재시도(자동 재큐)한 행이 맨 앞으로
 * 되돌아오지 않도록 마지막 인출 시각을 쓰고, 한 번도 인출되지 않은 행은 접수 시각을 쓴다.
 * `requested_at` 은 최초 접수 시각으로 불변이라 방문자 레이트 리밋 집계가 흔들리지 않는다.
 * @param {string} starvationCutoff (지금 − 30분) UTC ISO 문자열
 */
function claimOrderSql(starvationCutoff) {
  return {
    sql: `ORDER BY CASE WHEN COALESCE(started_at, requested_at) <= ? THEN 0 ELSE 1 END ASC,
              CASE WHEN destination IN (${FIRST_CLASS_SET_SQL}) OR origin IN (${FIRST_CLASS_SET_SQL}) THEN 0 ELSE 1 END ASC,
              COALESCE(started_at, requested_at) ASC, id ASC`,
    params: [starvationCutoff]
  };
}

/**
 * 대기 행 전체를 claimOrderSql 과 같은 순서로. 인출 한 번에 한 번만 읽는다 —
 * SQL 정렬은 임시 표 읽기까지 세어져 대기 행의 두 배가 들고, 대기 수 COUNT 도 같은 행을 또 읽는다.
 */
async function pendingInClaimOrder(db) {
  const { results } = await db
    .prepare(`SELECT id, origin, destination, month, requested_at, started_at
                FROM air_refresh_queue WHERE status = 'pending'`)
    .all();
  const cutoff = sinceIso(STARVATION_MINUTES);
  const since = row => row.started_at ?? row.requested_at;
  const rank = row => (since(row) <= cutoff ? 0 : 2) +
    (FIRST_CLASS_DESTINATIONS.includes(row.destination) || FIRST_CLASS_DESTINATIONS.includes(row.origin) ? 0 : 1);
  return (results || []).sort((a, b) => rank(a) - rank(b) ||
    (since(a) < since(b) ? -1 : since(a) > since(b) ? 1 : a.id - b.id));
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
    note: row.note || null,
    attempts: Number.isFinite(row.attempts) ? row.attempts : 0
  };
}

/**
 * 큐 현황. 워커는 pending·processing 만 쓴다(heartbeat 보고·IDLE 로그).
 * 끝난 행 24시간 집계(done_24h·failed_24h)는 그 구간 행을 전부 읽는데 쓰는 곳이 없어
 * 점검용 peek 에서만 센다(2026-12-13 — 워커가 90초마다 폴링하며 하루 960번 읽던 값).
 * @param {{ recent?: boolean, pending?: number }} [options]
 */
async function counts(db, { recent = false, pending: known = null } = {}) {
  const number = row => (row && Number.isFinite(row.n) ? row.n : 0);
  /* 인출 조회가 대기 수를 이미 셌으면(known) 같은 행을 다시 읽지 않는다. */
  const active = [
    Number.isFinite(known)
      ? { n: known }
      : db.prepare(`SELECT COUNT(*) AS n FROM air_refresh_queue WHERE status = 'pending'`).first(),
    db.prepare(`SELECT COUNT(*) AS n FROM air_refresh_queue WHERE status = 'processing'`).first()
  ];
  if (!recent) {
    const [pending, processing] = await Promise.all(active);
    return { pending: number(pending), processing: number(processing) };
  }
  const windowStart = sinceIso(24 * 60);
  const finishedSince = status => db
    .prepare(`SELECT COUNT(*) AS n FROM air_refresh_queue WHERE status = ? AND finished_at >= ?`)
    .bind(status, windowStart)
    .first();
  const [pending, processing, done, failed] = await Promise.all([
    ...active, finishedSince('done'), finishedSince('failed')
  ]);
  return {
    pending: number(pending),
    processing: number(processing),
    done_24h: number(done),
    failed_24h: number(failed)
  };
}

/** 그 노선-월의 D1 수집 시각 — 이미 최신이면 워커가 수집을 건너뛴다. */
async function freshness(db, origin, destination, month) {
  try { return await routeMonthFreshness(db, PROGRAM, origin, destination, month); }
  catch (err) { return { rows: null, collected_at: null, hours: null, fresh: null }; }
}

/** 30분 넘게 processing 인 행을 pending 으로 되돌린다(워커 중단 복구). */
async function recoverStale(db) {
  const cutoff = sinceIso(STALE_PROCESSING_MINUTES);
  try {
    const result = await db
      .prepare(
        `UPDATE air_refresh_queue
            SET status = 'pending',
                error_msg = COALESCE(error_msg, 'STALE_PROCESSING_REQUEUED')
          WHERE status = 'processing' AND started_at IS NOT NULL AND started_at < ?`
      )
      .bind(cutoff)
      .run();
    return (result && result.meta && result.meta.changes) || 0;
  } catch (err) {
    return 0;
  }
}

/**
 * 과거 월·제외 공항 pending 건을 일괄 패스 처리한다(pending 인덱스만 읽는다).
 *
 * 2026-12-13: '이미 최신인 pending 건' 일괄 정리는 뺐다. 그 UPDATE 는 폴링마다 pending 행마다
 * 좌석 행·큐 이력을 다시 훑어 하루 103만 행을 읽었다. 같은 12시간 판정은 인출 직후
 * routeMonthFreshness 로 한 건씩 하고(아래 claim 루프), 워커도 fresh 면 브라우저를 열지 않는다.
 * pending 은 웹이 '12시간 안에 확인 안 된 노선-월'만 넣으므로 인출 시점에 최신인 건은 드물다.
 */
async function prunePendingQueue(db) {
  const nowIso = new Date().toISOString();
  const todayMonth = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 7);
  try {
    await db
      .prepare(
        `UPDATE air_refresh_queue
            SET status = 'done', finished_at = ?, error_msg = NULL, note = 'pruned_invalid_scope'
          WHERE status = 'pending'
            AND (month < ? OR origin IN ('CNX', 'MEL') OR destination IN ('CNX', 'MEL'))`
      )
      .bind(nowIso, todayMonth)
      .run();
  } catch (err) {
    /* 일괄 정리 실패 시 아래 claim 루프가 한 건씩 같은 규칙으로 건너뛴다 */
  }
}

export async function onRequestGet({ request, env }) {
  const db = env.AIR_DB;
  if (!db) return json({ ok: false, error: 'database_unavailable' }, 503);

  const auth = authorized(request, env);
  if (auth.response) return auth.response;

  const url = new URL(request.url);
  const peek = ['1', 'true', 'yes'].includes(String(url.searchParams.get('peek') || '').toLowerCase());
  let limit = Number.parseInt(url.searchParams.get('limit'), 10);
  if (!Number.isFinite(limit) || limit < 1) limit = 5;
  if (limit > 50) limit = 50;

  try {
    if (peek) {
      const order = claimOrderSql(sinceIso(STARVATION_MINUTES));
      const { results } = await db
        .prepare(
          `SELECT * FROM air_refresh_queue
            WHERE status = 'pending'
            ${order.sql}
            LIMIT ?`
        )
        .bind(...order.params, limit)
        .all();
      return json({
        ok: true,
        mode: 'peek',
        item: null,
        pending: (results || []).map(itemOf),
        counts: await counts(db, { recent: true })
      });
    }

    const staleRecovered = await recoverStale(db);
    let pruned = false;

    let waiting = await pendingInClaimOrder(db);
    for (let attempt = 0; attempt < CLAIM_ATTEMPTS; attempt += 1) {
      const candidate = waiting.shift();

      if (!candidate) {
        return json({
          ok: true,
          item: null,
          fresh: null,
          counts: await counts(db),
          stale_recovered: staleRecovered
        });
      }

      /* 지난 달·제외 공항 요청이 맨 앞에 왔을 때만 한꺼번에 정리한다(폴링마다 대기 행 전체를 읽지 않게). */
      const thisMonth = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 7);
      if (!pruned && (candidate.month < thisMonth ||
          EXCLUDED_AIRPORTS.has(candidate.origin) || EXCLUDED_AIRPORTS.has(candidate.destination))) {
        pruned = true;
        await prunePendingQueue(db);
        waiting = await pendingInClaimOrder(db);
        continue;
      }

      const nowIso = new Date().toISOString();
      const claimed = await db
        .prepare(
          `UPDATE air_refresh_queue
              SET status = 'processing', started_at = ?, attempts = attempts + 1, error_msg = NULL
            WHERE id = ? AND status = 'pending'`
        )
        .bind(nowIso, candidate.id)
        .run();

      const changes = (claimed && claimed.meta && claimed.meta.changes) || 0;
      if (!changes) continue; // 다른 워커가 먼저 가져갔다 — 다음 후보로.

      const row = await db.prepare(`SELECT * FROM air_refresh_queue WHERE id = ?`).bind(candidate.id).first();
      const fresh = await freshness(db, row.origin, row.destination, row.month);
      const todayMonth = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 7);
      let autoSkipNote = null;
      if (row.month < todayMonth || EXCLUDED_AIRPORTS.has(row.origin) || EXCLUDED_AIRPORTS.has(row.destination)) {
        autoSkipNote = 'pruned_invalid_scope';
      } else if (fresh && fresh.fresh === true) {
        autoSkipNote = `skipped_fresh_server collected_at=${fresh.collected_at || ''}`;
      }
      if (autoSkipNote) {
        await db
          .prepare(
            `UPDATE air_refresh_queue
                SET status = 'done', finished_at = ?, error_msg = NULL, note = ?
              WHERE id = ? AND status = 'processing'`
          )
          .bind(new Date().toISOString(), autoSkipNote, row.id)
          .run();
        continue;
      }

      return json({
        ok: true,
        item: itemOf(row),
        fresh,
        counts: await counts(db, { pending: waiting.length }),
        stale_recovered: staleRecovered
      });
    }

    return json({
      ok: true,
      item: null,
      fresh: null,
      counts: await counts(db),
      stale_recovered: staleRecovered
    });
  } catch (err) {
    return json({ ok: false, error: 'queue_unavailable', detail: String(err).slice(0, 200) }, 500);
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

  const id = Number.parseInt(body && body.id, 10);
  if (!Number.isFinite(id) || id < 1) return json({ ok: false, error: 'invalid_id' }, 400);

  const status = String((body && body.status) || '').trim().toLowerCase();
  if (!REPORT_STATUSES.has(status)) return json({ ok: false, error: 'invalid_status' }, 400);

  const errorMsg = body.error_msg ? String(body.error_msg).slice(0, 300) : null;
  const note = body.note ? String(body.note).slice(0, 300) : null;

  try {
    const row = await db.prepare(`SELECT * FROM air_refresh_queue WHERE id = ?`).bind(id).first();
    if (!row) return json({ ok: false, error: 'not_found' }, 404);
    if (row.status !== 'processing') {
      return json({ ok: false, error: 'not_processing', item: itemOf(row) }, 409);
    }

    const nowIso = new Date().toISOString();

    if (status === 'failed') {
      const fresh = await freshness(db, row.origin, row.destination, row.month);
      if (fresh && fresh.fresh === true) {
        const passNote = 'skipped_fresh_after_failure';
        await db
          .prepare(
            `UPDATE air_refresh_queue
                SET status = 'done', finished_at = ?, error_msg = NULL, note = ?
              WHERE id = ? AND status = 'processing'`
          )
          .bind(nowIso, passNote.slice(0, 300), id)
          .run();
        const saved = await db.prepare(`SELECT * FROM air_refresh_queue WHERE id = ?`).bind(id).first();
        return json({ ok: true, requeued: false, item: itemOf(saved), counts: await counts(db) });
      }

      const attempts = Number.isFinite(row.attempts) ? row.attempts : 1;
      const dup = await db
        .prepare(
          `SELECT id FROM air_refresh_queue
            WHERE origin = ? AND destination = ? AND month = ?
              AND id != ? AND status IN ('pending', 'processing')
            LIMIT 1`
        )
        .bind(row.origin, row.destination, row.month, id)
        .first();

      if (attempts < MAX_RETRY_ATTEMPTS && !dup) {
        const requeueNote = (note ? `${note} (auto_requeue #${attempts})` : `auto_requeue #${attempts}`).slice(0, 300);
        // requested_at(최초 접수 시각)은 건드리지 않는다 — 레이트 리밋 집계·기다린 시간의 기준이다.
        // started_at(마지막 인출 시각)도 지우지 않는다 — 재시도한 행을 인출 순서상 맨 뒤로 보내는 기준.
        await db
          .prepare(
            `UPDATE air_refresh_queue
                SET status = 'pending', finished_at = NULL,
                    error_msg = ?, note = ?
              WHERE id = ? AND status = 'processing'`
          )
          .bind(errorMsg, requeueNote, id)
          .run();
        const saved = await db.prepare(`SELECT * FROM air_refresh_queue WHERE id = ?`).bind(id).first();
        return json({ ok: true, requeued: true, item: itemOf(saved), counts: await counts(db) });
      }
    }

    await db
      .prepare(
        `UPDATE air_refresh_queue
            SET status = ?, finished_at = ?, error_msg = ?, note = ?
          WHERE id = ? AND status = 'processing'`
      )
      .bind(status, nowIso, errorMsg, note, id)
      .run();

    const saved = await db.prepare(`SELECT * FROM air_refresh_queue WHERE id = ?`).bind(id).first();
    return json({ ok: true, requeued: false, item: itemOf(saved), counts: await counts(db) });
  } catch (err) {
    return json({ ok: false, error: 'report_failed', detail: String(err).slice(0, 200) }, 500);
  }
}

export const onRequest = routeHandler({ get: onRequestGet, post: onRequestPost });
