/** Actual successful route-month checks remain fresh even when seat content is unchanged. */
export async function routeMonthFreshness(db, program, origin, destination, month, now = Date.now()) {
  const observed = await db.prepare(`SELECT COUNT(*) AS n, MAX(collected_at) AS latest
    FROM air_award_dates WHERE program = ? AND origin = ? AND destination = ? AND month = ?`)
    .bind(program, origin, destination, month).first();
  const checked = await db.prepare(`SELECT MAX(finished_at) AS latest FROM air_refresh_queue
    WHERE origin = ? AND destination = ? AND month = ? AND status = 'done'
      AND COALESCE(note, '') NOT LIKE 'skipped_fresh%'`)
    .bind(origin, destination, month).first();
  let latest = null;
  for (const value of [observed?.latest, checked?.latest]) {
    const at = value ? Date.parse(String(value)) : NaN;
    if (Number.isFinite(at) && (latest === null || at > Date.parse(latest))) latest = String(value);
  }
  const hours = latest === null ? null : (now - Date.parse(latest)) / 36e5;
  return { rows: Number.isFinite(observed?.n) ? observed.n : 0, collected_at: latest,
    hours: hours === null ? null : Math.round(hours * 10) / 10,
    fresh: hours !== null && hours <= 2 };
}
