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
  routeHead() {}, fmtDate() {}, seasonBadge() {}, hotpickBadge() {}, cabinChip() {}, priceNode() {}, liveSeatLink() {}
};
const bootstrap = '  if (document.readyState === "loading")';
assert(source.includes(bootstrap));
const context = {Air, document:{readyState:"loading", addEventListener(){}}};
vm.runInNewContext(source.replace(bootstrap, "  globalThis.renderCard = card;\n" + bootstrap), context);
const badge = (row) => JSON.stringify(context.renderCard({origin:"ICN",destination:"LAX",date:"2027-01-01",...row})).includes("badge--stale");
assert.equal(badge({collectedAt:"2026-12-08T15:00:01Z"}), false);
assert.equal(badge({collectedAt:"2026-12-08T15:00:00Z"}), true);
assert.equal(badge({collectedAt:"2026-12-08T14:59:59Z"}), true);
assert.equal(badge({sourceUpdatedAt:"2026-12-08T15:00:00Z"}), true);
assert.equal(badge({collectedAt:"2026-12-08T16:00:00Z",sourceUpdatedAt:"2026-12-08T14:00:00Z"}), false);
assert.equal(badge({collectedAt:"invalid"}), false);
assert.equal(badge({}), false);
console.log("PASS: 7 first-class row age boundaries and source fallbacks");
