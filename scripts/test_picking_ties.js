/* TOP 5 동점 처리 회귀 테스트 (2026-12-14).
   5위와 월 혜택이 같은 카드를 이름 순으로 잘라내지 않고 공동 순위로 함께 보여 주는지 확인한다.
   실행: node scripts/test_picking_ties.js  (공개 요청 없음) */
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
process.chdir(path.resolve(__dirname, ".."));

const cfg = JSON.parse(fs.readFileSync("card/picking/picking-data.json", "utf8"));
const src = fs.readFileSync("card/assets/picking.js", "utf8");
const hook = '  fetch("/card/picking/picking-data.json';
assert(src.includes(hook));
const make = () => ({ value: "", hidden: false, classList: { toggle() {} }, setAttribute() {}, addEventListener() {} });
const els = {};
let api;
vm.runInNewContext(src.replace(hook, "  expose({calc: calc, layerCalc: layerCalc, pickTop: pickTop, sheetHtml: sheetHtml});\n" + hook), {
  expose(x) { api = x; },
  document: { getElementById: id => els[id] ||= make(), querySelectorAll: () => [] },
  fetch: async () => ({ ok: true, json: async () => cfg }),
});

function ranked(spends) {
  const res = cfg.cards.map(c => Object.assign(api.calc(c, spends, {}, {}), { layers: api.layerCalc(c, spends) }));
  res.sort((a, b) => b.layers.confirmedRate - a.layers.confirmedRate || b.layers.confirmed - a.layers.confirmed
    || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return res;
}

(async () => {
  for (let i = 0; i < 100; i++) await Promise.resolve();
  let pass = 0;
  const ok = (cond, label) => { assert(cond, label); pass++; console.log("PASS  " + label); };

  // 1) 해외 100만원: 2.0%(2만원) 카드가 5위 경계에서 여러 장 동점이다.
  const top = api.pickTop(ranked({ overseas: 1000000 }));
  const names = top.rows.map(r => r.name);
  ok(top.rows.length > 5, "해외 100만원: 5위 동점 카드가 함께 노출 (" + top.rows.length + "장)");
  const eligibleNames = ranked({overseas:1000000}).filter(r=>!r.existingOnly && Math.round(r.layers.confirmed)===Math.round(top.rows[4].layers.confirmed));
  ok(top.hidden > 0 || eligibleNames.every(r=>names.includes(r.name) || (r.rankFamily && top.rows.some(x=>x.rankFamily===r.rankFamily))), "5위 동점은 전부 표시하거나 10장 상한 초과 건수를 알림");
  const cut = Math.round(top.rows[4].layers.confirmed);
  ok(top.rows.slice(5).every(r => Math.round(r.layers.confirmed) === cut), "추가 노출은 5위와 같은 금액만");
  ok(top.rows.filter(r => Math.round(r.layers.confirmed) === cut).every(r => r.tied && r.rank === top.rows.find(x => Math.round(x.layers.confirmed) === cut).rank),
     "동점 카드는 같은 순위 번호와 '공동' 표시");
  ok(top.rows.length <= 10, "노출 상한 10장");
  const html = api.sheetHtml(top.rows, top.hidden);
  ok(html.includes("공동 " + top.rows[4].rank + "위"), "장표에 '공동 N위' 문구");

  // 2) 동점이 없으면 기존과 같이 정확히 5장, 1~5위.
  const plain = api.pickTop(ranked(cfg.preset));
  ok(plain.rows.length === 5 && plain.rows.map(r => r.rank).join(",") === "1,2,3,4,5" && !plain.rows.some(r => r.tied),
     "예시 소비: 동점 없음 → 5장, 1~5위");

  // 3) 신규 발급 중단 상품은 높은 혜택이어도 추천에서 제외, 기존 고객 계산값은 유지.
  const retired = cfg.cards.filter(c => c.existingOnly);
  ok(retired.length === 3 && retired.every(c => c.issuanceStatus && c.issuanceStatus.includes("기존 보유자")), "단종 3장 기존 보유자 표시");
  const fabricated = Object.assign({}, plain.rows[0], {name:"단종 테스트", existingOnly:true, rankFamily:null, layers:{confirmed:99999999}});
  ok(!api.pickTop([fabricated,...ranked(cfg.preset)]).rows.some(r => r.name === "단종 테스트"), "단종 카드가 최고 혜택이어도 신규 TOP5 제외");
  ok(retired.every(c => Number.isFinite(api.layerCalc(c, cfg.preset).confirmed)), "단종 카드 기존 계산 유지");

  // 4) 빈 입력은 결과 없음.
  ok(api.pickTop(ranked({})).rows.length === 0, "빈 입력: 결과 없음");

  console.log("\n" + pass + " tie checks passed");
})().catch(e => { console.error(e); process.exit(1); });
