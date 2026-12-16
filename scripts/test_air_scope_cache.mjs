// Offline D1/edge replay: node scripts/test_air_scope_cache.mjs
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { onRequestGet } from '../functions/api/air/routes.js';

const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../functions/api/air/schema.sql', import.meta.url), 'utf8'));
const cache = new Map();
globalThis.caches = { default: {
  async match(req) { return cache.get(req.url)?.clone(); },
  async put(req, res) { cache.set(req.url, res.clone()); }
}};
let seatRows = 0;
const AIR_DB = { prepare(sql) {
  const read = args => {
    const rows = db.prepare(sql).all(...args);
    if (/SELECT \* FROM air_award_dates/i.test(sql)) seatRows += rows.length;
    return rows;
  };
  return { first: async () => read([])[0], bind(...args) {
    return { all: async () => ({ results: read(args) }) };
  }};
}};
const codes = Array.from({length: 25}, (_, i) => 'A' + String.fromCharCode(65+i) + 'A');
const set = (...a) => a.map(c => 'ICN-' + c + '-2027-05').join(',');
const request = (scopes, extra = '') => onRequestGet({
  request: new Request('https://air.test/api/air/routes?scopes=' + scopes + extra),
  env: { AIR_DB }
});
const put = db.prepare(`INSERT INTO air_award_dates
  (origin,destination,departure_date,month,cabin,status,collected_at,updated_at)
  VALUES ('ICN',?,?,'2027-05',?,?,?,?)`);
const add = db.prepare(`INSERT INTO air_ingest_runs
  (origin,destination,month,collected_at,received_at,actor)
  VALUES ('ICN',?,'2027-05',?,?,?)`);
const first = '2026-12-16T10:00:00.000Z';
const second = '2026-12-17T03:00:00.000Z';
for (const c of codes) {
  add.run(c, first, first, 'full-scope:test');
  for (let day=1;day<=31;day++) for (const cabin of ['first','business']) {
    put.run(c, '2027-05-'+String(day).padStart(2,'0'), cabin, 'available', first, first);
  }
}
const firstRead = await (await request(set(...codes))).json();
assert.equal(firstRead.items.length, 1550);
assert.equal(seatRows, 1550);

// Complete warming the last five entries after the first request's cache-call budget.
await request(set(...codes.slice(20)));

// A different scope order and an unrelated upload must not reread the same calendars.
add.run('ZZZ', second, second, 'full-scope:test');
seatRows = 0;
const reordered = await (await request(set(...codes.toReversed()))).json();
assert.deepEqual(reordered.items, firstRead.items);
assert.deepEqual(reordered.scopes, set(...codes.toReversed()).split(','));
assert.equal(seatRows, 0, 'unrelated upload should not reread any calendar rows');

// A no-op complete run still updates the check time; only that scope is reread.
add.run(codes[0], second, second, 'full-scope:test');
seatRows = 0;
const check = await (await request(set(...codes))).json();
assert.equal(seatRows, 62);
assert.equal(check.items[0].collected_at, second);
assert.equal(check.items.at(-1).collected_at, first);

// A subsequent empty scope is a valid result, not a fallback to its stale rows.
db.prepare('DELETE FROM air_award_dates WHERE destination=?').run(codes[0]);
add.run(codes[0], second, second, 'partial:test');
const pruned = await (await request(set(...codes))).json();
assert.equal(pruned.items.length, 1488);
const forced = await (await request(set(...codes), '&fresh=1')).json();
assert.deepEqual(pruned, forced);

// A missing cache must retain the existing behavior.
delete globalThis.caches;
assert.deepEqual(await (await request(set(...codes))).json(), forced);
console.log('scope cache: response parity, reorder, unrelated ingest, no-op freshness, prune, bypass and no cache passed');
