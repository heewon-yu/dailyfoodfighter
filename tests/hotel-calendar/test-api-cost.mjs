import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MockD1 } from '../air-d1/fake-d1.mjs';
import { ensureSchema } from '../../functions/_lib/hotel-calendar.js';
import { onRequestGet as getCalendar } from '../../functions/api/hotel/calendar.js';

const db = new MockD1();
db.exec(fs.readFileSync(new URL('../../functions/api/hotel/schema.sql', import.meta.url), 'utf8'));
await ensureSchema(db);
db.db.prepare(`INSERT INTO hotel_master(hotel_code,name,brand,city) VALUES(?,?,?,?)`)
  .run('SELCICI', 'Conrad Seoul', 'co', 'Seoul');

const insert = db.db.prepare(`INSERT INTO hotel_calendar_observations
  (hotel_code,stay_date,month,adults,rooms,points,reward_type,cash_krw,extra_krw,
   value_per_point,currency,tax_included,source,observed_at,updated_at)
  VALUES(?,?,?,?,1,?,'standard',?,0,?,'KRW',1,'TEST',?,?)`);
const observed = new Date().toISOString();
for (let day = 1; day <= 31; day += 1) {
  const date = `2027-01-${String(day).padStart(2, '0')}`;
  insert.run('SELCICI', date, '2027-01', 2, 80000, 640000, 8, observed, observed);
}

db.resetStats();
const response = await getCalendar({
  request: new Request('https://dailyfoodfighter.com/api/hotel/calendar?hotelCode=SELCICI&month=2027-01&adults=2'),
  env: { HOTEL_DB: db }
});
assert.equal(response.status, 200);
const payload = await response.json();
assert.equal(payload.ok, true);
assert.equal(payload.hotelCode, 'SELCICI');
assert.equal(payload.days.length, 31);
assert.equal(payload.counts.days, 31);
assert.equal(payload.counts.withCash, 31);
assert.equal(payload.freshness.fresh_policy, 'rolling_12h');
assert.ok(!Object.hasOwn(payload, 'queue'));
assert.ok(db.stats.log.every(entry => !entry.sql.includes('requested_at >=')));

// 호텔 1곳·1개월 범위만 읽어야 하며 전체 마스터/달력 스캔으로 커지면 실패한다.
assert.ok(db.stats.rowsReturned <= 40, `rows returned must stay scoped: ${db.stats.rowsReturned}`);
assert.ok(db.stats.rowsScanned <= 100, `rows scanned must stay bounded: ${db.stats.rowsScanned}`);
assert.ok(db.stats.log.some(entry => entry.sql.includes('idx_hotel_cal_month') || entry.sql.includes('hotel_calendar_observations')));

console.log(`PASS: hotel month API scoped cost (returned=${db.stats.rowsReturned}, scanned=${db.stats.rowsScanned})`);


const { onRequestGet: getQueue } = await import('../../functions/api/hotel/refresh-queue.js');
const authenticated = new Request('https://dailyfoodfighter.test/api/hotel/refresh-queue',
  { headers: { Authorization: 'Bearer offline-test-token' } });
const broken = message => ({ prepare() { throw new Error(message); } });
const quota = await getQueue({ request: authenticated,
  env: { HOTEL_DB: broken('D1_DAILY_READ_LIMIT'), HOTEL_INGEST_TOKEN: 'offline-test-token' } });
assert.equal(quota.status, 503);
const quotaBody = await quota.json();
assert.equal(quotaBody.error, 'd1_daily_quota');
assert.equal(quotaBody.retry_at.slice(11), '00:00:00.000Z');
assert.ok(Number(quota.headers.get('retry-after')) > 0);
const transient = await getQueue({ request: authenticated,
  env: { HOTEL_DB: broken('Temporary unavailable'), HOTEL_INGEST_TOKEN: 'offline-test-token' } });
assert.equal(transient.status, 500);
assert.equal((await transient.json()).error, 'queue_unavailable');
console.log('PASS: exact daily quota is distinct from an ordinary queue error');
