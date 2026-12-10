/**
 * 마일지도 재조회 신선도 — '최근 12시간 안에 확인했는가' 한 가지 기준.
 *
 * 2026-12-04 운영 기준으로 **rolling 12시간**으로 바꿨다.
 *  · 그 노선-월의 좌석 수집(collected_at) 또는 실제 성공 조회(finished_at)가
 *    현재 시각부터 12시간 이내면 fresh — 웹은 재조회를 요청하지 않고 최근 결과를 그대로 보여 준다.
 *  · 성공한 조회 기록도 좌석 기록도 없으면 fresh=false — 큐에 넣어 다시 조회한다.
 *  · note 가 'skipped_fresh…' 인 행(조회 없이 신선도만 보고 건너뛴 기록)은 신선도를 연장하지 않는다.
 *
 * KST 는 서머타임이 없는 UTC+9 고정이므로 Intl 없이 +9시간으로 날짜를 계산한다
 * (Cloudflare Workers·Node 모두 동일한 결과).
 */
import { kstDate } from '../_shared/time.js';

export { kstDate };
export const FRESH_POLICY = 'rolling_12h';
export const FRESH_HOURS = 12;

/** KST 기준 달력 날짜 YYYY-MM-DD. 값이 없거나 해석할 수 없으면 null. */
/** Actual successful route-month checks remain fresh for rolling 12 hours. */
export async function routeMonthFreshness(db, program, origin, destination, month, now = Date.now()) {
  const observed = await db.prepare(`SELECT COUNT(*) AS n, MAX(collected_at) AS latest
    FROM air_award_dates WHERE program = ? AND origin = ? AND destination = ? AND month = ?`)
    .bind(program, origin, destination, month).first();
  let ingested = null;
  try {
    ingested = await db.prepare(`SELECT MAX(collected_at) AS latest FROM air_ingest_runs
      WHERE program = ? AND origin = ? AND destination = ? AND month = ?
        AND actor LIKE 'full-scope:%'`)
      .bind(program, origin, destination, month).first();
  } catch (err) {
    /* 이전 스키마/일시 장애에서는 좌석 행·큐 성공 시각만 사용한다. */
  }
  const checked = await db.prepare(`SELECT MAX(finished_at) AS latest FROM air_refresh_queue
    WHERE origin = ? AND destination = ? AND month = ? AND status = 'done'
      AND COALESCE(note, '') NOT LIKE 'skipped_fresh%'`)
    .bind(origin, destination, month).first();
  let latest = null;
  for (const value of [observed?.latest, ingested?.latest, checked?.latest]) {
    const at = value ? Date.parse(String(value)) : NaN;
    if (Number.isFinite(at) && (latest === null || at > Date.parse(latest))) latest = String(value);
  }
  const today = kstDate(now);
  const freshDate = latest === null ? null : kstDate(latest);
  const hours = latest === null ? null : (now - Date.parse(latest)) / 36e5;
  return {
    rows: Number.isFinite(observed?.n) ? observed.n : 0,
    collected_at: latest,
    hours: hours === null ? null : Math.round(hours * 10) / 10,
    fresh: hours !== null && hours < FRESH_HOURS,
    fresh_policy: FRESH_POLICY,
    fresh_date: freshDate,
    today
  };
}
