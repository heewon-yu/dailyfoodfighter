/**
 * /api/air/worker-status 단위 테스트 — 실제 SQLite(D1 모양)로 돌린다.
 *   node tests/air-d1/test-worker-status.mjs
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MockD1 } from './fake-d1.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

const handler = await import(path.join(repoRoot, 'functions/api/air/worker-status.js'));

let passed = 0;
const failures = [];

function ok(condition, message, detail) {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(message);
  console.error(`FAIL  ${message}`, detail === undefined ? '' : JSON.stringify(detail).slice(0, 400));
}

function eq(actual, expected, message) {
  ok(Object.is(actual, expected) || JSON.stringify(actual) === JSON.stringify(expected), message, { actual, expected });
}

const TOKEN = 'test-ingest-token-value';

function env(db, token = TOKEN) {
  return { AIR_DB: db, AIR_INGEST_TOKEN: token };
}

function post(db, body, token = TOKEN) {
  const init = { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } };
  if (token !== null) init.headers.Authorization = `Bearer ${token}`;
  return new Request('https://dailyfoodfighter.com/api/air/worker-status', init);
}

async function callPost(target, body, token) {
  const response = await handler.onRequestPost({ request: post(target.db, body, token), env: target });
  return { status: response.status, payload: await response.json() };
}

async function callGet(target) {
  const request = new Request('https://dailyfoodfighter.com/api/air/worker-status');
  const response = await handler.onRequestGet({ request, env: target });
  return { status: response.status, payload: await response.json() };
}

// ── 1. 테이블이 없는 새 D1 — 첫 보고가 스스로 테이블을 만들고 저장한다 ───────────
{
  const target = env(new MockD1());
  const first = await callGet(target);
  eq(first.status, 200, '보고 전 GET 은 200');
  eq(first.payload.state, 'unknown', '보고 전 GET 은 state unknown');
  eq(first.payload.reason, null, '보고 전 reason 은 null');

  const stopped = await callPost(target, {
    state: 'stopped',
    reason: 'WORKER_STOP:VERIFICATION_FAILED',
    detail: 'collect exit=3 collected=0',
    pending: 23,
    processing: 0,
    protocol: 1
  });
  eq(stopped.status, 200, '테이블이 없어도 첫 stopped 보고는 200');
  eq(stopped.payload.state, 'stopped', 'stopped 로 저장된다');
  eq(stopped.payload.reason, 'WORKER_STOP:VERIFICATION_FAILED', '사유가 그대로 남는다');
  eq(stopped.payload.pending, 23, '대기 건수가 남는다');

  const read = await callGet(target);
  eq(read.payload.state, 'stopped', 'GET 이 정지 상태를 보여 준다');
  eq(read.payload.processing, 0, 'processing 0 도 남는다');
  ok(typeof read.payload.stopped_at === 'string' && read.payload.stopped_at.length > 10, 'stopped_at 이 채워진다', read.payload);
  ok(/정지/.test(read.payload.message), 'message 에 정지가 드러난다', read.payload.message);
}

// ── 2. running 보고는 멈춤 사유를 지우고 resumed_at 을 남긴다 ─────────────────
{
  const target = env(new MockD1());
  await callPost(target, { state: 'stopped', reason: 'QUEUE_AUTH_FAILED', detail: 'HTTP 403', pending: 5 });
  const running = await callPost(target, { state: 'running', pending: 5, processing: 0 });
  eq(running.payload.state, 'running', 'running 으로 바뀐다');
  eq(running.payload.reason, null, 'running 이면 사유가 지워진다');
  eq(running.payload.stopped_at, null, 'running 이면 stopped_at 이 지워진다');
  ok(typeof running.payload.resumed_at === 'string', 'resumed_at 이 남는다', running.payload);
  ok(/가동 중/.test(running.payload.message), 'message 가 가동 중으로 바뀐다', running.payload.message);
}

// ── 3. 인증 — 토큰 없음·틀림·시크릿 미설정 ─────────────────────────────────
{
  const target = env(new MockD1());
  const noHeader = await callPost(target, { state: 'stopped' }, null);
  eq(noHeader.status, 401, '토큰 없으면 401');

  const wrong = await callPost(target, { state: 'stopped' }, 'x'.repeat(TOKEN.length));
  eq(wrong.status, 403, '길이가 같아도 값이 틀리면 403');

  const noSecret = { AIR_DB: new MockD1(), AIR_INGEST_TOKEN: null };
  const failClosed = await callPost(noSecret, { state: 'stopped' });
  eq(failClosed.status, 503, 'AIR_INGEST_TOKEN 미설정이면 503(fail-closed)');
}

// ── 4. 잘못된 입력은 400 ────────────────────────────────────────────────────
{
  const target = env(new MockD1());
  eq((await callPost(target, { state: 'sleeping' })).status, 400, '알 수 없는 state 는 400');
  eq((await callPost(target, {})).status, 400, 'state 없으면 400');

  const badJson = new Request('https://dailyfoodfighter.com/api/air/worker-status', {
    method: 'POST',
    body: 'not-json',
    headers: { Authorization: `Bearer ${TOKEN}` }
  });
  const response = await handler.onRequestPost({ request: badJson, env: target });
  eq(response.status, 400, '깨진 JSON 은 400');
}

// ── 5. 토큰·개인정보 마스킹과 길이 제한 ─────────────────────────────────────
{
  const target = env(new MockD1());
  const secret = 'sk-LIVE-0123456789abcdefABCDEF0123456789';
  const saved = await callPost(target, {
    state: 'stopped',
    reason: 'collect exit=3 ' .repeat(40),
    detail: `Authorization: Bearer abc.def.ghi token=${secret} ${'9'.repeat(40)}`,
    pending: 1
  });
  eq(saved.status, 200, '긴 사유도 200');
  eq(saved.payload.reason.length, 120, 'reason 은 120자로 잘린다');
  ok(!saved.payload.detail.includes(secret), '토큰 값은 저장·노출되지 않는다', saved.payload.detail);
  ok(saved.payload.detail.includes('[redacted]'), '가린 자리가 표시된다', saved.payload.detail);
  ok(saved.payload.detail.length <= 300, 'detail 은 300자 이하', saved.payload.detail.length);
}

// ── 6. schema.sql 을 먼저 적용한 D1 에서도 같은 결과 ────────────────────────
{
  const db = new MockD1();
  const schema = await import('node:fs').then(fs =>
    fs.readFileSync(path.join(repoRoot, 'functions/api/air/schema.sql'), 'utf8')
  );
  ok(/air_worker_status/.test(schema), 'schema.sql 에 air_worker_status 가 있다');
  const statements = schema
    .split(';')
    .map(line => line.replace(/^\s*(--[^\n]*\n\s*)*/gm, '').trim())
    .filter(line => /^CREATE (TABLE|INDEX|UNIQUE INDEX)/i.test(line));
  for (const statement of statements) db.exec(`${statement};`);

  const target = env(db);
  const saved = await callPost(target, { state: 'stopped', reason: 'VERIFICATION_FAILED' });
  eq(saved.status, 200, 'schema.sql 적용 D1 에서도 200');
  const read = await callGet(target);
  eq(read.payload.reason, 'VERIFICATION_FAILED', 'schema.sql 적용 D1 에서 사유가 읽힌다');
  const writes = db.stats.log.filter(entry => /CREATE TABLE/i.test(entry.sql)).length;
  eq(writes, 0, '테이블이 있으면 CREATE TABLE 을 다시 실행하지 않는다');
}

// ── 7. 메서드 규칙 ─────────────────────────────────────────────────────────
{
  const target = env(new MockD1());
  const response = await handler.onRequest({
    request: new Request('https://dailyfoodfighter.com/api/air/worker-status', { method: 'PUT' }),
    env: target
  });
  eq(response.status, 405, 'GET/POST 외에는 405');
}

console.log(`\n${failures.length ? '실패' : '전부 통과'}: ${passed}개 검사${failures.length ? ` · 실패 ${failures.length}` : ''}`);
if (failures.length) process.exit(1);
