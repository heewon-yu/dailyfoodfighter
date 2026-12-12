/**
 * 힐튼포숙지도 (/hotel/) — 월별 달력 D1 공통 모듈
 *
 * 마일지도(/air/)의 `air-refresh-freshness.js` + `refresh-queue.js` 구성을 그대로 옮겼다.
 * 다른 점은 '노선-월' 대신 **호텔-월(성인 인원 포함)** 이 단위라는 것뿐이다.
 *
 *  · 테이블 2개
 *    - hotel_calendar_observations : 날짜별 관측(포인트·세금 포함 KRW 현금가·숙박권 라벨)
 *    - hotel_refresh_queue         : 웹 재조회 요청 큐(12시간 신선도·중복·재시도)
 *  · 스키마는 **요청이 들어올 때 자동으로 준비**한다(CREATE TABLE IF NOT EXISTS).
 *    별도 `wrangler d1 execute` 없이 배포만으로 동작하는 것이 2026-12-02 요청 사항이다.
 *    문장은 전부 IF NOT EXISTS 라 여러 번 실행해도 안전하고, isolate 안에서는 1회만 돈다.
 *  · 신선도는 **rolling 12시간**(FRESH_POLICY = 'rolling_12h'). 12시간 안에 수집·성공 조회한
 *    호텔-월은 큐에 넣지 않고 저장된 달력을 그대로 보여 준다.
 *
 * KST 는 서머타임이 없는 UTC+9 고정이라 Intl 없이 +9시간으로 계산한다.
 */

import { authorizeBearer } from '../_shared/auth.js';
import { json } from '../_shared/http.js';
import { anonymizedRequester } from '../_shared/requester.js';
import { kstDate, kstMonth } from '../_shared/time.js';
import { isoDate as sharedIsoDate, isoMonth as sharedIsoMonth } from '../_shared/validation.js';

export { json, kstDate, kstMonth };

export const FRESH_POLICY = 'rolling_12h';
export const FRESH_HOURS = 12;
export const MAX_ADULTS = 8;
export const MONTH_HORIZON = 24; // 오늘 포함 24개월까지 조회·요청할 수 있다.
export const MAX_RETRY = 3; // failed → 맨 뒷순위 재시도는 최대 3회
export const REWARD_TYPES = new Set(['standard', 'premium', 'sold_out', 'unknown']);
export const SOURCE = 'HILTON_CDP';

// Keep the predicate identical in the partial index and indexed reads.
const REAL_QUEUE_COMPLETION = `status = 'done' AND finished_at IS NOT NULL
  AND COALESCE(note, '') NOT LIKE 'skipped_fresh%'`;

const DDL = [
  `CREATE TABLE IF NOT EXISTS hotel_calendar_observations (
     hotel_code       TEXT    NOT NULL,
     stay_date        TEXT    NOT NULL,
     month            TEXT    NOT NULL,
     adults           INTEGER NOT NULL DEFAULT 2,
     rooms            INTEGER NOT NULL DEFAULT 1,
     points           INTEGER,
     reward_type      TEXT    NOT NULL DEFAULT 'unknown',
     cash_krw         REAL,
     extra_krw        REAL    NOT NULL DEFAULT 0,
     value_per_point  REAL,
     currency         TEXT    NOT NULL DEFAULT 'KRW',
     tax_included     INTEGER NOT NULL DEFAULT 1,
     source           TEXT    NOT NULL DEFAULT 'HILTON_CDP',
     observed_at      TEXT    NOT NULL,
     updated_at       TEXT    NOT NULL,
     PRIMARY KEY (hotel_code, stay_date, adults)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_hotel_cal_month
     ON hotel_calendar_observations (hotel_code, month, adults)`,
  `CREATE INDEX IF NOT EXISTS idx_hotel_cal_date
     ON hotel_calendar_observations (hotel_code, stay_date)`,
  /* /api/hotel/latest — 최신 적재 시각을 1행만 읽기 위한 인덱스
     (ORDER BY observed_at DESC LIMIT 1 이 역방향 인덱스 탐색으로 끝난다). */
  `CREATE INDEX IF NOT EXISTS idx_hotel_cal_observed
     ON hotel_calendar_observations (observed_at)`,
  `CREATE TABLE IF NOT EXISTS hotel_refresh_queue (
     id           INTEGER PRIMARY KEY AUTOINCREMENT,
     hotel_code   TEXT    NOT NULL,
     month        TEXT    NOT NULL,
     adults       INTEGER NOT NULL DEFAULT 2,
     status       TEXT    NOT NULL DEFAULT 'pending',
     retry_count  INTEGER NOT NULL DEFAULT 0,
     reason       TEXT,
     note         TEXT,
     requester    TEXT,
     requested_at TEXT    NOT NULL,
     started_at   TEXT,
     finished_at  TEXT,
     updated_at   TEXT    NOT NULL
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_hotel_refresh_queue_active
     ON hotel_refresh_queue (hotel_code, month, adults)
     WHERE status IN ('pending', 'processing')`,
  `CREATE INDEX IF NOT EXISTS idx_hotel_refresh_queue_status
     ON hotel_refresh_queue (status, requested_at)`,
  // Separate indexes for the scoped latest request and the 24-hour counters.
  `CREATE INDEX IF NOT EXISTS idx_hotel_queue_scope_latest
     ON hotel_refresh_queue (hotel_code, month, adults, id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_hotel_queue_scope_checked
     ON hotel_refresh_queue (hotel_code, month, adults, finished_at DESC)
     WHERE ${REAL_QUEUE_COMPLETION}`,
  `CREATE INDEX IF NOT EXISTS idx_hotel_queue_requested
     ON hotel_refresh_queue (requested_at)`,
  `CREATE INDEX IF NOT EXISTS idx_hotel_queue_status_finished
     ON hotel_refresh_queue (status, finished_at)
     WHERE finished_at IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS hotel_worker_status (
     worker      TEXT PRIMARY KEY,
     state       TEXT NOT NULL,
     reason      TEXT,
     detail      TEXT,
     stopped_at  TEXT,
     resumed_at  TEXT,
     pending     INTEGER,
     processing  INTEGER,
     protocol    INTEGER,
     reported_at TEXT NOT NULL,
     updated_at  TEXT NOT NULL
   )`
];

