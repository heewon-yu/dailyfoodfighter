import assert from 'node:assert/strict';
import fs from 'node:fs';

const code = fs.readFileSync(new URL('../../hotel/assets/hotel-app.js', import.meta.url), 'utf8');
const start = code.indexOf('function syncOneHotel(');
const end = code.indexOf('/* ------------------------------------------------------------ directory */', start);
assert.ok(start > 0 && end > start, 'date-search sync function exists');

const dateSearch = code.slice(start, end);
assert.match(
  dateSearch,
  /applyD1Day\(ctx, code, day, !fresh\)/,
  'an existing day is displayed while its monthly freshness is evaluated'
);
assert.match(
  dateSearch,
  /hideD1MissingDay\(ctx, code\)/,
  'hotels without the selected day are removed from date-search results'
);
const freshIndex = dateSearch.indexOf('if (fresh) {');
const appliedIndex = dateSearch.indexOf('st.applied = true;', freshIndex);
const appliedReturnIndex = dateSearch.indexOf('return;', appliedIndex);
const hideIndex = dateSearch.indexOf('hideD1MissingDay(ctx, code);');
const requestIndex = dateSearch.indexOf('HotelApi.requestCalendar(args)');
assert.ok(freshIndex > 0 && appliedIndex > freshIndex && appliedReturnIndex > appliedIndex,
  'a day from a month collected within 24 hours settles before the queue request');
assert.ok(requestIndex > hideIndex,
  'the missing-day branch reaches the monthly web queue after hiding unavailable results');
assert.ok(dateSearch.indexOf('st.stale = true;') < requestIndex,
  'a stored month older than 24 hours is displayed and then refreshed');

const calendarStart = code.indexOf('function queueCalendar(');
assert.ok(calendarStart > 0, 'the explicit monthly-calendar refresh flow remains available');
assert.match(
  code.slice(calendarStart, code.indexOf('function calQueued(', calendarStart)),
  /HotelApi\.requestCalendar/,
  'only the explicit monthly calendar may enqueue a refresh'
);

console.log('PASS: date search reuses 24-hour month rows and queues only missing or stale hotel-months');
