/**
 * 마일지도(/air/) — 노선-월 카드 (2026-12-27, D1 rows_read 절감)
 *
 * D1 은 '읽은 행 수'로 과금한다. 좌석 표(air_award_dates)는 노선-월 하나가 약 60행이라
 * 한 달 화면이 6천 행을 읽었다. 카드(air_scope_cards)는 그 60행을 JSON 한 칸에 담은 1행이다.
 *
 *  · 쓰기: POST /api/air/routes 가 좌석·이력과 **같은 batch(트랜잭션)** 에서 카드를 다시 만든다.
 *    원본은 언제나 air_award_dates 이고 카드는 거기서 만든 사본이다.
 *  · 읽기: 카드 표가 없거나 덜 채워졌으면 null 을 돌려주고, 부르는 쪽이 원본 표를 읽는다.
 *  · 처음 채우기: functions/api/air/scope-cards.sql
 */

/** 카드 body 배열의 칸 순서. 순서를 바꾸면 카드를 모두 다시 만들어야 한다. */
const FIELDS = [
  'program', 'departure_date', 'cabin', 'status', 'seat_count', 'points', 'first_combined',
  'operating_status', 'availability_type', 'source', 'source_updated_at', 'collected_at', 'updated_at'
];
const SQL_CHUNK = 25;

export const cardKey = ({ origin, destination, month }) => `${origin}-${destination}-${month}`;

/** 방금 넣은 이력(MAX(id)) 한 건으로 그 노선-월 카드를 다시 만드는 문장. 이력 INSERT 뒤에 실행한다. */
export function cardRefreshStatement(db) {
  return db.prepare(
    `INSERT INTO air_scope_cards
       (month, origin, destination, n, run_id, collected_at, received_at,
        checked_run_id, checked_at, content_run_id, content_at, body)
     WITH latest AS MATERIALIZED (
       SELECT r.*,
              (r.program = 'KE_SKYPASS' AND COALESCE(r.actor, '') LIKE 'full-scope:%') AS checked,
              (r.program = 'KE_SKYPASS' AND (r.upserted > 0 OR r.pruned > 0)) AS content,
              (SELECT json_group_array(json_array(${FIELDS.join(', ')}) ORDER BY departure_date, cabin, program)
                 FROM air_award_dates a
                WHERE a.origin = r.origin AND a.destination = r.destination AND a.month = r.month) AS body
         FROM air_ingest_runs r
        WHERE r.id = (SELECT MAX(id) FROM air_ingest_runs)
     )
     SELECT month, origin, destination, json_array_length(body), id, collected_at, received_at,
            CASE WHEN checked THEN id END, CASE WHEN checked THEN collected_at END,
            CASE WHEN content THEN id END, CASE WHEN content THEN collected_at END, body
       FROM latest
      WHERE true
     ON CONFLICT (month, origin, destination) DO UPDATE SET
       n = excluded.n,
       run_id = excluded.run_id,
       collected_at = MAX(collected_at, excluded.collected_at),
       received_at = excluded.received_at,
       checked_run_id = COALESCE(excluded.checked_run_id, checked_run_id),
       checked_at = CASE WHEN checked_at > excluded.checked_at THEN checked_at
                         ELSE COALESCE(excluded.checked_at, checked_at) END,
       content_run_id = COALESCE(excluded.content_run_id, content_run_id),
       content_at = CASE WHEN content_at > excluded.content_at THEN content_at
                         ELSE COALESCE(excluded.content_at, content_at) END,
       body = excluded.body`
  );
}

/** 카드 표가 아직 없는 DB 에서 난 오류인가. */
export const isCardTableError = err => /air_scope_cards/.test(String(err));

/** 카드 1행 → air_award_dates 를 SELECT * 한 것과 같은 모양의 행들(출발일·등급 순). */
export function cardRows(card) {
  return JSON.parse(card.body).map(values => {
    const row = { origin: card.origin, destination: card.destination, month: card.month };
    FIELDS.forEach((field, i) => { row[field] = values[i]; });
    return row;
  });
}

