/**
 * 마일지도 (/air/) — 정적 스냅숏 이후의 D1 변경분 목록 (Cloudflare Pages Function)
 *
 * GET /api/air/changes?since=2026-11-28T02:24:40+00:00&limit=60
 *      선택: month=YYYY-MM, origin=ICN, destination=ORD, span=최근 스캔 행 상한(기본 2000)
 *   응답: { ok:true, source:"d1", generation, since, count, truncated,
 *           scanned:{from,max}, scopes:[ {origin, destination, month,
 *             collected_at, checked_at, content_at, received_at, upserted, pruned, runs} ] }
 *
 * 쓰임새
 *   /air/ 프론트는 기본 데이터를 정적 스냅숏(air/data/preview/index.json + snapshots,
 *   D1 0행)으로 읽는다. 그 스냅숏의 generated_at 이후에 D1 에 새로 들어온 노선-월이
 *   있으면(=웹 재조회 큐가 그 노선-월만 다시 올린 경우) 이 목록으로 알려 주고,
 *   프론트가 그 노선-월 행만 D1 에서 읽어 겹쳐 그린다.
 *
 * 규칙
 *   · `air_ingest_runs` 는 노선-월 업로드 1건당 1행인 변경 로그다. 업로드 경로가
 *     upload_d1.py 배치든 웹 재조회 큐(queue_worker.py)든 모두 여기에 남는다.
 *   · collected_at(수집 시각)이 since 보다 큰 노선-월만 돌려준다. 즉 '스냅숏보다
 *     새로운 데이터'만 대상이라, 이미 스냅숏에 있는 노선-월을 불필요하게 다시 읽지 않는다.
 *     ISO 문자열의 시간대(+09:00 / Z)가 섞여 있으므로 SQLite datetime() 으로 UTC 정규화해 비교한다.
 *   · 스캔은 최근 span 행(기본 2000)으로 자른다 — 변경 로그가 아무리 커져도 1회 조회가
 *     그 이상을 훑지 않는다. 창 끝까지 변경이 남아 있으면 truncated:true 로 알리고,
 *     프론트는 그때만 D1 전체 조회로 되돌아간다(정확성 우선).
 *   · 엣지 캐시 TTL 120초(데이터 세대별 키). 장애 시 D1 을 그대로 읽는다.
 *
 * 노선-월 데이터 버전 모드 (all=1, 2026-12-13)
 *   · 스냅숏 generated_at 은 '전체 파일을 다시 쓴 시각'이라, 다른 노선만 배포돼도 바뀐다.
 *     그러면 아직 파일에 반영되지 않은 노선-월 업로드가 since 보다 이르게 보여 빠진다.
 *   · all=1 이면 collected_at > since 필터 없이 스캔 창 안의 '모든' 노선-월을 돌려준다.
 *     checked_at 은 KE_SKYPASS 완전 조회 시각, content_at 은 실제 UPSERT/삭제 시각이다.
 *     프론트는 content_at 만 파일 버전과 비교하고 checked_at 은 표시 신선도에만 쓴다.
 *   · D1 이 읽는 행은 같다(같은 id 창을 PK 범위로 훑는다). since 는 창이 스냅숏 이후를
 *     모두 덮는지 확인(truncated)하는 데만 쓴다. 응답 limit 상한만 창 크기에 맞춰 넓힌다.
 *
 * 노선-월 카드 (2026-12-27)
 *   · all=1 이고 노선·월 필터가 없으면 이력 표를 묶지 않고 카드 색인(노선-월당 1행)을 읽고,
 *     그 결과를 데이터 세대마다 한 번만 계산해 모든 접속 지점이 함께 쓴다(air_shared_results 1행).
 *     이때 upserted·pruned·runs(프론트가 쓰지 않는 합계)는 응답에 없다.
 *   · 카드가 준비되지 않았으면 아래 GROUP BY 로 답한다.
 *
 * D1 바인딩(AIR_DB)이 없으면 503 database_unavailable.
 */

import { withEdgeCache } from '../../_lib/air-cache.js';
import { readChangedCards, readShared, writeShared } from '../../_lib/air-scope-cards.js';
import { json, routeHandler } from '../../_shared/http.js';
import { iata, isoMonth } from '../../_shared/validation.js';

const DEFAULT_LIMIT = 60;
const MAX_LIMIT = 400;
/* all=1 은 창 안의 노선-월을 모두 돌려주므로 상한을 창 크기 수준으로 둔다(행 읽기와 무관). */
const MAX_ALL_LIMIT = 2000;
/* 2026-12-10: 기본 스캔 폭 2000 → 800. 업로드는 하루 230건 남짓이라 800건이면 3일치를 덮고,
   스냅숏(생성 후 최대 48시간)보다 새로운 변경은 모두 들어온다. */
const DEFAULT_SPAN = 800;
const MAX_SPAN = 8000;
/* 프론트가 쓰는 두 창(기본·재시도)만 공용 결과로 둔다 — 임의 span 으로 표가 늘지 않게. */
const SHARED_SPANS = new Set([DEFAULT_SPAN, MAX_SPAN]);

function isoStamp(value) {
  const v = String(value || '').trim();
  if (!v) return null;
  const t = Date.parse(v);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toISOString();
}

