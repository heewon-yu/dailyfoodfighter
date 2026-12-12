/* Offline browser-calculator parity; no public-site or analytics requests. */
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
process.chdir(root);
const published = JSON.parse(fs.readFileSync("card/picking/picking-data.json", "utf8"));
// 브라우저 계산기는 거래별 규칙과 원본 기본 규칙을 모두 받아야 파이썬 build_cards 와 같은 입력이 된다.
const raw = JSON.parse(execFileSync("python3", ["-c",
  "import sys,json; sys.path.insert(0,'scripts'); import build_picking as b; from card_data import load; print(json.dumps({'categories':b.CATEGORIES,'cards':b.build_cards(load())}, ensure_ascii=False))"
]));
const layersByName = new Map(published.cards.map(c => [c.name, c.layers]));
raw.cards.forEach(c => { if (layersByName.has(c.name)) c.layers = layersByName.get(c.name); });
const cfg = Object.assign({}, published, raw);
const scenarios = [
  cfg.preset, {}, { rent: 200000, utility: 80000, tax: 500000 },
  { online: 4000000, overseas: 2000000, fuel: 1000000 },
  { cafe: 250000, cvs: 110000, general: 350000, telecom: 200000 },
];
const python = JSON.parse(execFileSync("python3", ["-c",
  "import sys,json; sys.path.insert(0,'scripts'); import build_picking as b; from card_data import load; c=b.build_cards(load()); print(json.dumps([[b.evaluate(card,s,True) for card in c] for s in json.loads(sys.stdin.read())]))"
], { input: JSON.stringify(scenarios) }));
const make = () => ({ value: "", hidden: false, events: {}, classList: { toggle() {} },
  setAttribute() {}, addEventListener(name, fn) { this.events[name] = fn; } });
const els = {};
const inputs = cfg.categories.map(c => Object.assign(make(), { getAttribute: () => c.key }));
const source = fs.readFileSync("card/assets/picking.js", "utf8");
assert(source.includes('  fetch("/card/picking/picking-data.json'));
const instrumented = source.replace('  fetch("/card/picking/picking-data.json', '  expose(calc, layerCalc);\n  fetch("/card/picking/picking-data.json');
let calc, layerCalc;
vm.runInNewContext(instrumented, { expose(fn, lf) { calc = fn; layerCalc = lf; },
  document: { getElementById: id => els[id] ||= make(), querySelectorAll: () => inputs },
  fetch: async url => { assert(String(url).startsWith("/card/picking/picking-data.json")); return { ok: true, json: async () => cfg }; },
});
async function checkFallback(fetch, label) {
  const fallback = {"pick-live": Object.assign(make(), { hidden: true })};
  const sortButtons = [make(), make()];
  vm.runInNewContext(source, {
    document: {
      getElementById: id => fallback[id] ||= make(),
      querySelectorAll: sel => sel === ".pick-sort" ? sortButtons : [],
    },
    fetch,
  });
  // Even before fetching completes, manual input and both tabs work.
  fallback["m-spend"].value = "12000000";
  fallback["m-benefit"].value = "240000";
  fallback["m-benefit"].events.input();
  assert.equal(fallback["m-r2"].textContent, "2.00%", label);
  assert.equal(fallback["m-r4"].textContent, "20,000원", label);
  fallback["mtab-top5"].events.click();
  assert.equal(fallback["mpanel-top5"].hidden, false, label);
  for (let i = 0; i < 10; i++) await Promise.resolve();
  assert.match(fallback["pick-load-status"].textContent, /불러오지 못했습니다.*예시 소비/, label);
  assert(fallback["pick-calc"].disabled && fallback["pick-preset"].disabled, label);
  assert(sortButtons.every(btn => btn.disabled), label);
  fallback["pick-calc"].events.click({ preventDefault() {} });
  assert.equal(fallback["pick-live"].hidden, true, label);
  fallback["mtab-manual"].events.click();
  fallback["m-benefit"].value = "360000";
  fallback["m-benefit"].events.input();
  assert.equal(fallback["m-r2"].textContent, "3.00%", label);
}

(async () => {
  await checkFallback(async () => { throw new Error("request blocked"); }, "network rejection");
  await checkFallback(async () => ({ ok: true, json() { return JSON.parse("{"); } }), "malformed JSON");
  await checkFallback(async () => ({ ok: true, json: async () => ({ cards: [] }) }), "invalid schema");
  for (let i = 0; i < 100; i++) await Promise.resolve();
  const almost = (a, b, label) => assert(Math.abs(a - b) < 1e-6, label + ": " + a + " vs " + b);
  for (const [i, s] of scenarios.entries()) {
    for (const [j, card] of cfg.cards.entries()) {
      const web = calc(card, s, {}, {}), py = python[i][j];
      const keys = [["monthly", "monthly"], ["annualNet", "annualNet"], ["firstNet", "firstYearNet"],
                    ["monthlyRate", "monthlyRate"], ["maintainRate", "maintainRate"]];
      if (!(card.components || []).length) keys.push(["counted", "counted"]);
      for (const [w, p] of keys) almost(web[w], py[p], card.name + " " + w);
      assert.equal(web.met, py.met);
      almost(web.rows.reduce((sum, r) => sum + r.gain, 0), web.monthly, "award evidence total");
      // 확정 / 조건부 최대 혜택과 순 피킹률도 파이썬 layer_eval 과 일치해야 한다.
      if (i !== 0) continue;
      const shown = published.cards[j];
      const layer = layerCalc(shown, s);
      const near = (a, b, label) => assert(Math.abs(a - b) <= 1, label + ": " + a + " vs " + b);
      near(layer.confirmed, shown.layers.confirmedMonthly, card.name + " confirmed(monthly)");
      near(layer.max, shown.layers.conditionalMaxMonthly, card.name + " conditional max");
      almost(layer.confirmedRate, shown.layers.confirmedRate, card.name + " confirmed rate");
      almost(layer.maxRate, shown.layers.conditionalRate, card.name + " maximum rate");
      assert(!("condWeight" in shown) && !("conservativeMonthly" in shown.layers));
    }
  }
  assert.equal(els["pick-calc"].disabled, false);
  assert.equal(els["pick-load-status"].textContent, "");
  els["mtab-top5"].events.click();
  assert(!els["mpanel-top5"].hidden);
  els["pick-calc"].events.click({ preventDefault() {} });
  assert(els["pick-live"].innerHTML.includes("월 소비금액을 입력"));
  els["pick-preset"].events.click();
  assert.equal((els["pick-live"].innerHTML.match(/<article class="pick-sheet">/g) || []).length, 5);
  assert(els["pick-live"].innerHTML.includes("확정 월 혜택") && els["pick-live"].innerHTML.includes("최대 월 혜택"));
  els["pick-sort"] = els["pick-sort"] || make();
  const html = fs.readFileSync("card/picking/index.html", "utf8");
  assert(html.includes('card-topics.css?v=8') && html.includes('picking.js?v=22'));
  assert.equal((html.match(/>검증 기준<\/a>/g) || []).length, 1);
  assert(html.includes("확정 혜택순") && !html.includes("보수적 기대값") && html.includes("최대 혜택순"));
  assert.equal((html.match(/<tr data-card="/g) || []).length, cfg.cards.length);
  console.log(cfg.cards.length + " cards × " + scenarios.length + " scenarios: browser/Python parity; layer parity; TOP 5/empty/HTML and three data-failure checks passed");
})().catch(e => { console.error(e); process.exitCode = 1; });