/** 요청한 노선-월의 카드. 없는 노선-월은 Map 에 없다. 카드 표를 못 읽으면 null. */
export async function readScopeCards(db, scopes) {
  const cards = new Map();
  try {
    for (let i = 0; i < scopes.length; i += SQL_CHUNK) {
      const chunk = scopes.slice(i, i + SQL_CHUNK);
      const { results } = await db.prepare(
        `WITH wanted(month, origin, destination) AS (VALUES ${chunk.map(() => '(?, ?, ?)').join(', ')})
         SELECT c.month, c.origin, c.destination, c.checked_at, c.body
           FROM wanted AS w CROSS JOIN air_scope_cards AS c
          WHERE c.month = w.month AND c.origin = w.origin AND c.destination = w.destination`
      ).bind(...chunk.flatMap(s => [s.month, s.origin, s.destination])).all();
      for (const card of results || []) cards.set(cardKey(card), card);
    }
    return cards;
  } catch (err) {
    return null;
  }
}

/**
 * 한 달의 모든 행(출발일·출발지·도착지·등급 순 — 원본 표 ORDER BY 와 같은 순서).
 * 카드 행 수 합이 월별 집계(air_month_summary.total)와 다르면 덜 채워진 것이므로 null.
 */
export async function readMonthRows(db, month) {
  try {
    const summary = await db.prepare('SELECT total FROM air_month_summary WHERE month = ?').bind(month).first();
    if (!summary) return null;
    const { results } = await db.prepare(
      'SELECT month, origin, destination, n, body FROM air_scope_cards WHERE month = ? ORDER BY origin, destination'
    ).bind(month).all();
    const cards = results || [];
    if (cards.reduce((sum, card) => sum + card.n, 0) !== summary.total) return null;
    /* 카드는 (출발지, 도착지) 순, 카드 안은 (출발일, 등급) 순이므로 날짜별로 담기만 하면 정렬이 끝난다. */
    const byDate = new Map();
    for (const card of cards) {
      for (const row of cardRows(card)) {
        const bucket = byDate.get(row.departure_date);
        if (bucket) bucket.push(row);
        else byDate.set(row.departure_date, [row]);
      }
    }
    return [...byDate.keys()].sort().flatMap(date => byDate.get(date));
  } catch (err) {
    return null;
  }
}

/** 이력 id 창 (from, to] 에 마지막 업로드가 든 노선-월 — 색인만 읽는다. 준비 전이면 null. */
export async function readChangedCards(db, from, to) {
  try {
    const ready = await db.prepare("SELECT 1 AS ok FROM air_shared_results WHERE key = 'cards-ready'").first();
    if (!ready) return null;
    const { results } = await db.prepare(
      `SELECT origin, destination, month, collected_at, received_at,
              CASE WHEN checked_run_id > ? THEN checked_at END AS checked_at,
              CASE WHEN content_run_id > ? THEN content_at END AS content_at
         FROM air_scope_cards
        WHERE run_id > ? AND run_id <= ?`
    ).bind(from, from, from, to).all();
    return results || [];
  } catch (err) {
    return null;
  }
}

/* ── 모든 접속 지점이 함께 쓰는 계산 결과(1행). 엣지 캐시는 데이터센터마다 따로라서 둔다. ── */

export async function readShared(db, key, gen) {
  try {
    const row = await db.prepare('SELECT gen, body FROM air_shared_results WHERE key = ?').bind(key).first();
    return row && row.gen === gen ? JSON.parse(row.body) : null;
  } catch (err) {
    return null;
  }
}

export async function writeShared(db, key, gen, value) {
  try {
    await db.prepare(
      `INSERT INTO air_shared_results (key, gen, body) VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET gen = excluded.gen, body = excluded.body
       WHERE excluded.gen > air_shared_results.gen`
    ).bind(key, gen, JSON.stringify(value)).run();
  } catch (err) {
    /* 저장 실패는 응답에 영향을 주지 않는다. */
  }
}
