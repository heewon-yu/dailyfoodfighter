-- 노선-월 카드: 좌석 표의 노선-월(약 60행)을 JSON 1행으로 묶은 사본. 설명은 functions/_lib/air-scope-cards.js
-- 여러 번 실행해도 안전하다. 순서: ① 표 만들기 → ② 새 코드 배포 → ③ 채우기 → ④ 준비 표시

-- ① 표 만들기
CREATE TABLE IF NOT EXISTS air_scope_cards (
  month          TEXT    NOT NULL,
  origin         TEXT    NOT NULL,
  destination    TEXT    NOT NULL,
  n              INTEGER NOT NULL,   -- body 에 담긴 좌석 행 수
  run_id         INTEGER NOT NULL,   -- 마지막 업로드의 air_ingest_runs.id (이력이 지워졌으면 0)
  collected_at   TEXT,
  received_at    TEXT,
  checked_run_id INTEGER,            -- 마지막 완전 조회
  checked_at     TEXT,
  content_run_id INTEGER,            -- 마지막으로 내용이 바뀐 업로드
  content_at     TEXT,
  body           TEXT    NOT NULL,   -- [[program, departure_date, cabin, …], …]
  PRIMARY KEY (month, origin, destination)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS idx_air_scope_cards_run
  ON air_scope_cards (run_id, collected_at, received_at, checked_run_id, checked_at, content_run_id, content_at);

CREATE TABLE IF NOT EXISTS air_shared_results (
  key  TEXT PRIMARY KEY,
  gen  INTEGER NOT NULL,
  body TEXT NOT NULL
) WITHOUT ROWID;

-- ③ 채우기 (좌석 표를 한 번 읽는다. 새 코드가 이미 만든 카드는 건드리지 않는다)
INSERT OR IGNORE INTO air_scope_cards
  (month, origin, destination, n, run_id, collected_at, received_at,
   checked_run_id, checked_at, content_run_id, content_at, body)
SELECT s.month, s.origin, s.destination, s.n, COALESCE(r.run_id, 0), COALESCE(r.collected_at, s.collected_at),
       r.received_at, r.checked_run_id, r.checked_at, r.content_run_id, r.content_at, s.body
  FROM (SELECT month, origin, destination, COUNT(*) AS n, MAX(collected_at) AS collected_at,
               json_group_array(json_array(program, departure_date, cabin, status, seat_count, points,
                 first_combined, operating_status, availability_type, source, source_updated_at,
                 collected_at, updated_at) ORDER BY departure_date, cabin, program) AS body
          FROM air_award_dates GROUP BY month, origin, destination) s
  LEFT JOIN (SELECT month, origin, destination, MAX(id) AS run_id,
                    MAX(collected_at) AS collected_at, MAX(received_at) AS received_at,
                    MAX(CASE WHEN program = 'KE_SKYPASS' AND actor LIKE 'full-scope:%' THEN id END) AS checked_run_id,
                    MAX(CASE WHEN program = 'KE_SKYPASS' AND actor LIKE 'full-scope:%' THEN collected_at END) AS checked_at,
                    MAX(CASE WHEN program = 'KE_SKYPASS' AND (upserted > 0 OR pruned > 0) THEN id END) AS content_run_id,
                    MAX(CASE WHEN program = 'KE_SKYPASS' AND (upserted > 0 OR pruned > 0) THEN collected_at END) AS content_at
               FROM air_ingest_runs GROUP BY month, origin, destination) r
    ON r.month = s.month AND r.origin = s.origin AND r.destination = s.destination;

-- ④ 준비 표시 (이때부터 한 달 조회와 /api/air/changes 가 카드를 쓴다)
INSERT OR REPLACE INTO air_shared_results (key, gen, body) VALUES ('cards-ready', 1, '1');
