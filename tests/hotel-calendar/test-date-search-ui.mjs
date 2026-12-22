import assert from 'node:assert/strict';
import fs from 'node:fs';

const code = fs.readFileSync(new URL('../../hotel/assets/hotel-stay-v31.js', import.meta.url), 'utf8');
const start = code.indexOf('function syncOneHotel(');
const end = code.indexOf('/* ------------------------------------------------------------ directory */', start);
assert.ok(start > 0 && end > start, 'date-search sync function exists');

const dateSearch = code.slice(start, end);
const has = (hay, needle, why) => assert.ok(hay.includes(needle), why);
const count = (hay, needle) => hay.split(needle).length - 1;

has(dateSearch, 'applyD1Day(ctx, code, day, !fresh)',
  'an existing day is displayed while its monthly freshness is evaluated');
has(dateSearch, 'hideD1MissingDay(ctx, code)',
  'a selected day absent from a freshly collected month is removed from the results');
assert.equal(count(dateSearch, 'hideD1MissingDay(ctx, code)'), 1, 'cards are hidden in exactly one branch');

/* 카드를 숨기는 지점은 'fresh && days.length > 0' 가드 뒤여야 한다.
   달이 아직 수집 전이거나 24시간이 지난 상태에서는 카드를 유지하고 웹큐에 넣는다. */
const guardIndex = dateSearch.indexOf('fresh && days.length > 0');
const hideIndex = dateSearch.indexOf('hideD1MissingDay(ctx, code);');
const missingIndex = dateSearch.indexOf('st.missing = true;');
const queueIndex = dateSearch.indexOf('HotelApi.requestCalendar(args)');
const staleIndex = dateSearch.indexOf('st.stale = true;');
assert.ok(guardIndex > 0, 'the missing-day branch is guarded by a fresh month with rows');
assert.ok(hideIndex > guardIndex, 'hiding happens only inside the fresh-month guard');
assert.ok(missingIndex > hideIndex, 'the excluded count is set only for the hidden card');
assert.ok(queueIndex > hideIndex, 'the web queue is reached only after the missing-day branch');
assert.ok(staleIndex > 0 && staleIndex < queueIndex,
  'a stored month older than 24 hours is displayed and then refreshed');

/* 달 자체가 비어 있는 경우의 웹큐 경로에는 hide 호출이 없어야 한다. */
const queuePath = dateSearch.slice(dateSearch.indexOf('if (st.queued) return;'));
has(queuePath, 'HotelApi.requestCalendar(args)',
  'a hotel-month without any collected rows is queued');
assert.equal(count(queuePath, 'hideD1MissingDay'), 0,
  'the queue path for an uncollected month never hides the card');

/* 날짜 검색으로 값이 바뀌면 결과 요약 뱃지도 같은 값으로 다시 계산한다. */
has(code, 'function setCardState(', 'card state is captured when the result is rendered');
has(code, 'function updateSummary(ctx)', 'a summary recompute helper exists');
const applyStart = code.indexOf('function applyD1Day(');
const applyEnd = code.indexOf('function hideD1MissingDay(', applyStart);
has(code.slice(applyStart, applyEnd), 'updateSummary(ctx)',
  'the summary is recomputed when a card receives D1 values');
has(code.slice(applyEnd, code.indexOf('function startD1Sync(', applyEnd)), 'updateSummary(ctx)',
  'the summary is recomputed when a card is excluded');
has(code, 'summaryChips("points")', 'the points summary is built from the card state');
has(code, 'summaryChips("weekend")', 'the weekend summary is built from the card state');

/* 데이터 기준 시각은 날짜만이 아니라 KST 시:분까지 보여 준다. */
has(code, 'function kstStamp(', 'a KST timestamp formatter exists');
has(code, 'function obsStamp(', 'a data reference stamp helper exists');
has(code, 'kstStamp(day.observedAt, true)', 'card notes print the collection time in KST');
has(code, 'day.date + " 1박"', 'card notes keep the selected date beside its lookup time');
has(code, 'esc(stamp)', 'the hero badge shows the full reference stamp');
has(code, 'obsStamp(state.meta)', 'the data status line shows the full reference stamp');
assert.ok(!code.includes('observedAt || "").slice(0, 10)'),
  'the hero badge no longer truncates the reference date to a day');

