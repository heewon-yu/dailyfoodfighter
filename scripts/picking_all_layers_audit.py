"""118-card regressions: both monthly layers, rate denominators and benefit boundaries."""
from copy import deepcopy
from math import isclose, isfinite
import json, subprocess
from pathlib import Path
import build_picking as b

ROOT = Path(__file__).resolve().parents[1]
cards = [b.project(c) for c in b.build_cards(b.card_data.load())]
by_name = {c["name"]:c for c in cards}
data = json.loads((ROOT/"card/picking/picking-data.json").read_text())
assert len(by_name) == len(data["cards"]) == len(cards) == 118
assert len({c["discoveryId"] for c in cards if "discoveryId" in c}) == 100
for c in cards:
    assert c["verifiedOn"] and c["detailUrl"].startswith("https://")
    assert not c.get("txRule")
scenarios = [{}, b.EXAMPLE, {"general":100_000,"overseas":1_000_000}]
scenarios += [{c["key"]:amount} for c in b.CATEGORIES for amount in (1, 99_999, 100_000, 10_000_000)]
scenarios += [{c["key"]:v for c in b.CATEGORIES} for v in (150_000, 1_000_000)]
scenarios += [{"general": a} for a in (299_999, 300_000, 499_999, 500_000, 699_999, 700_000, 999_999, 1_000_000)]
vectors = []
for c in cards:
    other_fee = deepcopy(c)
    other_fee["annualFee"] += 1_000_000
    for spend in scenarios:
        lay = b.layer_eval(c, spend)
        total = sum(spend.values())
        low, high = (lay[k] for k in ("confirmedMonthly","conditionalMaxMonthly"))
        assert isfinite(low) and 0 <= low <= high <= total + (30 if 0 < total < 100 and c.get("components") else 0) + 1e-6, (c["name"],spend,low,high)
        assert isclose(lay["confirmedRate"], low/total*100 if total else 0) and isclose(lay["conditionalRate"], high/total*100 if total else 0)
        assert lay == b.layer_eval(other_fee, spend), (c["name"],"annual fee changed ranking")
        vectors.append([c["name"],spend,low,high,lay["confirmedRate"],lay["conditionalRate"]])

def check(name, spend, low, high):
    a = b.layer_eval(by_name[name],spend)
    assert isclose(a["confirmedMonthly"],low,abs_tol=1e-7) and isclose(a["conditionalMaxMonthly"],high,abs_tol=1e-7), (name,spend,a)
check("카드의정석2 SUPER", b.EXAMPLE, 24_600, 24_600)
check("쿠팡 와우카드", {"online":100_000}, 200, 2_000)
check("쿠팡 와우카드", {"online":1_100_000}, 2_000, 20_200)
check("신한카드 Air One", {"overseas":100_000}, 1000, 2000)
check("신한카드 Air One", {"overseas":3_000_000}, 30_000, 50_000)
check("IBK포인트3.8 (신용)", {"overseas":100_000}, 1_500, 6_500)
check("IBK포인트3.8 (신용)", {"overseas":500_000}, 7_500, 22_500)
check("삼성 iD SIMPLE 카드", {"general":99_999}, 699.993, 699.993)
check("삼성 iD SIMPLE 카드", {"general":100_000}, 700, 1000)

check("디지로카 Las Vegas", {"general":500_000}, 2500, 10000)
check("디지로카 Las Vegas", {"general":300_000, "overseas":300_000}, 1500, 9000)
check("디지로카 Las Vegas", {"general":6_000_000, "overseas":6_000_000}, 30000, 100000)
check("IBK포인트(신용)", {"general":700_000}, 4200, 15400)
check("IBK포인트(신용)", {"general":1_000_000}, 6000, 33000)
check("IBK포인트(신용)", {"general":2_000_000, "dept":2_000_000}, 24000, 50000)
check("zgm Easy", {"online":100_000, "overseas":100_000}, 2000, 3000)
check("zgm Easy", {"online":6_000_000, "overseas":2_000_000}, 80000, 100000)
check("I-Mileage (대한항공)", {"overseas":3_000_000}, 30000, 50000)
check("I-Mileage (대한항공)", {"overseas":1499}, 10, 20)
check("I-Mileage (대한항공)", {"overseas":1500}, 20, 40)
check("삼성카드 & MILEAGE PLATINUM (스카이패스)", {"fuel":100_000,"cafe":100_000}, 2000, 4000)
check("대한항공카드 060", {"overseas":3_000_000}, 30000, 50000)
check("대한항공카드 120", {"overseas":100_000}, 1000, 2000)
check("대한항공카드 the First Edition2", {"overseas":100_000,"dept":100_000}, 2000, 6000)

# New monthly candidates, independently checked representative boundaries.
check("DIGILOCA SKYPASS", {"general":100_000,"overseas":100_000,"rent":100_000}, 3000,3000)
check("LOCA Professional", {"general":100_000,"transit":50_000}, 1000,2000)
check("LOCA LIKIT", {"transit":50_000,"delivery":100_000,"telecom":100_000}, 0,15000)
check("신한카드 The BEST-XO", {"general":100_000}, 1000,1500)
check("신한카드 The BEST-XO", {"cafe":6500}, 65,2037.5)
check("BeV Ⅲ 카드", {"general":100_000}, 1100,1300)
check("the Orange", {"telecom":100_000,"subscription":100_000}, 200000*.01*2/3, 10000*2/3+100000*.01*2/3)
js = r"""
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const cfgFixture=JSON.parse(fs.readFileSync('card/picking/picking-data.json'));
const cards=new Map(cfgFixture.cards.map(c=>[c.name,c]));
const src=fs.readFileSync('card/assets/picking.js','utf8').split('  fetch(')[0];
const ctx={cfgFixture};vm.createContext(ctx);
vm.runInContext(src+'\n cfg=cfgFixture; globalThis.layerCalc=layerCalc;\n})();',ctx);
const vs=JSON.parse(fs.readFileSync(0,'utf8'));
for(const [name,spend,...expected] of vs) {
 const r=ctx.layerCalc(cards.get(name),spend);
 const sum=(rows)=>rows.reduce((total,row)=>total+row.gain,0);
 assert(Math.abs(sum(r.confirmedRows)-r.confirmed)<1e-6);
 assert(Math.abs(sum(r.maxRows)-r.max)<1e-6, JSON.stringify([name,spend,r]));
 const observed=[r.confirmed,r.max,r.confirmedRate,r.maxRate];
 for(let i=0;i<4;i++) assert(Math.abs(observed[i]-expected[i])<1e-6,JSON.stringify([name,spend,observed,expected]));
}
console.log('PASS independently checked rate invariants and Python/JS layers: '+vs.length);
"""
subprocess.run(["node","-e",js],input=json.dumps(vectors,ensure_ascii=False),text=True,cwd=ROOT,check=True)
