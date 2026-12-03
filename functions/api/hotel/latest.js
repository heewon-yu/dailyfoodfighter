import { ensureSchema, json, kstDate, FRESH_HOURS } from '../../_lib/hotel-calendar.js';

/**
 * 힐튼포숙지도 — D1 최신 적재(관측) 시각 (Cloudflare Pages Function)
 *
 * GET /api/hotel/latest            (공개 — 토큰 없음)
 *   응답: { ok:true, source:"d1", observedAt:"2026-12-03T01:20:00.000Z",
 *           observedAtKst:"2026-12-03 10:20 KST", observedDate:"2026-12-03",
 *           ageSeconds:132, fresh:true, freshHours:12, cache:"no-store" }
 *   한 번도 적재된 행이 없으면 observedAt/observedAtKst 가 null 인 ok:true.
 *   D1 바인딩(HOTEL_DB)이 없으면 503 database_unavailable.
 *
 * 쓰임
 *   /hotel/ 상단 '기준 시각'은 hotels.json 스냅샷(meta.observedAt)만 보여 왔다.
 *   웹큐가 06:00 스냅샷 뒤에 10:20 에 적재해도 화면은 06:00 에 머물렀으므로,
 *   마일지도(/air/)가 /api/air/manifest 의 D1 generated_at 을 상단에 쓰는 것과 같이
 *   여기서 D1 의 최신 observed_at 을 읽어 더 최근 시각을 상단에 쓰게 한다.
 *
 * 읽기 예산 (D1 rows_read)
 *   `ORDER BY observed_at DESC LIMIT 1` 은 idx_hotel_cal_observed(단일 열 인덱스)를
 *   역방향으로 훑어 **1행**만 읽는다(COUNT·GROUP BY·MAX 스캔 없음).
 *   ingest(POST /api/hotel/ingest)가 observed_at 을 `new Date(at).toISOString()` 로
 *   저장하므로 문자열 정렬 = 시간 정렬이다(오프셋 혼합 없음).
 *
 * 캐시
 *   상단 기준 시각이 예전 값에 머물지 않도록 브라우저·엣지 캐시를 쓰지 않는다
 *   (no-store, must-revalidate). 요청 1회 비용은 위 1행이다.
 */

const CACHE = 'no-store, must-revalidate';
const KST_OFFSET_MS = 9 * 3600 * 1000;

/** ISO 시각 → 'YYYY-MM-DD HH:MM KST'. 잘못된 값은 null. */
export function kstStamp(value) {
  if (!value) return null;
  const at = Date.parse(String(value));
  if (!Number.isFinite(at)) return null;
  const iso = new Date(at + KST_OFFSET_MS).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} KST`;
}

export async function onRequestGet({ env }) {
  const db = env && env.HOTEL_DB;
  if (!db) return json({ ok: false, error: 'database_unavailable' }, 503, CACHE);

  try {
    await ensureSchema(db);
    const row = await db
      .prepare(
        `SELECT observed_at
           FROM hotel_calendar_observations
          ORDER BY observed_at DESC
          LIMIT 1`
      )
      .first();

    const observedAt = row && row.observed_at ? String(row.observed_at) : null;
    const at = observedAt ? Date.parse(observedAt) : NaN;
    const ageSeconds = Number.isFinite(at) ? Math.max(0, Math.round((Date.now() - at) / 1000)) : null;

    return json({
      ok: true,
      source: 'd1',
      observedAt,
      observedAtKst: kstStamp(observedAt),
      observedDate: observedAt ? kstDate(observedAt) : null,
      ageSeconds,
      fresh: ageSeconds !== null && ageSeconds < FRESH_HOURS * 3600,
      freshHours: FRESH_HOURS,
      cache: CACHE
    }, 200, CACHE);
  } catch (err) {
    return json({ ok: false, error: 'latest_unavailable', detail: String(err).slice(0, 200) }, 500, CACHE);
  }
}

export async function onRequest({ request, env }) {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') return onRequestGet({ request, env });
  return json({ ok: false, error: 'method_not_allowed' }, 405, CACHE);
}