let schemaPromise = null;

/** 테이블·인덱스를 준비한다(프로세스 당 1회). 실패하면 다음 호출에서 다시 시도한다. */
export async function ensureSchema(db) {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      for (const statement of DDL) {
        await db.prepare(statement).run();
      }
    })().catch(err => {
      schemaPromise = null;
      throw err;
    });
  }
  return schemaPromise;
}

/** 'YYYY-MM' 에 개월 수를 더한다(음수 허용). */
export function addMonths(month, count) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
  if (!match) return null;
  const total = Number(match[1]) * 12 + (Number(match[2]) - 1) + Number(count || 0);
  const year = Math.floor(total / 12);
  const index = ((total % 12) + 12) % 12;
  return `${year}-${String(index + 1).padStart(2, '0')}`;
}

/** 두 달 사이 개월 차(a → b). */
export function monthsBetween(a, b) {
  const left = /^(\d{4})-(\d{2})$/.exec(String(a || ''));
  const right = /^(\d{4})-(\d{2})$/.exec(String(b || ''));
  if (!left || !right) return null;
  return (Number(right[1]) - Number(left[1])) * 12 + (Number(right[2]) - Number(left[2]));
}

/** 호텔 코드 — 5~8자리 대문자·숫자(예: SELCICI). */
export function hotelCode(value) {
  const code = String(value || '').trim().toUpperCase();
  return /^[A-Z0-9]{5,8}$/.test(code) ? code : null;
}

export function isoMonth(value) {
  return sharedIsoMonth(value);
}

export function isoDateValue(value) {
  return sharedIsoDate(value);
}

export function adultsValue(value, fallback = 2) {
  const number = Number.parseInt(value, 10);
  if (!Number.isFinite(number) || number < 1 || number > MAX_ADULTS) return fallback;
  return number;
}

/**
 * 조회·요청할 수 있는 달인지 검사한다.
 *  · 지난 달 → past_month_not_allowed
 *  · 오늘+24개월을 넘는 달 → month_too_far
 * 반환: null(정상) 또는 오류 코드 문자열.
 */
export function monthWindowProblem(month, now = Date.now()) {
  const todayMonth = kstMonth(now);
  if (!month || !todayMonth) return 'invalid_month';
  const diff = monthsBetween(todayMonth, month);
  if (diff === null) return 'invalid_month';
  if (diff < 0) return 'past_month_not_allowed';
  if (diff > MONTH_HORIZON) return 'month_too_far';
  return null;
}

function hoursSince(value, now) {
  if (!value) return null;
  const at = Date.parse(String(value));
  if (!Number.isFinite(at)) return null;
  return (now - at) / 36e5;
}

/**
 * 호텔-월 신선도 — 저장된 관측(observed_at) 또는 성공한 조회(finished_at) 중 최근 값.
 * note 가 'skipped_fresh…' 인 행(수집 없이 신선도만 보고 건너뜀)은 신선도를 연장하지 않는다.
 */
export async function monthFreshness(db, hotel, month, adults, now = Date.now()) {
  const observed = await db
    .prepare(
      `SELECT COUNT(*) AS n, MAX(observed_at) AS latest
         FROM hotel_calendar_observations
        WHERE hotel_code = ? AND month = ? AND adults = ?`
    )
    .bind(hotel, month, adults)
    .first();
  const cutoff = new Date(now - FRESH_HOURS * 3600 * 1000).toISOString();
  const checked = await latestCompleted(db, hotel, month, adults, cutoff);
  // Old completions still supply the visible "last checked" timestamp, but only
  // if neither source gave us a recent value. This is one indexed seek, not a scan.
  const observedAt = Date.parse(observed?.latest ?? '');
  const historical = !checked && !(observedAt >= Date.parse(cutoff))
    ? await latestCompleted(db, hotel, month, adults)
    : null;

  let latest = null;
  for (const value of [observed?.latest, (checked ?? historical)?.latest]) {
    if (!value) continue;
    const at = Date.parse(String(value));
    if (!Number.isFinite(at)) continue;
    if (latest === null || at > Date.parse(latest)) latest = String(value);
  }

  const hours = latest === null ? null : hoursSince(latest, now);
  return {
    rows: observed && Number.isFinite(observed.n) ? observed.n : 0,
    collected_at: latest,
    hours: hours === null ? null : Math.round(hours * 10) / 10,
    fresh: hours !== null && hours < FRESH_HOURS,
    fresh_policy: FRESH_POLICY,
    fresh_hours: FRESH_HOURS,
    fresh_date: latest === null ? null : kstDate(latest),
    today: kstDate(now)
  };
}