function clampInt(value, fallback, min, max) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);

  const since = isoStamp(url.searchParams.get('since'));
  if (!since) return json({ ok: false, error: 'invalid_since' }, 400);

  const all = url.searchParams.get('all') === '1';
  const limit = clampInt(url.searchParams.get('limit'), DEFAULT_LIMIT, 1, all ? MAX_ALL_LIMIT : MAX_LIMIT);
  const span = clampInt(url.searchParams.get('span'), DEFAULT_SPAN, 50, MAX_SPAN);

  const monthParam = url.searchParams.get('month');
  const month = monthParam ? isoMonth(monthParam) : null;
  if (monthParam && !month) return json({ ok: false, error: 'invalid_month' }, 400);

  const originParam = url.searchParams.get('origin');
  const origin = originParam ? iata(originParam) : null;
  if (originParam && !origin) return json({ ok: false, error: 'invalid_origin' }, 400);

  const destinationParam = url.searchParams.get('destination');
  const destination = destinationParam ? iata(destinationParam) : null;
  if (destinationParam && !destination) return json({ ok: false, error: 'invalid_destination' }, 400);

  const db = env && env.AIR_DB;
  if (!db) return json({ ok: false, error: 'database_unavailable' }, 503);

  return withEdgeCache(request, env, {
    name: 'changes',
    ttl: 120,
    params: { since, limit, span, month, origin, destination, all: all ? 1 : 0 },
    produce: async () => {
      try {
        /* MAX(id) 만 읽으면 rowid 인덱스로 1행이면 끝난다. MIN(id) 를 같이 물으면 전체
           스캔(수천 행)이 되므로, 창의 아래끝은 필요할 때 그 행 하나만 찍어 본다. */
        const head = await db.prepare('SELECT MAX(id) AS max_id FROM air_ingest_runs').first();
        const maxId = head && Number.isFinite(head.max_id) ? head.max_id : 0;
        const windowStart = Math.max(0, maxId - span);

        if (all && !origin && !destination && !month && SHARED_SPANS.has(span)) {
          const key = `changes:${span}`;
          let shared = await readShared(db, key, maxId);
          if (!shared) {
            const cards = await readChangedCards(db, windowStart, maxId);
            if (cards) {
              const edge = windowStart > 0
                ? await db.prepare('SELECT collected_at FROM air_ingest_runs WHERE id = ?').bind(windowStart + 1).first()
                : null;
              cards.sort((a, b) => (a.received_at < b.received_at ? 1 : a.received_at > b.received_at ? -1 : 0));
              shared = { edgeAt: (edge && edge.collected_at) || null, scopes: cards };
              await writeShared(db, key, maxId, shared);
            }
          }
          if (shared) {
            const scopes = shared.scopes.slice(0, limit);
            return json({
              ok: true,
              source: 'd1',
              since,
              mode: 'all',
              count: scopes.length,
              truncated: shared.scopes.length > limit ||
                Boolean(shared.edgeAt && Date.parse(shared.edgeAt) > Date.parse(since)),
              scanned: { from: windowStart, max: maxId, span },
              scopes
            }, 200, 'public, max-age=60');
          }
        }

        /* id 상한(maxId)을 함께 주면 갱신 이력 표 전체를 훑지 않고 PK 범위(창)만 읽는다.
           상한이 없으면 SQLite 가 GROUP BY 인덱스를 골라 표 전체(수천 행)를 스캔했다. */
        const where = ['id > ?', 'id <= ?'];
        const args = [windowStart, maxId];
        if (!all) {
          where.push('datetime(collected_at) > datetime(?)');
          args.push(since);
        }
        if (origin) {
          where.push('origin = ?');
          args.push(origin);
        }
        if (destination) {
          where.push('destination = ?');
          args.push(destination);
        }
        if (month) {
          where.push('month = ?');
          args.push(month);
        }

        const { results } = await db
          .prepare(
            `SELECT origin, destination, month,
                    MAX(collected_at) AS collected_at,
                    MAX(CASE WHEN program = 'KE_SKYPASS' AND actor LIKE 'full-scope:%'
                             THEN collected_at END) AS checked_at,
                    MAX(CASE WHEN program = 'KE_SKYPASS' AND (upserted > 0 OR pruned > 0)
                             THEN collected_at END) AS content_at,
                    MAX(received_at) AS received_at,
                    SUM(upserted) AS upserted,
                    SUM(pruned) AS pruned,
                    COUNT(*) AS runs,
                    MIN(id) AS first_id
               FROM air_ingest_runs
              WHERE ${where.join(' AND ')}
              GROUP BY origin, destination, month
              ORDER BY received_at DESC
              LIMIT ?`
          )
          .bind(...args, limit + 1)
          .all();

        const rows = results || [];
        const scopes = rows.slice(0, limit).map(row => ({
          origin: row.origin,
          destination: row.destination,
          month: row.month,
          collected_at: row.collected_at || null,
          checked_at: row.checked_at || null,
          content_at: row.content_at || null,
          received_at: row.received_at || null,
          upserted: Number.isFinite(row.upserted) ? row.upserted : 0,
          pruned: Number.isFinite(row.pruned) ? row.pruned : 0,
          runs: Number.isFinite(row.runs) ? row.runs : 0
        }));

        let truncated = rows.length > limit;

        /* 스캔 창의 가장 오래된 행도 since 이후라면, 창 밖에 더 오래된 변경이 남아 있다. */
        if (!truncated && windowStart > 0) {
          const edge = await db
            .prepare('SELECT collected_at FROM air_ingest_runs WHERE id = ?')
            .bind(windowStart + 1)
            .first();
          if (edge && edge.collected_at &&
              Date.parse(edge.collected_at) > Date.parse(since)) {
            truncated = true;
          }
        }

        return json(
          {
            ok: true,
            source: 'd1',
            since,
            mode: all ? 'all' : 'since',
            count: scopes.length,
            truncated,
            scanned: { from: windowStart, max: maxId, span },
            scopes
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

export const onRequest = routeHandler({ get: onRequestGet });
