-- 마일지도 (/air/) — Cloudflare D1 스키마 (D1 바인딩 이름: AIR_DB)
-- 적용: wrangler d1 execute air-db --file=functions/api/air/schema.sql --remote
--       (또는 Dash > D1 > air-db > Console 에 붙여넣기)
--
-- 설계 원칙
--  · 한 행 = 프로그램+노선+출발일+등급 의 보너스 좌석 상태 (달력의 하루 × 등급).
--    /air/ 달력 데이터(air/data/preview/snapshots/.../*.json)의 item 과 1:1로 대응한다.
--  · program  : 'KE_SKYPASS' (대한항공 스카이패스)
--  · cabin    : 'business' | 'first'   (프레스티지 / 일등석 — 일반석은 수집 범위 밖)
--  · status   : 'available' | 'unavailable' | 'unknown'
--               business: prestigeAward=true → available, false → unavailable
--               first   : firstAward=true → available, 조회 불가/미운항 → unknown
--  · collected_at(이 행을 수집한 시각)과 source_updated_at(대한항공이 달력을 고지한 시각)을
--    행마다 따로 보관한다. 그래서 노선-월 한 개만 부분 갱신(upsert)해도 다른 행의 시각이
--    변하지 않는다.
--  · month 는 departure_date 앞 7자리(YYYY-MM)를 그대로 저장해 (origin, destination, month)
--    인덱스 한 번으로 한 노선-월을 전부 읽게 한다.

CREATE TABLE IF NOT EXISTS air_award_dates (
  program            TEXT    NOT NULL DEFAULT 'KE_SKYPASS',
  origin             TEXT    NOT NULL,            -- IATA 3자리 (ICN, GMP …)
  destination        TEXT    NOT NULL,            -- IATA 3자리 (ORD, SIN …)
  departure_date     TEXT    NOT NULL,            -- YYYY-MM-DD (출발일)
  month              TEXT    NOT NULL,            -- YYYY-MM
  cabin              TEXT    NOT NULL,            -- business | first
  status             TEXT    NOT NULL,            -- available | unavailable | unknown
  seat_count         INTEGER,                     -- 공개 지표에 좌석수가 없으면 NULL
  points             INTEGER,                     -- 필요 마일리지(있을 때만)
  first_combined     INTEGER NOT NULL DEFAULT 0,  -- 0 | 1 — 일등석+업그레이드 통합 표기 여부
  operating_status   TEXT,                        -- OPERATED | NOT_OPERATED …
  availability_type  TEXT,                        -- PUBLIC_INDICATOR …
  source             TEXT,                        -- KOREAN_AIR_PUBLIC_AWARD_CALENDAR …
  source_updated_at  TEXT,                        -- ISO8601 (+09:00)
  collected_at       TEXT    NOT NULL,            -- ISO8601 (+09:00) — 이 행의 수집 시각
  updated_at         TEXT    NOT NULL,            -- ISO8601 — D1에 마지막으로 쓴 시각
  PRIMARY KEY (program, origin, destination, departure_date, cabin)
);

-- 한 노선-월 달력 조회
CREATE INDEX IF NOT EXISTS idx_air_award_route_month
  ON air_award_dates (origin, destination, month);

-- 등급·상태 기준 잔여 좌석 스캔 (핫픽/일등석 목록)
CREATE INDEX IF NOT EXISTS idx_air_award_cabin_status
  ON air_award_dates (cabin, status, departure_date);

-- ────────────────────────────────────────── 2026-12-01 D1 읽기 한도 대책
--   (하루 5백만 행 — 12-01 05:37 97% 경고)
--   · 달(month) 단위 조회에 인덱스가 없어 `WHERE month = ?` 가 전체 표(약 8만 행)를 훑었고,
--     COUNT(*) 를 같이 물으면 한 달 읽기에 16만 행이 나갔다. (month 선두) 인덱스로 달 범위만 읽는다.
CREATE INDEX IF NOT EXISTS idx_air_award_month
  ON air_award_dates (month, origin, destination, departure_date);

-- ────────────────────────────────────────── 2026-12-10 D1 읽기 한도(5백만 행/일) 재악화 대책
--   · ORDER BY 를 인덱스 순서로 만족시킨다. 예전 정렬식
--     `CASE cabin WHEN 'business' THEN 0 ELSE 1 END` 는 표현식이라 인덱스를 못 써서
--     달 단위 조회가 그 달 전체를 두 번 읽었다(12-09 하루 4.2M 행).
--   · 등급은 business·first 두 값이고 business < first 라 `cabin ASC` 와 결과 순서가 같다.
--   · 아래 둘은 서로 다른 조회 형태용이며 최초 생성 때만 기존 행 전체의 인덱스 엔트리를 쓴다.
--     운영에서는 DROP/재생성하지 않는다. IF NOT EXISTS 재실행은 쓰기 0행이다.
CREATE INDEX IF NOT EXISTS idx_air_award_month_order
  ON air_award_dates (month, departure_date, origin, destination, cabin);

CREATE INDEX IF NOT EXISTS idx_air_award_route_month_order
  ON air_award_dates (origin, destination, month, departure_date, cabin);

-- 매니페스트용 월별 집계 — /api/air/manifest 가 전체 표를 GROUP BY 하지 않게 한다.
--   ingest(POST /api/air/routes)가 그 달 행을 다시 세어 이 표를 갱신한다.
CREATE TABLE IF NOT EXISTS air_month_summary (
  month         TEXT PRIMARY KEY,               -- YYYY-MM
  total         INTEGER NOT NULL DEFAULT 0,     -- 그 달 행 수
  collected_max TEXT,                           -- MAX(collected_at)
  updated_max   TEXT,                           -- MAX(updated_at)
  source_min    TEXT                            -- MIN(source_updated_at)
);

-- 노선(출발-도착) 목록 — 매니페스트의 collection.routes.
CREATE TABLE IF NOT EXISTS air_routes (
  origin      TEXT NOT NULL,
  destination TEXT NOT NULL,
  PRIMARY KEY (origin, destination)
);

-- 백필(한 번만 실행 — 전체 표 1회 스캔)
-- INSERT INTO air_month_summary (month, total, collected_max, updated_max, source_min)
--   SELECT month, COUNT(*), MAX(collected_at), MAX(updated_at), MIN(source_updated_at)
--     FROM air_award_dates GROUP BY month
--   ON CONFLICT(month) DO UPDATE SET total=excluded.total, collected_max=excluded.collected_max,
--     updated_max=excluded.updated_max, source_min=excluded.source_min;
-- INSERT OR IGNORE INTO air_routes (origin, destination)
--   SELECT DISTINCT origin, destination FROM air_award_dates;

-- 갱신 이력 (노선-월 단위 갱신 로그 — 어느 노선이 언제 갱신됐는지)
-- actor 가 'full-scope:' 로 시작하면 현재 KST 기준 남은 모든 날짜·두 등급을 확인한 실행이다.
-- 좌석 내용이 같을 때 air_award_dates 의 시각을 다시 쓰지 않고 이 1행으로 신선도를 보관한다.
CREATE TABLE IF NOT EXISTS air_ingest_runs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  program      TEXT    NOT NULL DEFAULT 'KE_SKYPASS',
  origin       TEXT    NOT NULL,
  destination  TEXT    NOT NULL,
  month        TEXT    NOT NULL,
  upserted     INTEGER NOT NULL DEFAULT 0,
  pruned       INTEGER NOT NULL DEFAULT 0,
  collected_at TEXT    NOT NULL,
  received_at  TEXT    NOT NULL,
  actor        TEXT
);

CREATE INDEX IF NOT EXISTS idx_air_ingest_runs_scope
  ON air_ingest_runs (origin, destination, month, received_at);

-- ─────────────────────────────────────────────────────────────────────────
-- 웹 재조회 요청 큐 (2026-11-28)
--   /air/ 에서 사용자가 노선-월을 조회했을 때, 그 노선-월을 최근 12시간 안에 확인하지
--   않았으면 웹이 여기에 요청을 쌓는다(rolling 12시간 중복 방지).
--   집 PC 의 queue_worker.py 가 GET /api/air/refresh-queue 로 pending 1건을 가져가
--   (status → processing) 그 노선-월만 다시 수집·D1 업서트한 뒤
--   POST /api/air/refresh-queue 로 done/failed 를 보고한다.
--
--   · status      : pending | processing | done | failed
--   · requested_at/started_at/finished_at : ISO8601 UTC(Z) — 문자열 비교로 정렬·만료 판정
--       requested_at 은 **최초 접수 시각**이며 어느 경로에서도 덮어쓰지 않는다(2026-12-15).
--       방문자 레이트 리밋이 `requester` + `requested_at` 으로 10분·24시간 건수를 세기 때문에,
--       재시도가 이 값을 지금으로 바꾸면 같은 요청이 두 번 세어지고 한도가 늦게 풀린다.
--       자동 재큐(failed 재시도)는 requested_at 을 두고 status만 pending 으로 돌리며, 인출 순서는
--       `COALESCE(started_at, requested_at)` 을 쓰기 시작한 행만 맨 뒤로 간다(스키마 변경 없음).
--   · requester   : 요청자 구분값(웹은 IP 해시 앞 12자, 워커는 'worker') — 원본 IP 는 저장하지 않는다
--   · note        : 보고 시 함께 남기는 짧은 메모(수집 시각·행 수 등)
--   활성(pending/processing) 행은 노선-월당 하나만 존재하도록 부분 유니크 인덱스로 막는다.
CREATE TABLE IF NOT EXISTS air_refresh_queue (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  origin       TEXT    NOT NULL,
  destination  TEXT    NOT NULL,
  month        TEXT    NOT NULL,
  status       TEXT    NOT NULL DEFAULT 'pending',
  requested_at TEXT    NOT NULL,
  started_at   TEXT,
  finished_at  TEXT,
  error_msg    TEXT,
  attempts     INTEGER NOT NULL DEFAULT 0,
  requester    TEXT,
  note         TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_air_refresh_queue_active
  ON air_refresh_queue (origin, destination, month)
  WHERE status IN ('pending', 'processing');

CREATE INDEX IF NOT EXISTS idx_air_refresh_queue_pick
  ON air_refresh_queue (status, requested_at);

CREATE INDEX IF NOT EXISTS idx_air_refresh_queue_key
  ON air_refresh_queue (origin, destination, month, requested_at DESC);

CREATE INDEX IF NOT EXISTS idx_air_refresh_queue_requested
  ON air_refresh_queue (requested_at);

-- 방문자별 레이트 리밋 (2026-12-15) — 재조회 요청 API 가 INSERT … SELECT 한 문장 안에서
--   `WHERE requester = ? AND requested_at >= ?` 로 10분·24시간 건수를 센다(원자적 적재).
--   이 인덱스가 없으면 요청 때마다 큐 전체를 훑는다(requester 는 INSERT 때만 기록되므로 NULL 행은 자연히 빠진다).
--   인덱스는 이 파일과 tools/d1-indexes.sql 에서만 만든다 — 요청 처리 중 CREATE INDEX 를 실행하지 않는다
--   (2026-12-15 리뷰 반영). 적용: npx wrangler d1 execute air-db --remote --file=tools/d1-indexes.sql
CREATE INDEX IF NOT EXISTS idx_air_refresh_queue_requester
  ON air_refresh_queue (requester, requested_at);

-- 끝난 행 집계(status='done'/'failed' AND finished_at >= ?)가 끝난 행 전체(수백~수천)를
-- 읽지 않게 한다(2026-12-10 — 워커 폴링마다 3~4회 돌던 COUNT).
CREATE INDEX IF NOT EXISTS idx_air_refresh_queue_status_finished
  ON air_refresh_queue (status, finished_at);

-- ─────────────────────────────────────────────────────────────────────────
-- 수집 워커 상태 (2026-11-30)
--   집 아이맥의 웹 재조회 큐 워커(queue_worker.py)가 403·429·캡차·UI 검증 실패 등으로
--   멈출 때 마지막 사유·시각을 여기에 한 행으로 남긴다. 밖에서는 토큰 없이
--   `GET /api/air/worker-status` 로 확인한다(개인정보·토큰은 저장하지 않는다).
--   · state       : running(가동·heartbeat) | stopped(멈춤)
--   · reason/detail : 정리된 사유 코드·짧은 문맥(각 120·300자, 토큰 모양 문자열은 [redacted])
--   · stopped_at  : 멈춘 시각(보고에 없으면 보고 시각)
--   · resumed_at  : 마지막으로 running 을 보고한 시각
--   · pending/processing : 보고 시점 큐 상태(모르면 NULL)
--   · reported_at : 마지막 보고 시각(heartbeat 15분 간격) — 오래되면 워커가 조용히 죽은 것
--   워커 한 대뿐이라 worker 를 기본키로 둔다(행 하나).
--   이 함수는 테이블이 없으면 스스로 CREATE TABLE IF NOT EXISTS 로 만든다.
CREATE TABLE IF NOT EXISTS air_worker_status (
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
);
