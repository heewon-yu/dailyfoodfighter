/**
 * 힐튼포숙지도 상단 '기준 시각' — hotels.json 스냅샷 + D1 최신 적재 시각 연동 (정적 검사).
 *
 *   node tests/hotel-calendar/test-header-asof.mjs
 *
 * 확인하는 것
 *   · hotel-api.js 가 /api/hotel/latest 를 부르고(loadLatest) 실패하면 null 로 조용히 넘긴다.
 *   · hotel-stay-v31.js 가 스냅숏 시각과 D1 시각을 비교해 더 최근 것만 상단에 쓰고,
 *     더 이른 시각으로는 내리지 않는다(새로고침·폴링 순서가 뒤바뀌어도 기준 시각이 줄지 않는다).
 *   · 상단 표기(hero-stats 의 [data-asof], #data-status)와 가이드의 [data-observed-at] 이 같은 값을 쓴다.
 *   · 웹큐가 적재한 시각(freshness.collected_at)을 읽는 순간에도 상단이 같이 올라간다.
 *   · 카드 하단의 호텔·날짜별 'D1 · HH:MM KST'(kstStamp(day.observedAt)) 표기는 그대로 유지된다.
 *   · 캐시 버스팅 버전이 올라가 있다(?v=).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const read = rel => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

const api = read('hotel/assets/hotel-api.js');
const app = read('hotel/assets/hotel-stay-v31.js');
const html = read('hotel/index.html');
const endpoint = read('functions/api/hotel/latest.js');

const has = (hay, needle, why) => assert.ok(hay.includes(needle), why);
const count = (hay, needle) => hay.split(needle).length - 1;

/* ---------------------------------------------------------- hotel-api.js */
has(api, 'latestEndpoint: "/api/hotel/latest"', 'latestEndpoint 가 정의되어 있다');
has(api, 'function loadLatest()', 'loadLatest 구현');
has(api, 'loadLatest: loadLatest', 'loadLatest 가 HotelApi 로 노출된다');
has(api, '.catch(function () { return null; })', 'D1 조회 실패는 null(조용한 폴백)');
has(endpoint, 'ORDER BY observed_at DESC', 'D1 은 최신 observed_at 1건만 읽는다');
has(endpoint, 'LIMIT 1', '한 행으로 끊는다');
has(endpoint, 'no-store, must-revalidate', '엣지·브라우저 캐시 금지');

/* ---------------------------------------------------------- hotel-stay-v31.js */
has(app, 'asOf: "",', 'state.asOf — 상단 기준 시각 보관');
has(app, 'asOfLive: false', 'state.asOfLive — D1 반영 여부');
has(app, 'function stampMs(stamp)', '시각 비교용 파서');
has(app, 'function asOfStamp(value)', "'YYYY-MM-DD HH:MM KST' 정규화");
has(app, 'b <= a) return', '더 이른 시각으로는 내리지 않는다');
has(app, '$$("[data-asof]")', '상단 기준 시각을 [data-asof] 에 한 번에 반영');
has(app, '$$("[data-observed-at]")', '가이드 데이터 칸([data-observed-at])도 같은 시각으로');
has(app, '"#data-status"', '#data-status 주의 문구도 같이 갱신');
has(app, '웹큐 D1 최신 적재 반영', 'D1 값일 때 출처를 밝힌다');
has(app, 'function refreshLiveAsOf()', '/api/hotel/latest 조회');
has(app, 'function noteD1Stamp(iso)', '달력 freshness 시각도 상단에 반영');
has(app, 'state.asOf || obsStamp(state.meta)', 'hero-stats 가 state.asOf 를 우선 쓴다');
has(app, 'data-asof>', 'hero-stats 의 기준 시각에 data-asof 표식');

const init = app.indexOf('function init()');
const load = app.indexOf('hotelsPromise = HotelApi.loadHotels();', init);
const consume = app.indexOf('hotelsPromise.then(function (data) {', load);
assert.ok(init >= 0 && load > init && consume > load, 'init loads and consumes the hotel snapshot');
const initBlock = app.slice(consume, app.indexOf('if (document.readyState', consume));
has(initBlock, 'state.asOf = asOfStamp(obsStamp(state.meta));', 'init 에서 스냅숏 시각으로 시작');
has(initBlock, 'refreshLiveAsOf();', 'init 에서 D1 최신 시각을 확인');
has(initBlock, 'visibilitychange', '탭 복귀 때도 다시 확인');
assert.ok(initBlock.indexOf('state.asOf = asOfStamp(obsStamp(state.meta));') <
  initBlock.indexOf('refreshLiveAsOf();'), '스냅숏 시각을 먼저 놓고 D1 값을 덮어쓴다');

/* 날짜 조회·월별 달력 응답의 collected_at 도 상단 기준 시각을 올린다. */
const syncBlock = app.slice(app.indexOf('function syncOneHotel('), app.indexOf('/* ------------------------------------------------------------ directory */'));
has(syncBlock, 'noteD1Stamp(data.freshness.collected_at)', '날짜 조회 D1 값이 상단에 반영');
has(app, 'noteD1Stamp(data.freshness.collected_at)', '월별 달력 D1 값도 상단에 반영');

/* 카드 하단 'D1 · HH:MM KST' 는 호텔·날짜별 관측 시각 그대로 — 상단 시각과 섞이지 않는다. */
has(app, 'var clock = kstStamp(day.observedAt, true);', '카드 하단 D1 시각 표기 유지');
assert.equal(count(app, 'kstStamp(day.observedAt, true)'), 1, '카드 하단 표기는 한 곳에서만');

/* ---------------------------------------------------------- index.html */
has(html, '/hotel/assets/hotel-stay-v31.js', '호텔 연박 UI는 새 경로로 캐시 버스팅');
const apiVersion = Number(html.match(/\/hotel\/assets\/hotel-api\.js\?v=(\d+)/)?.[1]);
assert.ok(Number.isInteger(apiVersion) && apiVersion >= 7, '호텔 데이터 JS는 기준 시각 기능 버전 이상');
has(html, 'id="data-status"', '주의 문구의 기준 시각 자리');
has(html, 'data-observed-at', '가이드 데이터 칸의 기준 시각 자리');

console.log('PASS: 상단 기준 시각이 스냅숏·D1 중 최신(KST)으로 올라가고 카드 하단 D1 표기는 유지된다');
