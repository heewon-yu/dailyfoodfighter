/* Offline browser-calculator parity; no public-site or analytics requests. */
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
process.chdir(root);
const cfg = JSON.parse(fs.readFileSync("card/picking/picking-data.json", "utf8"));
const scenarios = [
  cfg.preset, {}, { rent: 200000, utility: 80000, tax: 500000 },
  { online: 4000000, overseas: 2000000, fuel: 1000000 },
  { cafe: 250000, cvs: 110000, general: 350000, telecom: 200000 },
];
const python = JSON.parse(execFileSync("python3", ["-c",
  "import sys,json; sys.path.insert(0,'scripts'); import build_picking as b; from card_data import load; c=b.build_cards(load()); print(json.dumps([[b.evaluate(card,s,True) for card in c] for s in json.loads(sys.stdin.read())]))"
], { input: JSON.stringify(scenarios) }));
const make = () => ({ value: "", hidden: false, events: {}, setAttribute() {},
  addEventListener(name, fn) { this.events[name] = fn; } });
const els = {};
const inputs = cfg.categories.map(c => Object.assign(make(), { getAttribute: () => c.key }));
const source = fs.readFileSync("card/assets/picking.js", "utf8");
assert(source.includes('  fetch("/card/picking/picking-data.json"'));
const instrumented = source.replace('  fetch("/card/picking/picking-data.json"', '  expose(calc);\n  fetch("/card/picking/picking-data.json"');
let calc;
vm.runInNewContext(instrumented, { expose(fn) { calc = fn; },
  document: { getElementById: id => els[id] ||= make(), querySelectorAll: () => inputs },
  fetch: async url => { assert.equal(url, "/card/picking/picking-data.json"); return { ok: true, json: async () => cfg }; },
});
(async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
  const almost = (a, b, label) => assert(Math.abs(a - b) < 1e-6, label + ": " + a + " vs " + b);
  for (const [i, s] of scenarios.entries()) {
    for (const [j, card] of cfg.cards.entries()) {
      const web = calc(card, s, {}, {}), py = python[i][j];
      for (const [w, p] of [["monthly","monthly"],["counted","counted"],["disc","discountDeduction"],["annualNet","annualNet"],["firstNet","firstYearNet"],["monthlyRate","monthlyRate"]]) almost(web[w], py[p], card.name + " " + w);
      assert.equal(web.met, py.met);
      almost(web.rows.reduce((sum, r) => sum + r.gain, 0), web.monthly, "award evidence total");
    }
  }
  els["mtab-top5"].events.click();
  assert(!els["mpanel-top5"].hidden);
  els["pick-calc"].events.click({ preventDefault() {} });
  assert(els["pick-live"].innerHTML.includes("월 소비금액을 입력"));
  els["pick-preset"].events.click();
  assert.equal((els["pick-live"].innerHTML.match(/<article class="pick-sheet">/g) || []).length, 5);
  assert(els["pick-live"].innerHTML.includes("카드의정석2 SUPER"));
  const html = fs.readFileSync("card/picking/index.html", "utf8");
  assert(html.includes('card-topics.css?v=6') && html.includes('picking.js?v=3'));
  assert.equal((html.match(/>검증 기준<\/a>/g) || []).length, 1);
  assert.equal((html.match(/<tbody><tr data-card=|<\/tr><tr data-card=/g) || []).length, cfg.cards.length);
  console.log(cfg.cards.length + " cards × " + scenarios.length + " scenarios: browser/Python parity; TOP 5/empty/HTML checks passed");
})().catch(e => { console.error(e); process.exitCode = 1; });