async function latestCompleted(db, hotel, month, adults, cutoff) {
  return db.prepare(
    `SELECT finished_at AS latest
       FROM hotel_refresh_queue INDEXED BY idx_hotel_queue_scope_checked
      WHERE hotel_code = ? AND month = ? AND adults = ? AND ${REAL_QUEUE_COMPLETION}
        ${cutoff ? 'AND finished_at >= ?' : ''}
      ORDER BY finished_at DESC LIMIT 1`
  ).bind(hotel, month, adults, ...(cutoff ? [cutoff] : [])).first();
}

async function count(db, where, args = [], index = null) {
  const source = index ? "hotel_refresh_queue INDEXED BY " + index : "hotel_refresh_queue";
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM ${source} WHERE ${where}`)
    .bind(...args)
    .first();
  return row && Number.isFinite(row.n) ? row.n : 0;
}

/** 큐 요약 — 프론트가 '대기 몇 건'을 표시하는 데 쓴다. */
export async function queueCounts(db) {
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const [pending, processing, requested, done24, failed24] = await Promise.all([
    count(db, "status = 'pending'"),
    count(db, "status = 'processing'"),
    count(db, "requested_at >= ?", [since], 'idx_hotel_queue_requested'),
    count(db, "status = 'done' AND finished_at >= ?", [since], 'idx_hotel_queue_status_finished'),
    count(db, "status = 'failed' AND finished_at >= ?", [since], 'idx_hotel_queue_status_finished')
  ]);
  return {
    pending,
    processing,
    requested_24h: requested,
    done_24h: done24,
    failed_24h: failed24,
    fresh_policy: FRESH_POLICY
  };
}

export function itemOf(row) {
  if (!row) return null;
  return {
    id: row.id,
    hotelCode: row.hotel_code,
    month: row.month,
    adults: row.adults,
    status: row.status,
    retryCount: Number.isFinite(row.retry_count) ? row.retry_count : 0,
    reason: row.reason || null,
    note: row.note || null,
    requestedAt: row.requested_at || null,
    startedAt: row.started_at || null,
    finishedAt: row.finished_at || null
  };
}

export async function latestRequest(db, hotel, month, adults) {
  return db
    .prepare(
      `SELECT * FROM hotel_refresh_queue
        WHERE hotel_code = ? AND month = ? AND adults = ?
        ORDER BY id DESC LIMIT 1`
    )
    .bind(hotel, month, adults)
    .first();
}

export async function activeRequest(db, hotel, month, adults) {
  return db
    .prepare(
      `SELECT * FROM hotel_refresh_queue
        WHERE hotel_code = ? AND month = ? AND adults = ?
          AND status IN ('pending', 'processing')
        ORDER BY id DESC LIMIT 1`
    )
    .bind(hotel, month, adults)
    .first();
}

/**
 * 마스터에 있는 호텔 코드인지 확인한다.
 * `hotel_master` 가 비어 있는 새 D1 에서는 형식 검사만 하고 통과시킨다(수집기가 실패를 보고한다).
 */
export async function hotelKnown(db, code) {
  const total = await db.prepare(`SELECT COUNT(*) AS n FROM hotel_master`).first();
  const seeded = total && Number.isFinite(total.n) ? total.n : 0;
  if (!seeded) return { known: true, checked: false };
  const row = await db
    .prepare(`SELECT hotel_code FROM hotel_master WHERE hotel_code = ?`)
    .bind(code)
    .first();
  return { known: !!row, checked: true };
}

/**
 * 워커 인증 — `HOTEL_INGEST_TOKEN` 이 있으면 그것을, 없으면 기존 `AIR_INGEST_TOKEN` 을 쓴다.
 * (아이맥에 이미 있는 토큰 파일을 그대로 재사용하기 위한 2026-12-02 요청 사항)
 * 반환: {response?} — response 가 있으면 그대로 돌려준다.
 */
export function authorized(request, env) {
  return authorizeBearer(request, env, ['HOTEL_INGEST_TOKEN', 'AIR_INGEST_TOKEN']);
}

/** 요청자 구분값 — 원본 IP 는 저장하지 않고 해시 앞 12자만 남긴다(문제 추적용). */
export async function requesterId(request) {
  return anonymizedRequester(request, 'hotel-calendar-refresh');
}
