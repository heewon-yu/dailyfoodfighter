// Read-only activity list. No crawler, queue, writes, or deployment per refresh.
import { cacheKeyUrl } from '../../_lib/air-cache.js';
import { FRESH_HOURS } from '../../_lib/air-refresh-freshness.js';
import { json } from '../../_shared/http.js';

const DAY_MS = 86400000;
const KST_MS = 9 * 3600000;
const RUN_WINDOW = 800;
const TTL = 300;

export function kstWindow(now) {
  const date = new Date(now + KST_MS).toISOString().slice(0, 10);
  const start = Date.parse(date + 'T00:00:00+09:00');
  const cutoff = now - FRESH_HOURS * 3600000;
  return { date, now, cutoff, queueStart: new Date(cutoff).toISOString(), dailyStart: new Date(start).toISOString(),
    start: new Date(Math.min(start, cutoff)).toISOString(), end: new Date(start + DAY_MS).toISOString(),
    ttl: Math.max(1, Math.min(TTL, Math.floor((start + DAY_MS - now) / 1000))) };
}

// Only publish the named fields in SELECT. Queue requests/IDs, actor, notes and
// errors remain private. A queue completion counts only if its own run is proven.
export const SQL = `
WITH recent AS (
  SELECT id, origin, destination, month, collected_at, received_at, upserted, actor
  FROM air_ingest_runs
  WHERE id > ? AND id <= ? AND program = 'KE_SKYPASS'
    AND received_at >= ? AND received_at < ?
    AND datetime(collected_at) >= datetime(?) AND datetime(collected_at) < datetime(?)
    AND actor LIKE 'full-scope:%'
    AND origin NOT IN ('CNX','MEL') AND destination NOT IN ('CNX','MEL')
), matched AS MATERIALIZED (
  SELECT r.*, (SELECT q.status FROM air_refresh_queue q
              WHERE q.origin = r.origin AND q.destination = r.destination AND q.month = r.month
                AND q.started_at IS NOT NULL AND q.started_at <= r.received_at
                AND (q.finished_at >= r.received_at OR q.finished_at IS NULL)
              ORDER BY q.requested_at DESC, q.id DESC LIMIT 1) AS queue_status
  FROM recent r
), ranked AS (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY origin, destination, month,
                                  CASE WHEN queue_status = 'done' THEN 1 ELSE 0 END
                             ORDER BY received_at DESC, id DESC) AS rn
  FROM matched
  WHERE (queue_status = 'done' AND datetime(collected_at) >= datetime(?)) OR (queue_status IS NULL
    AND received_at >= ? AND datetime(collected_at) >= datetime(?))
), scopes AS MATERIALIZED (
  SELECT DISTINCT origin, destination, month FROM ranked WHERE rn = 1
), seats AS MATERIALIZED (
  SELECT s.origin, s.destination, s.month,
    MIN(CASE WHEN a.cabin = 'business' AND a.status = 'available' THEN a.departure_date END) AS business_date,
    MIN(CASE WHEN a.cabin = 'first' AND a.status = 'available' THEN a.departure_date END) AS first_date,
    MAX(CASE WHEN a.cabin = 'business' AND a.status = 'unavailable' THEN 1 ELSE 0 END) AS business_seen,
    MAX(CASE WHEN a.cabin = 'first' AND a.status = 'unavailable' THEN 1 ELSE 0 END) AS first_seen,
    MAX(CASE WHEN a.cabin = 'first' AND a.status = 'available' AND a.first_combined = 1 THEN 1 ELSE 0 END) AS first_combined
  FROM scopes s LEFT JOIN air_award_dates a
    ON a.origin = s.origin AND a.destination = s.destination AND a.month = s.month
       AND a.program = 'KE_SKYPASS' AND a.departure_date >= ?
  GROUP BY s.origin, s.destination, s.month
)
SELECT r.origin, r.destination, r.month, r.collected_at AS checked_at,
       CASE WHEN r.queue_status = 'done' THEN 'queue'
            WHEN r.actor = 'full-scope:near-term-first' THEN 'near_term_first'
            ELSE 'collection' END AS source,
       (r.upserted > 0) AS rows_written,
       s.business_date, s.first_date, s.business_seen, s.first_seen, s.first_combined
FROM ranked r JOIN seats s USING (origin,destination,month)
WHERE r.rn = 1 ORDER BY r.received_at DESC, r.id DESC
`;

export async function loadToday(db, window) {
  const head = await db.prepare('SELECT MAX(id) AS id FROM air_ingest_runs').first();
  const max = Number(head?.id) || 0;
  const min = Math.max(0, max - RUN_WINDOW);
  const { results = [] } = await db.prepare(SQL)
    .bind(min, max, window.start, window.end, window.start, window.end, window.queueStart, window.dailyStart, window.dailyStart, window.date).all();
  let partial = false;
  if (min > 0) {
    const edge = await db.prepare('SELECT received_at FROM air_ingest_runs WHERE id <= ? ORDER BY id DESC LIMIT 1')
      .bind(min).first();
    partial = Boolean(edge?.received_at && edge.received_at >= window.start);
  }
  return { ok: true, date: window.date, partial, items: results };
}

function respond(data, w) {
  return json({ ...data, items: data.items.filter(row => {
    if (row.source !== 'queue') return true;
    const ms = Date.parse(row.checked_at);
    return ms > w.cutoff && ms <= w.now;
  }) }, 200, 'no-store');
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ ok: false }, 405);
  if (!env?.AIR_DB) return json({ ok: false, error: 'database_unavailable' }, 503);
  const window = kstWindow(Date.now());
  // Fixed day key; arbitrary params and collector updates do not bust this cache.
  const key = new Request(cacheKeyUrl(request, 'today-seats-rolling-v1', window.date));
  const cache = globalThis.caches?.default;
  try {
    const hit = await cache?.match(key);
    if (hit) return respond(await hit.json(), window);
  } catch { /* cache unavailable: keep the D1 path */ }
  try {
    const data = await loadToday(env.AIR_DB, window);
    if (cache) {
      const copy = json(data, 200, `public, max-age=${window.ttl}`);
      const write = cache.put(key, copy).catch(() => {});
      if (context.waitUntil) context.waitUntil(write);
      else await write;
    }
    return respond(data, window);
  } catch {
    return json({ ok: false, error: 'updates_unavailable' }, 503);
  }
}
