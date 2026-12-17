/**
 * 마일지도 (/air/) — D1 경량 매니페스트 (Cloudflare Pages Function)
 *
 * GET /api/air/manifest
 *   /air/ 프론트가 index.json 대신 읽는 D1 매니페스트.
 *   응답: { ok:true, source:"d1", mode:"production", schema_version:3,
 *           generated_at, total, snapshot:"d1",
 *           files:[{month, total}], months:[…], regions:[],
 *           source_updated_at, last_success_at, last_error:null,
 *           collection:{method, logged_in:false, routes:["ICN-NRT",…], months:[…]} }
 *
 *   실제 행은 GET /api/air/routes?month=YYYY-MM&limit=20000 (offset 으로 이어 읽기)로 읽는다.
 *
 * 2026-12-01 D1 읽기 한도 대책 (rows_read 하루 5백만 행)
 *   예전에는 요청마다 air_award_dates 전체(약 8만 행)를 GROUP BY month, origin, destination 으로
 *   훑었다. 수집기 upload_d1.py 의 verify 가 업로드 1회마다 `?_=난수`(캐시 우회)로 이 엔드포인트를
 *   부르기 때문에 하루 25회 × 8.1만 행 ≈ 2백만 행이 이것만으로 나갔다(24시간 D1 읽기의 약 2/3).
 *
 *   지금은 ingest(POST /api/air/routes)가 같은 트랜잭션 뒤에 월별 집계를
 *   `air_month_summary`(13행)와 `air_routes`(노선 목록)에 유지하고, 이 엔드포인트는 그 13행 +
 *   노선 목록만 읽는다(요청당 약 120행, 99.8%↓). 두 표가 아직 없으면(D1 마이그레이션 전)
 *   예전 GROUP BY 로 그대로 동작한다 — 응답 모양은 두 경로가 같다.
 *   · 요약 표는 API 로 들어온 업로드만 갱신한다(D1 콘솔에서 직접 행을 고치면 그 달 값이
 *     다음 업로드까지 어긋날 수 있다). 응답의 stats_source 로 어느 경로인지 확인한다.
 *   · 응답은 엣지 캐시(caches.default, 데이터 세대별 키, TTL 1시간)로 감싼다.
 *   · `?fresh=1` 또는 `_=난수`(수집기 verify)면 캐시를 건너뛴다.
 *
 * D1 바인딩(AIR_DB)이 없으면 503 database_unavailable.
 */

import { withEdgeCache } from '../../_lib/air-cache.js';
import { json, routeHandler } from '../../_shared/http.js';

const SOURCE = 'KOREAN_AIR_PUBLIC_AWARD_CALENDAR';
const SOURCE_URL = 'https://www.koreanair.com/booking/book-and-manage/award-seat-availability';

/** 월별 집계(month → {total, collected_max, updated_max, source_min})와 노선 목록으로 응답을 만든다. */
function buildPayload(months, routeList, statsSource) {
  const files = months
    .filter(entry => entry && entry.month)
    .sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0))
    .map(entry => ({ month: entry.month, total: Number(entry.total) || 0 }));

  let total = 0;
  let generated = null;
  let updated = null;
  let sourceMin = null;

  for (const entry of months) {
    if (!entry || !entry.month) continue;
    total += Number(entry.total) || 0;
    if (entry.collected_max && (!generated || entry.collected_max > generated)) generated = entry.collected_max;
    if (entry.updated_max && (!updated || entry.updated_max > updated)) updated = entry.updated_max;
    if (entry.source_min && (!sourceMin || entry.source_min < sourceMin)) sourceMin = entry.source_min;
  }

  const routes = [...new Set(routeList.map(([origin, destination]) => `${origin}-${destination}`))].sort();

  return {
    ok: true,
    source: 'd1',
    mode: 'production',
    schema_version: 3,
    generated_at: generated,
    updated_at: updated,
    total,
    snapshot: 'd1',
    stats_source: statsSource,
    files,
    months: files.map(file => file.month),
    regions: [],
    source_name: SOURCE,
    source_url: SOURCE_URL,
    source_updated_at: sourceMin,
    last_success_at: generated,
    last_error: null,
    collection: {
      method: 'OFFICIAL_PUBLIC_MONTHLY_CALENDAR',
      logged_in: false,
      routes,
      months: files.map(file => file.month)
    }
  };
}

