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
  'an existing day is displayed even when the stored month is older than 24 hours'
);
assert.match(
  dateSearch,
  /hideD1MissingDay\(ctx, code\)/,
  'hotels without the selected day are removed from date-search results'
);
const appliedIndex = dateSearch.indexOf('st.applied = true;');
const appliedReturnIndex = dateSearch.indexOf('return;', appliedIndex);
const hideIndex = dateSearch.indexOf('hideD1MissingDay(ctx, code);');
const requestIndex = dateSearch.indexOf('HotelApi.requestCalendar(args)');
assert.ok(appliedIndex > 0 && appliedReturnIndex > appliedIndex && hideIndex > appliedReturnIndex,
  'an existing day settles before the missing-day branch');
assert.ok(requestIndex > hideIndex,
  'only a hotel whose selected day is absent is sent to the monthly web queue');

const calendarStart = code.indexOf('function queueCalendar(');
assert.ok(calendarStart > 0, 'the explicit monthly-calendar refresh flow remains available');
assert.match(
  code.slice(calendarStart, code.indexOf('function calQueued(', calendarStart)),
  /HotelApi\.requestCalendar/,
  'only the explicit monthly calendar may enqueue a refresh'
);

console.log('PASS: date search reuses existing month rows and queues only hotel-months missing the selected day');
