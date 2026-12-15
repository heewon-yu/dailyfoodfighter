// Read only rows that the existing queue worker already stored; no schema changes.
import { FRESH_HOURS, json } from '../../_lib/hotel-calendar.js';

const DAY = 86400000;
const KST_OFFSET = 32400000;
const ROW_LIMIT = 1200;
const QUEUE_LIMIT = 400;
const TTL = 300;

export function dayWindow(now) {
  const date = new Date(now + KST_OFFSET).toISOString().slice(0, 10);
  const startMs = Date.parse(date + 'T00:00:00+09:00');
  const cutoff = now - FRESH_HOURS * 3600000;
  return { date, now, cutoff, start: new Date(cutoff).toISOString(), end: new Date(now + 1).toISOString(),
    ttl: Math.max(1, Math.min(TTL, Math.floor((startMs + DAY - now) / 1000))) };
}

export const observationsSql = `SELECT hotel_code, month, adults, stay_date, points, reward_type,
  observed_at, updated_at, source FROM hotel_calendar_observations
  WHERE observed_at >= ? AND observed_at < ?
  ORDER BY observed_at DESC LIMIT ?`;
export const queueSql = `SELECT hotel_code, month, adults, status, started_at, finished_at, note
  FROM hotel_refresh_queue ORDER BY id DESC LIMIT ?`;

function scope(row) {
  return [row.hotel_code, row.month, row.adults].join('|');
}

export function summarize(rows, jobs, date) {
  const receipts = new Map();
  for (const job of jobs) {
    // 'done' also covers skipped and pruned; only the worker's ingest receipt is evidence.
    if (job.status !== 'done' || !/^days=[1-9]\d* standard=/.test(job.note || '')) continue;
    const start = Date.parse(job.started_at), finish = Date.parse(job.finished_at);
    if (!Number.isFinite(start) || !Number.isFinite(finish) || finish < start) continue;
    const key = scope(job);
    if (!receipts.has(key)) receipts.set(key, []);
    receipts.get(key).push({ start, finish });
  }
  const out = new Map();
  for (const row of rows) {
    if (row.source !== 'HILTON_CDP' || row.stay_date < date || row.stay_date.slice(0, 7) !== row.month ||
        !/^[A-Z0-9]{7}$/.test(row.hotel_code) || !/^[1-9]\d{3}-\d{2}$/.test(row.month) ||
        !['standard', 'premium', 'sold_out'].includes(row.reward_type)) continue;
    const key = scope(row);
    const observed = Date.parse(row.observed_at), stored = Date.parse(row.updated_at);
    if (!receipts.get(key)?.some(r => r.start <= observed && observed <= stored && stored <= r.finish)) continue;
    let card = out.get(key);
    // SQL is newest-first; never mix two observations or claim a month was sold out.
    if (card && row.observed_at !== card.observedAt) continue;
    if (!card) {
      card = { hotelCode: row.hotel_code, month: row.month, adults: row.adults,
        observedAt: row.observed_at, standard: false, premium: false, points: null, checkIn: null, firstDate: row.stay_date };
      out.set(key, card);
    }
    if (row.stay_date < card.firstDate) card.firstDate = row.stay_date;
    if (row.reward_type === 'sold_out') continue;
    card[row.reward_type] = true;
    const points = Number(row.points);
    // Show one exact observation, not a month minimum if the bounded read cut the month short.
    if (!card.checkIn || row.stay_date < card.checkIn) {
      card.checkIn = row.stay_date;
      card.points = Number.isSafeInteger(points) && points > 0 ? points : null;
      card.rewardType = row.reward_type;
    }
  }
  return Array.from(out.values(), ({ firstDate, ...card }) => ({ ...card, checkIn: card.checkIn || firstDate }));
}

export async function loadToday(db, w) {
  const result = await db.prepare(observationsSql).bind(w.start, w.end, ROW_LIMIT + 1).all();
  const rows = result.results || [];
  if (!rows.length) return { ok: true, date: w.date, items: [], partial: false };
  const queue = (await db.prepare(queueSql).bind(QUEUE_LIMIT + 1).all()).results || [];
  const edge = queue[QUEUE_LIMIT];
  const partial = rows.length > ROW_LIMIT || Boolean(edge && edge.started_at && Date.parse(edge.started_at) >= Date.parse(w.start));
  return { ok: true, date: w.date, partial, items: summarize(rows.slice(0, ROW_LIMIT), queue.slice(0, QUEUE_LIMIT), w.date) };
}

function respond(data, w) {
  return json({ ...data, items: data.items.filter(row => {
    const ms = Date.parse(row.observedAt);
    return ms > w.cutoff && ms <= w.now;
  }) }, 200, 'no-store');
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'GET') return json({ ok: false, error: 'method_not_allowed' }, 405, 'no-store');
  if (!env?.HOTEL_DB) return json({ ok: false, error: 'database_unavailable' }, 503, 'no-store');
  const w = dayWindow(Date.now());
  const key = new URL(request.url);
  key.search = 'hotel-today-rolling-v1=' + w.date;
  const cache = globalThis.caches?.default;
  try {
    const hit = await cache?.match(new Request(key));
    if (hit) return respond(await hit.json(), w);
  } catch { /* Edge cache is optional. */ }
  try {
    const data = await loadToday(env.HOTEL_DB, w);
    if (cache) {
      const write = cache.put(new Request(key), json(data, 200, 'public, max-age=' + w.ttl)).catch(() => {});
      if (context.waitUntil) context.waitUntil(write); else await write;
    }
    return respond(data, w);
  } catch {
    return json({ ok: false, error: 'updates_unavailable' }, 503, 'no-store');
  }
}
