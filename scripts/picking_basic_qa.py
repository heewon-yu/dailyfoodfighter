"""Aggregate calculator acceptance tests, including Python/browser parity."""
import json
import subprocess
from pathlib import Path
from math import isclose
from collections import Counter
import build_picking as b

root = Path(__file__).resolve().parents[1]
raw = b.build_cards(b.card_data.load())
cards = {c["name"]: b.project(c) for c in raw}
page = (root/"card/picking/index.html").read_text()
payload = json.loads((root/"card/picking/picking-data.json").read_text())
assert len({(c["issuer"],c["name"]) for c in payload["cards"]}) == 118
assert {n for n in cards} == {c["name"] for c in payload["cards"]}
assert len({c["discoveryId"] for c in payload["cards"] if c.get("discoveryId")}) == 100
assert all(c["verifiedOn"] and c["detailUrl"].startswith("https://") for c in cards.values())
assert not any(s in page for s in ('id="pick-prior"', 'id="pick-eligible-transit"', 'data-tx-card=', 'data-qualified=', 'HotelXray'))
assert "전월실적 충족 가정" in page
assert all(not c.get("txRule") and c["cashback"] == 0 for c in payload["cards"])
assert sum(page.count(f'<tr data-card="{b.esc(n)}"') for n in cards) == 118

def expect(name, spend, monthly):
    out=b.evaluate(cards[name],spend,True)
    assert isclose(out["monthly"],monthly), (name,spend,out["monthly"],monthly)
expect("카드의정석2 SUPER", b.EXAMPLE, 24600)
expect("카드의정석2 SUPER", {"general":9_000_000,"rent":2_000_000,"utility":1_000_000,"tax":300_000}, 100000)
expect("카드의정석2 SUPER", {"rent":2_000_000,"utility":1000,"tax":300_000}, 0)
expect("대한항공카드 060", {"general":1000}, 10)
expect("신한카드 Air One", {"general":100_000}, 1000)
expect("신한카드 Simple Plan+", {"general":100_000,"overseas":100_000}, 3500)
expect("네이버페이 라인프렌즈 신한카드", {"online":100_000,"rent":1_000_000}, 500)
expect("zgm Easy", {"general":8_000_000,"overseas":5_000_000}, 100000)
expect("모두의카드 삼성카드", {"transit":100_000,"online":200_000}, 5000)
expect("BC 바로 On&Off 카드", {"overseas":100_000}, 5000)
expect("힐튼 아너스 아멕스", {"general":150_000}, 1080)
expect("메리어트 본보이™ 더 베스트 신한카드", {"general":100_000}, 950)
expect("신한카드 Deep Oil", {"fuel":100_000}, 0)
expect("현대카드M", {"general":100_000}, 1000)
expect("ALL 우리카드 Premium", {"general":2_999}, 0)
expect("ALL 우리카드 Premium", {"general":3_000}, 28.7104)
expect("ALL 우리카드 Premium", {"general":30_000}, 287.104)
expect("신한카드 Hi-Point Plan+", {"general":100_000}, 500)
assert payload["pointValuations"]["pointree"]["won"] == 1
assert not any(c.get("pointUnit") == "pointree" for c in payload["cards"])
assert all(not c.get("pointUnit") or c["pointUnit"] in payload["pointValuations"] for c in payload["cards"])
r=b.manual(12_000_000,240_000,0,0,120_000)
assert r["maintainRate"] == 2 and r["firstYearRate"] == 3
vectors = []
scenarios = [b.DEFAULT_SCENARIO,b.EXAMPLE,{"general":1000},{"overseas":700_000,"general":850_000,"transit":140_000},{"rent":350_000,"utility":160_000,"tax":900_000},{"online":280_000,"mart":350_000,"cafe":90_000,"general":480_000}]
scenarios += [{c["key"]:200_000} for c in b.CATEGORIES]
for spend in scenarios:
    for c in cards.values():
        vectors.append((c["name"],spend,b.evaluate(c,spend,True)))
node = r"""
const fs=require('node:fs'), vm=require('node:vm'), assert=require('node:assert/strict');
const cfgFixture=JSON.parse(fs.readFileSync('card/picking/picking-data.json'));
const input=JSON.parse(fs.readFileSync(0,'utf8'));
const source=fs.readFileSync('card/assets/picking.js','utf8').split('  fetch(')[0];
const ctx={cfgFixture}; vm.createContext(ctx);
vm.runInContext(source+'\n cfg=cfgFixture; globalThis.calc=calc;\n})();',ctx);
const cards=new Map(cfgFixture.cards.map(c=>[c.name,c]));
for(const [name,spend,expected] of input) {
  const got=ctx.calc(cards.get(name),spend,{},{});
  for(const [js,py] of [['monthly','monthly'],['maintainRate','maintainRate'],['firstRate','firstYearRate'],['annualNet','annualNet']])
    assert(Math.abs(got[js]-expected[py])<1e-7,JSON.stringify([name,spend,js,got[js],expected[py]]));
}
console.log('PASS browser-engine parity: '+input.length);
"""
subprocess.run(["node","-e",node],input=json.dumps(vectors,ensure_ascii=False),text=True,check=True,cwd=root)
print("PASS cohort and independent amount fixtures",dict(Counter(c["basicStatus"] for c in cards.values())))
