-- 2026-12-10 D1 rows_read 절감 — 정렬(ORDER BY)을 인덱스로 만족시키고
-- 큐 상태 집계를 '최근 행만 읽게' 한다. 전부 IF NOT EXISTS 라 재실행 시 쓰기는 0행이다.
-- 아래 첫 두 문장은 같은 인덱스의 중복 실행이 아니라 조회 형태가 다른 별도 인덱스다.
-- 운영에서 DROP 후 재생성하면 각각 기존 air_award_dates 전체를 다시 쓰므로 삭제·재생성하지 않는다.
--
--  · idx_air_award_month_order
--      routes?month=YYYY-MM 의 ORDER BY departure_date, origin, destination, cabin
--      → 인덱스 순서 그대로 LIMIT 까지 읽고 끝난다(정렬용 임시 B-TREE 제거).
--  · idx_air_award_route_month_order
--      routes?origin&destination&month 의 같은 ORDER BY.
--  · idx_air_refresh_queue_status_finished
--      counts() 의 status='done'/'failed' AND finished_at >= ? — 끝난 행 전체(수백~수천)가
--      아니라 최근 24시간 행만 읽는다.
CREATE INDEX IF NOT EXISTS idx_air_award_month_order
  ON air_award_dates (month, departure_date, origin, destination, cabin);

CREATE INDEX IF NOT EXISTS idx_air_award_route_month_order
  ON air_award_dates (origin, destination, month, departure_date, cabin);

CREATE INDEX IF NOT EXISTS idx_air_refresh_queue_status_finished
  ON air_refresh_queue (status, finished_at);

-- 방문자(요청자 해시)별 레이트 리밋 조회 — 10분·24시간 건수를 한 번에 센다.
-- /api/air/refresh-request 의 INSERT 직전 조회가 이 인덱스를 쓴다.
CREATE INDEX IF NOT EXISTS idx_air_refresh_queue_requester
  ON air_refresh_queue (requester, requested_at);