const html = fs.readFileSync(new URL('../../hotel/index.html', import.meta.url), 'utf8');
has(html, 'data-observed-at', 'the footer uses the full reference stamp element');
has(html, '/hotel/assets/hotel-stay-v31.js', 'nightly UI uses a fresh pathname, independent of query-string caching');

/* 죽은 live 모드 분기는 남기지 않는다. */
assert.ok(!code.includes('mode === "live"'), 'no dead live-mode branch remains in the app');
assert.ok(!code.includes('function applyLive('), 'the unused live merge helper is gone');
assert.ok(!code.includes('krwOf('), 'the live-only krw helper is gone');
assert.ok(!code.includes('queryRates('), 'the unused live rates call is gone from the app');

/* 월별 달력의 명시적 새로고침은 그대로 남는다. */
const calendarStart = code.indexOf('function queueCalendar(');
assert.ok(calendarStart > 0, 'the explicit monthly-calendar refresh flow remains available');
has(code.slice(calendarStart, code.indexOf('function calQueued(', calendarStart)),
  'HotelApi.requestCalendar',
  'only the explicit monthly calendar may enqueue a refresh on demand');

/* 처음 진입 시에는 검색 폼만 보인다 — [조회] 전에는 결과·요약·D1 동기화가 없다. */
const initStart = code.indexOf('function init()');
assert.ok(initStart > 0, 'init exists');
const initBody = code.slice(initStart, code.indexOf('if (document.readyState', initStart));
assert.ok(!initBody.includes('runPointsQuery('), 'init does not run the points query by itself');
assert.ok(!initBody.includes('runWeekendQuery('), 'init does not run the weekend query by itself');
assert.ok(!initBody.includes('startD1Sync('), 'init does not start D1 sync before a search');
assert.equal(count(code, 'startD1Sync("'), 2, 'D1 sync starts only from the two query handlers');
has(code, '$("#form-points").addEventListener("submit", runPointsQuery)',
  'the [조회] submit still runs the points query');
has(code, '$("#form-weekend").addEventListener("submit", runWeekendQuery)',
  'the [조회] submit still runs the weekend query');
has(code, 'var hint = $("#points-idle")', 'the points idle hint is cleared on search');
has(code, 'var hint = $("#weekend-idle")', 'the weekend idle hint is cleared on search');
for (const form of ['points', 'weekend']) {
  assert.match(html, new RegExp(`<form[^>]+id="form-${form}"[\\s\\S]*?<button[^>]+type="submit"[^>]*>조회<\\/button>[\\s\\S]*?<\\/form>`),
    `the ${form} tab shows a usable search form before loading results`);
}
has(html, 'id="points-result" aria-live="polite" hidden', 'points results start hidden');
has(html, 'id="weekend-result" aria-live="polite" hidden', 'weekend results start hidden');

console.log('PASS: date search keeps cards while queued, excludes only dates Hilton has not opened, '
  + 'keeps summary badges in sync, prints KST timestamps and waits for [조회] on first load');


// The modal reads stored results; only a user click may enqueue a month.
const loadStart = code.indexOf('function loadCalendarMonth(');
const openStart = code.indexOf('function openCalendar(');
const modalReads = code.slice(openStart, calendarStart);
assert.ok(!modalReads.includes('queueCalendar('), 'opening or switching a month cannot create a queue request');
has(modalReads, 'selectedRange(context)[0]', 'calendar opens in the clicked search card month');
has(modalReads, 'state[context].adults', 'calendar passes through the clicked search adult count');
has(code.slice(loadStart, calendarStart), 'HotelApi.calendarStatus(ctx)', 'an existing pending job is watched without submitting again');
has(code, 'if (refresh && !refresh.disabled && CAL.code)', 'only the enabled refresh button starts the request');
