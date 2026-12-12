const fs = require('fs');
const vm = require('vm');
const assert = require('node:assert/strict');
const vectors = JSON.parse(fs.readFileSync(0, "utf8"));
function calculator(jsPath, jsonPath) {
  const source = fs.readFileSync(jsPath, "utf8").split(/\n  (?:bind\(\);|fetch\()/)[0];
  assert(source.includes("function calc("));
  const ctx = {cfgFixture: JSON.parse(fs.readFileSync(jsonPath, "utf8"))};
  vm.createContext(ctx);
  vm.runInContext(source + "\n cfg=cfgFixture; globalThis.calculate=calc;\n})();",ctx);
  return ctx;
}
const stagePath = process.argv[2] && process.argv[2][0] !== "-" ? process.argv[2] : "card/picking/picking-data.json";
const stage = calculator("card/assets/picking.js", stagePath);
if (process.argv.includes("--compare")) {
  const old = calculator("scripts/picking_evidence/baseline.js", "scripts/picking_evidence/baseline.json");
  const release = calculator("scripts/picking_evidence/first-release.js", "scripts/picking_evidence/first-release.json");
  const out = vectors.map(([scenario, spend, prev, transit]) => {
    function top(ctx) {
      return ctx.cfgFixture.cards.filter(c=>!c.reviewOnly).map(c=>ctx.calculate(c,spend,{}, {},prev,transit))
        .filter(r=>r.monthly>0).sort((a,b)=>b.monthlyRate-a.monthlyRate||b.monthly-a.monthly||(ctx===stage ? (a.name<b.name?-1:a.name>b.name?1:0) : 0))
        .slice(0,5).map(r=>[r.name,r.monthly,Number(r.monthlyRate.toFixed(2))]);
    }
    return {scenario, spend, prev, transit, original:top(old), release:top(release), staged:top(stage)};
  });
  console.log(JSON.stringify(out));
} else {
  const cards = new Map(stage.cfgFixture.cards.map(c=>[c.name,c]));
  console.log(JSON.stringify(vectors.map(([name, spend, prev, transit, special, tx])=>stage.calculate(cards.get(name),spend,{}, {},prev,transit,special,tx))));
}
