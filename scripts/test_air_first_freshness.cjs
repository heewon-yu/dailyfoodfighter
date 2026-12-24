"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = fs.readFileSync(path.join(__dirname, "../air/assets/view-first.js"), "utf8");
const now = Date.parse("2026-12-09T03:00:00Z");
const Air = {
  hoursSince: iso => !iso || !Number.isFinite(Date.parse(iso)) ? null : (now - Date.parse(iso)) / 3600000,
  el: (tag, attrs, children) => ({tag, attrs, children}),
  monthCalendar: { monthButton() {} },
  routeHead() {}, fmtDate() {}, seasonBadge() {}, hotpickBadge() {}, cabinChip() {}, priceNode() {}, liveSeatLink() {}
};
const bootstrap = '  if (document.readyState === "loading")';
assert(source.includes(bootstrap));
const context = {Air, document:{readyState:"loading", addEventListener(){}}};
vm.runInNewContext(source.replace(bootstrap, "  globalThis.visibleFirst = isRecentFirst;\n" + bootstrap), context);
const visible = row => context.visibleFirst({cabinKey:"first",...row},now);
assert.equal(visible({collectedAt:"2026-12-08T15:00:01Z"}), true);
assert.equal(visible({collectedAt:"2026-12-08T15:00:00Z"}), false);
assert.equal(visible({collectedAt:"2026-12-08T14:59:59Z"}), false);
assert.equal(visible({sourceUpdatedAt:"2026-12-08T15:00:00Z"}), false);
assert.equal(visible({collectedAt:"2026-12-08T16:00:00Z",sourceUpdatedAt:"2026-12-08T14:00:00Z"}), true);
assert.equal(visible({collectedAt:"invalid"}), false);
assert.equal(visible({}), false);
assert.equal(visible({collectedAt:"2026-12-09T03:00:01Z"}), false);
assert.equal(visible({cabinKey:"business",collectedAt:"2026-12-09T02:59:00Z"}), false);
console.log("PASS: first-class exact 12h eligibility, non-observation timestamps, future and cabin boundaries");
