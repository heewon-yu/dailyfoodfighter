/**
 * 힐튼포숙지도 상단 기준 시각 로직 — 함수 단위 실제 실행 검사.
 *
 *   node tests/hotel-calendar/test-asof-logic.mjs
 *
 * hotel-stay-v29.js 안의 stampMs / asOfStamp / setAsOf 를 그대로 떼어 내 vm 에서 돌려,
 * 스냅숏(06:00)과 D1(10:20) 중 더 최근 것만 상단에 쓰고 더 이른 시각으로는 내리지 않는지 본다.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const code = fs.readFileSync(path.join(repoRoot, 'hotel/assets/hotel-stay-v29.js'), 'utf8');

/** `function name(...) { ... }` 본문을 중괄호 균형으로 떼어 낸다. */
function extract(name) {
  const start = code.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} 함수를 찾는다`);
  let depth = 0;
  for (let i = code.indexOf('{', start); i < code.length; i += 1) {
    if (code[i] === '{') depth += 1;
    else if (code[i] === '}') {
      depth -= 1;
      if (depth === 0) return code.slice(start, i + 1);
    }
  }
  throw new Error(`${name} 본문을 자르지 못했습니다`);
}

const rendered = { asof: [], status: [] };
const asofEl = { textContent: '' };
const statusEl = { textContent: '' };

const sandbox = {
  state: { asOf: '', asOfLive: false },
  HotelApi: { pad: n => (n < 10 ? '0' : '') + n },
  $: sel => (sel === '#data-status' ? statusEl : null),
  $$: sel => (sel === '[data-asof]' ? [asofEl] : []),
  Object,
  Date,
  String,
  Number,
  isFinite,
  console,
  rendered
};

vm.runInNewContext([
  extract('kstStamp'),
  extract('stampMs'),
  extract('asOfStamp'),
  extract('setAsOf')
].join('\n\n'), sandbox, { filename: 'hotel-app-asof.js' });

const { setAsOf, asOfStamp, stampMs } = sandbox;

/* 1) 스냅숏 시각(06:00)으로 시작 — D1 표기가 아니므로 출처 문구 없음 */
setAsOf('2026-12-02 06:00 KST', false);
assert.equal(sandbox.state.asOf, '2026-12-02 06:00 KST');
assert.equal(asofEl.textContent, '2026-12-02 06:00 KST');
assert.equal(statusEl.textContent, '2026-12-02 06:00 KST 기준');

/* 2) 웹큐가 10:20 에 적재 → 상단이 그 시각으로 올라간다 */
setAsOf(asOfStamp('2026-12-03T01:20:00.000Z'), true);
assert.equal(asOfStamp('2026-12-03T01:20:00.000Z'), '2026-12-03 10:20 KST');
assert.equal(sandbox.state.asOf, '2026-12-03 10:20 KST');
assert.equal(asofEl.textContent, '2026-12-03 10:20 KST');
assert.equal(statusEl.textContent, '2026-12-03 10:20 KST 기준 · 웹큐 D1 최신 적재 반영');
assert.equal(sandbox.state.asOfLive, true);

/* 3) 폴링 순서가 뒤바뀌어 예전 값이 늦게 와도 시각이 뒤로 가지 않는다 */
setAsOf('2026-12-03 09:00 KST', true);
assert.equal(sandbox.state.asOf, '2026-12-03 10:20 KST', '더 이른 시각은 무시');
setAsOf('2026-12-02 06:00 KST', false);
assert.equal(asofEl.textContent, '2026-12-03 10:20 KST', '스냅숏 값이 늦게 와도 유지');

/* 4) D1(UTC Z)·KST 문자열을 같은 축으로 비교한다 */
assert.equal(stampMs('2026-12-03 10:20 KST'), stampMs('2026-12-03T01:20:00.000Z'));
assert.equal(stampMs('2026-12-02 06:00 KST') < stampMs('2026-12-03 10:20 KST'), true);

/* 5) D1 이 아직 스냅숏보다 이르면 스냅숏 시각을 그대로 둔다 */
const fresh = {
  state: { asOf: '2026-12-03 06:00 KST', asOfLive: false },
  HotelApi: sandbox.HotelApi,
  $: sel => (sel === '#data-status' ? { textContent: '' } : null),
  $$: () => [{ textContent: '' }],
  Object, Date, String, Number, isFinite, console
};
vm.runInNewContext([extract('kstStamp'), extract('stampMs'), extract('asOfStamp'), extract('setAsOf')].join('\n'), fresh);
fresh.setAsOf(asOfStamp('2026-12-02T21:00:00.000Z'), true);   // 12-03 06:00 KST — 스냅숏과 같은 시각
assert.equal(fresh.state.asOf, '2026-12-03 06:00 KST', '같은 시각이면 그대로');
assert.equal(fresh.state.asOfLive, false, '갱신이 없으면 D1 출처 문구도 붙이지 않는다');

console.log('PASS: 상단 기준 시각은 스냅숏·D1 중 최신 값으로만 올라간다 (실행 검사)');
