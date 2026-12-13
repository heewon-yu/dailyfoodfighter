/**
 * 마일지도 재조회 신선도 — '최근 12시간 안에 확인했는가' 한 가지 기준.
 *
 * 2026-12-04 운영 기준으로 **rolling 12시간**으로 바꿨다.
 *  · 그 노선-월의 좌석 수집(collected_at) 또는 실제 성공 조회(finished_at)가
 *    현재 시각부터 12시간 이내면 fresh — 웹은 재조회를 요청하지 않고 최근 결과를 그대로 보여 준다.
 *  · 성공한 조회 기록도 좌석 기록도 없으면 fresh=false — 큐에 넣어 다시 조회한다.
 *  · note 가 'skipped_fresh…' 인 행(조회 없이 신선도만 보고 건너뛴 기록)은 신선도를 연장하지 않는다.
 *
 * D1 읽기 (2026-12-13)
 *  · 수집 워커(queue_worker.py)도 같은 12시간 규칙으로 재조회를 건너뛰므로, 신선도 판정에는
 *    최근 12시간 기록만 있으면 된다. 갱신 이력(air_ingest_runs)과 큐(air_refresh_queue)는
 *    12시간 창 안의 행만 읽는다. 좌석 행(air_award_dates)은 노선-월 한 달치(수십 행)라
 *    그대로 읽어 '마지막 확인 시각' 표시용 값을 유지한다.
 *  · 큐 조회의 `+status` 는 status 인덱스를 쓰지 말라는 SQLite 표기다. D1 에는 통계표가 없어
 *    플래너가 `status = 'done'` 만 보고 idx_air_refresh_queue_status_finished 를 골랐고,
 *    그 결과 노선-월 하나를 확인할 때마다 7일치 끝난 큐 행 전체를 읽었다(12-12 하루 134만 행).
 *    `+status` 로 막으면 노선-월 인덱스(idx_air_refresh_queue_key)로 그 노선-월 행만 읽는다.
 *
 * KST 는 서머타임이 없는 UTC+9 고정이므로 Intl 없이 +9시간으로 날짜를 계산한다
 * (Cloudflare Workers·Node 모두 동일한 결과).
 */
import { kstDate } from '../_shared/time.js';

export { kstDate };
export const FRESH_POLICY = 'rolling_12h';
export const FRESH_HOURS = 12;

/** 신선도 창의 시작 시각(UTC ISO). 큐·갱신 이력의 시각 열은 모두 toISOString() 형식이다. */
export function freshCutoffIso(now = Date.now()) {
  return new Date(now - FRESH_HOURS * 36e5).toISOString();
}

const OBSERVED_SQL = `SELECT COUNT(*) AS n, MAX(collected_at) AS latest
  FROM air_award_dates WHERE program = ? AND origin = ? AND destination = ? AND month = ?`;

/* received_at(서버 수신 시각) ≥ collected_at 이므로 collected_at 이 창 안이면 received_at 도 창 안이다.
   received_at 은 idx_air_ingest_runs_scope 의 네 번째 열이라 범위 탐색으로 창 안의 행만 읽는다. */
const INGESTED_SQL = `SELECT MAX(collected_at) AS latest FROM air_ingest_runs
  WHERE program = ? AND origin = ? AND destination = ? AND month = ?
    AND received_at >= ? AND actor LIKE 'full-scope:%'`;

const CHECKED_SQL = `SELECT MAX(finished_at) AS latest FROM air_refresh_queue
  WHERE origin = ? AND destination = ? AND month = ? AND +status = 'done'
    AND finished_at >= ? AND COALESCE(note, '') NOT LIKE 'skipped_fresh%'
    AND COALESCE(note, '') NOT IN ('already_fresh_today', 'pruned_invalid_scope')`;

function latestOf(values) {
  let latest = null;
  let latestMs = null;
  for (const value of values) {
    const at = value ? Date.parse(String(value)) : NaN;
    if (Number.isFinite(at) && (latestMs === null || at > latestMs)) {
      latest = String(value);
      latestMs = at;
    }
  }
  return { latest, latestMs };
}

/** Actual successful route-month checks remain fresh for rolling 12 hours. */
export async function routeMonthFreshness(db, program, origin, destination, month, now = Date.now()) {
  const cutoff = freshCutoffIso(now);
  const observed = await db.prepare(OBSERVED_SQL).bind(program, origin, destination, month).first();
  let ingested = null;
  try {
    ingested = await db.prepare(INGESTED_SQL).bind(program, origin, destination, month, cutoff).first();
  } catch (err) {
    /* 이전 스키마/일시 장애에서는 좌석 행·큐 성공 시각만 사용한다. */
  }
  const checked = await db.prepare(CHECKED_SQL).bind(origin, destination, month, cutoff).first();

  const { latest, latestMs } = latestOf([observed?.latest, ingested?.latest, checked?.latest]);
  const hours = latestMs === null ? null : (now - latestMs) / 36e5;
  return {
    rows: Number.isFinite(observed?.n) ? observed.n : 0,
    collected_at: latest,
    hours: hours === null ? null : Math.round(hours * 10) / 10,
    fresh: hours !== null && hours < FRESH_HOURS,
    fresh_policy: FRESH_POLICY,
    fresh_date: latest === null ? null : kstDate(latest),
    today: kstDate(now)
  };
}