/** 요약 표 경로 — air_month_summary(13행) + air_routes. 표가 없으면 null(예전 경로로). */
async function fromSummary(db) {
  try {
    const { results } = await db
      .prepare(
        `SELECT month, total, collected_max, updated_max, source_min
           FROM air_month_summary
          ORDER BY month ASC`
      )
      .all();
    if (!results || !results.length) return null;

    let routeRows = [];
    try {
      const routes = await db.prepare('SELECT origin, destination FROM air_routes').all();
      routeRows = (routes && routes.results) || [];
    } catch (err) {
      return null; // 노선 목록 표가 없으면 같은 모양을 만들 수 없다 — 예전 경로로.
    }

    return buildPayload(
      results.map(row => ({
        month: row.month,
        total: row.total,
        collected_max: row.collected_max,
        updated_max: row.updated_max,
        source_min: row.source_min
      })),
      routeRows.map(row => [row.origin, row.destination]),
      'summary'
    );
  } catch (err) {
    return null;
  }
}

/** 예전 경로 — 전체 표 GROUP BY(요청당 약 8만 행). 요약 표가 준비되기 전의 폴백. */
async function fromGroupBy(db) {
  const { results } = await db
    .prepare(
      `SELECT month, origin, destination,
              COUNT(*) AS n,
              MAX(collected_at) AS collected_max,
              MIN(source_updated_at) AS source_min,
              MAX(updated_at) AS updated_max
         FROM air_award_dates
        GROUP BY month, origin, destination
        ORDER BY month ASC, origin ASC, destination ASC`
    )
    .all();

  const rows = results || [];
  const months = new Map();

  for (const row of rows) {
    const entry = months.get(row.month) || {
      month: row.month,
      total: 0,
      collected_max: null,
      updated_max: null,
      source_min: null
    };
    entry.total += row.n || 0;
    if (row.collected_max && (!entry.collected_max || row.collected_max > entry.collected_max)) {
      entry.collected_max = row.collected_max;
    }
    if (row.updated_max && (!entry.updated_max || row.updated_max > entry.updated_max)) {
      entry.updated_max = row.updated_max;
    }
    if (row.source_min && (!entry.source_min || row.source_min < entry.source_min)) {
      entry.source_min = row.source_min;
    }
    months.set(row.month, entry);
  }

  return buildPayload(
    [...months.values()],
    rows.map(row => [row.origin, row.destination]),
    'group_by'
  );
}

export async function onRequestGet({ request, env }) {
  const db = env && env.AIR_DB;
  if (!db) return json({ ok: false, error: 'database_unavailable' }, 503);

  if (new URL(request.url).searchParams.get('view') === 'stamp') {
    return withEdgeCache(request, env, {
      name: 'manifest-stamp', ttl: 3600, clientCache: 'no-store, must-revalidate',
      produce: async () => {
        try {
          // The header already has a static timestamp. Never scan the seat table for a label.
          const row = await db.prepare(
            'SELECT MAX(collected_max) AS generated_at FROM air_month_summary'
          ).first();
          return json({ ok: true, source: 'd1', generated_at: row?.generated_at || null });
        } catch {
          return json({ ok: false, error: 'stamp_unavailable' }, 503);
        }
      }
    });
  }

  return withEdgeCache(request, env, {
    name: 'manifest',
    ttl: 3600,
    params: {},
    /* 상단 '마지막 데이터 생성' 시각을 그리는 응답 — 브라우저/CDN 이 예전 시각을
       재사용하지 않도록 no-store 로 내보낸다. 엣지 캐시(caches.default)는 키에
       데이터 세대(air_ingest_runs MAX(id))가 들어가 업로드 즉시 새 값으로 바뀐다. */
    clientCache: 'no-store, must-revalidate',
    produce: async () => {
      try {
        const summary = await fromSummary(db);
        if (summary) return json(summary, 200, 'no-store, must-revalidate');
        return json(await fromGroupBy(db), 200, 'no-store, must-revalidate');
      } catch (err) {
        return json({ ok: false, error: 'query_failed', detail: String(err).slice(0, 200) }, 500);
      }
    }
  });
}

export const onRequest = routeHandler({ get: onRequestGet });
