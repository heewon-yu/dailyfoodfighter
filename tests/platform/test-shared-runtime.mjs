import assert from 'node:assert/strict';
import { authorizeBearer, constantTimeEqual } from '../../functions/_shared/auth.js';
import { json, methodNotAllowed, readJson } from '../../functions/_shared/http.js';
import { anonymizedRequester } from '../../functions/_shared/requester.js';
import { kstDate, kstMonth, sinceIso } from '../../functions/_shared/time.js';
import { iata, integerInRange, isoDate, isoMonth } from '../../functions/_shared/validation.js';
import { onRequest as macroRequest } from '../../functions/api/macro.js';
import { onRequestGet as mapVideoStatus } from '../../functions/api/map/video-status.js';

assert.equal(constantTimeEqual('same-token', 'same-token'), true);
assert.equal(constantTimeEqual('same-token', 'wrong-token'), false);
assert.equal(constantTimeEqual('short', 'shorter'), false);

const token = 'test-token-not-a-secret';
const authorized = authorizeBearer(
  new Request('https://example.test', { headers: { Authorization: `Bearer ${token}` } }),
  { HOTEL_INGEST_TOKEN: token, AIR_INGEST_TOKEN: 'fallback' },
  ['HOTEL_INGEST_TOKEN', 'AIR_INGEST_TOKEN']
);
assert.equal(authorized.response, undefined);

for (const [request, env, expected] of [
  [new Request('https://example.test'), {}, 503],
  [new Request('https://example.test'), { AIR_INGEST_TOKEN: token }, 401],
  [new Request('https://example.test', { headers: { Authorization: 'Bearer wrong' } }), { AIR_INGEST_TOKEN: token }, 403]
]) {
  const result = authorizeBearer(request, env, ['AIR_INGEST_TOKEN']);
  assert.equal(result.response.status, expected);
}

const response = json({ ok: true }, 201, 'public, max-age=60', { 'X-Test': 'yes' });
assert.equal(response.status, 201);
assert.equal(response.headers.get('cache-control'), 'public, max-age=60');
assert.equal(response.headers.get('x-test'), 'yes');
assert.deepEqual(await response.json(), { ok: true });
assert.equal(methodNotAllowed('GET, POST').headers.get('allow'), 'GET, POST');
assert.deepEqual((await readJson(new Request('https://example.test', { method: 'POST', body: '{"ok":1}' }))).value, { ok: 1 });
assert.equal((await readJson(new Request('https://example.test', { method: 'POST', body: '{' }))).response.status, 400);

assert.equal(iata(' icn '), 'ICN');
assert.equal(iata('IC'), null);
assert.equal(isoMonth('2027-01'), '2027-01');
assert.equal(isoMonth('2027-13'), null);
assert.equal(isoDate('2027-01-02'), '2027-01-02');
assert.equal(integerInRange('2', 1, 1, 8), 2);
assert.equal(integerInRange('99', 1, 1, 8), 1);
assert.equal(kstDate('2026-12-02T15:00:00Z'), '2026-12-03');
assert.equal(kstMonth('2026-12-02T15:00:00Z'), '2026-12');
assert.equal(sinceIso(30, Date.parse('2026-12-03T00:30:00Z')), '2026-12-03T00:00:00.000Z');

const requester = await anonymizedRequester(
  new Request('https://example.test', { headers: { 'CF-Connecting-IP': '203.0.113.1' } }),
  'test'
);
assert.match(requester, /^ip:[a-f0-9]{12}$/);
assert.equal(requester.includes('203.0.113.1'), false);

const macroMethod = await macroRequest({ request: new Request('https://example.test/api/macro', { method: 'POST' }) });
assert.equal(macroMethod.status, 405);
assert.equal(macroMethod.headers.get('allow'), 'GET');
assert.equal(macroMethod.headers.get('access-control-allow-origin'), '*');

const mapInvalid = await mapVideoStatus({ request: new Request('https://example.test/api/map/video-status?ids=bad'), env: {} });
assert.equal(mapInvalid.status, 400);
assert.equal(mapInvalid.headers.get('x-content-type-options'), 'nosniff');
assert.equal(mapInvalid.headers.get('cache-control'), 'public, max-age=0, s-maxage=0');

console.log('PASS: shared runtime contracts');
