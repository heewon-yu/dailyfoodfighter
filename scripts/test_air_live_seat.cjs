"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const context = { window: {}, URLSearchParams, document: { readyState: "loading", addEventListener() {}, createElement: () => ({
  attrs: {}, setAttribute(key, value) { this.attrs[key] = value; }
}) } };
vm.runInNewContext(read("air/assets/app.js"), context);
const { liveSeatUrl, liveSeatLink } = context.window.Air;
for (const [origin, destination, date] of [
  ["ICN", "JFK", "2027-12-04"], ["JFK", "ICN", "2027-12-05"],
  ["GMP", "HND", "2027-01-02"], ["ICN", "LAX", "2028-02-29"]
]) {
  const row = { origin, destination, date };
  const url = new URL(liveSeatUrl(row));
  assert.equal(url.origin + url.pathname, "https://www.koreanair.com/booking/search");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    bookingType: "A", tripType: "OW", departure: origin, arrival: destination,
    adults: "1", children: "0", infants: "0", departureDate: date
  });
  const anchor = liveSeatLink(row);
  assert.equal(anchor.textContent, "실시간 좌석 보기 ↗");
  assert.deepEqual(anchor.attrs, { href: url.href, target: "_blank", rel: "noopener noreferrer" });
}
for (const row of [
  { origin: "ICN", destination: "JFK" },
  { origin: "ICN", destination: "ICN", date: "2027-12-04" },
  { origin: "ICN", destination: "JFK", date: "2027-02-29" },
  { origin: "ICN", destination: "JFK&", date: "2027-12-04" }
]) assert.equal(liveSeatLink(row), null);
for (const [page, view, count] of [
  ["air/index.html", "search", 3], ["air/calendar/index.html", "calendar", 0],
  ["air/first/index.html", "first", 1], ["air/new/index.html", "new", 1],
  ["air/route/index.html", "route", 1]
]) {
  const app = read(page).match(/app\.js\?v=(\d+)/);
  assert(app && Number(app[1]) >= 28);
  assert.equal((read("air/assets/view-" + view + ".js").match(/Air\.liveSeatLink\(/g) || []).length, count);
}
const calendarHtml = read("air/calendar/index.html");
assert.match(calendarHtml, /src="\/air\/assets\/month-calendar\.js\?v=\d+"/);
assert.match(read("air/assets/view-calendar.js"), /Air\.monthCalendar\.detail\(/);
assert.match(read("air/assets/view-calendar.js"), /Air\.monthCalendar\.monthTicketList\(/);
assert.equal((read("air/assets/month-calendar.js").match(/Air\.liveSeatLink\(/g) || []).length, 2);
console.log("PASS: booking URL, labels, valid dates, reverse legs, and five connected views");
