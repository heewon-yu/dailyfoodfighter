"""Independent expected amounts, cross-runtime agreement and pinned comparison snapshots."""
from pathlib import Path
import json
import math
import shutil
import subprocess

import card_data
from build_picking import EXAMPLE, build_cards, evaluate
from picking_monthly_2027_01_02 import RANKS as LATEST_CHART_RANKS
GORILLA_PRODUCT_IDS = tuple(LATEST_CHART_RANKS)
from picking_transaction_rules import SAMSUNG_KAKAOPAY, KB_BEV5_SKY, HYUN_MOBILITY_PLATINUM, LOTTE_HILTON_AMEX, LOTTE_HILTON_PREMIUM, SAMSUNG_BONVOY_PRESTIGE, SAMSUNG_ID_PLATINUM, SHIN_BONVOY_BEST, WOORI_ALL_PREMIUM, NH_CLASSY_TRAVEL, HANA_TRAVLOG_SKY, SHIN_ANNIVERSE, SEVEN, OIL, STORE, TMONEY, BC_ALL, BC_SEVEN_FLEX, WOORI_SHOPPER, WOORI_MILEPOINT, SAMSUNG_TAPTAP_O, SAMSUNG_SELECT_ALL, SAMSUNG_SELECT_ON, SAMSUNG_SELECT_UP, SAMSUNG_ID_FIRST, SHIN_ACE, SHIN_DISCOUNT_PLUS, SAMSUNG_TAP_NAVER, SAMSUNG_THE_ONE, SAMSUNG_KPASS, AMEX_GREEN, AMEX_GOLD, AMEX_PLATINUM, ROUTINE, ALPHAS, ALPHAR, ALPHAH, ALPHAO, ALPHAB, KBANK_HIDDEN, LINE_FRIENDS, SAMSUNG_SIMPLE, MONIMO_PAY, SAMSUNG_WELFARE, LOCA_EAT, LOCA_PLAY, ZERO_UP, BC_ONOFF, TX_VEGAS, TX_LONDON, IBK_IMILE, IBK_POINT, IBK_POINT38, NH_EASY, NH_JAPAN, LOCA365, NH_STREAMING, NH_FLEX, NH_BD, NH_PLAY, NH_DISCOUNT, MOVING_PLAY, MOVING_LIFE, MOVING_GLOBAL, MOVING_ALLDAY, MOVING_ONLINE, JADE_CLASSIC, JADE_PRIME, JADE_FIRST, JADE_CENTUM, KB_HERITAGE_SMART, HYUN_NAVER3, HYUN_M, HYUN_SUMMIT, HYUN_GREEN4, HYUN_PURPLE
from picking_issuer_components import AIR_ONE, EVERY_MILE, PARIS, SAMSUNG_MILEAGE, VEGAS, OPUS, NOL, TRAVLOG, TRAVLOG_PLUS, COUPANG_WOW, SAMSUNG_GLOBAL, SHIN_SOL_TRAVEL, SHIN_HIPOINT_PLUS, SHIN_POINT_PLAN, IBK_IALL, KA060, KA120, KA300, KAFIRST, HANA_AMEX_SKY, HANA_WONDER, ISSUER_NO_GENERAL, HYUN_ALPHA_T, SHIN_CLASSIC_Y

ROOT = Path(__file__).resolve().parent.parent
p = ROOT / "card/picking/picking-data.json"
from picking_corrections_2026_12_10 import RENAMES as _OLD_RENAMES
_RENAMES = {**_OLD_RENAMES, "K-패스 (신용)":"IBK 모두의카드(신용)"}
candidates = build_cards(card_data.load())
legacy = build_cards(card_data.load(), historical_chart=True)
# Retired chart candidates remain in independent old-model regression, not the displayed catalog.
legacy_only = [c for c in legacy if c["name"] not in {r["name"] for r in candidates} and c["name"] != "K-패스 (신용)"]
cards = {c["name"]: c for c in legacy_only+candidates}
cards["K-패스 (신용)"] = cards["IBK 모두의카드(신용)"]
for _old, _new in _RENAMES.items():
    if _new in cards and _old not in cards:
        cards[_old] = cards[_new]
from picking_basic_projection import project
projected = json.loads(json.dumps([project(c) for c in candidates], ensure_ascii=False))
stored = json.loads(p.read_text())["cards"]
assert len(projected) == len(stored)
for expected, actual in zip(projected, stored):
    for key in ("name", "issuer", "annualFee", "preMonth", "cats", "components", "benefitStatus", "reviewOnly"):
        assert expected.get(key) == actual.get(key), (expected["name"], key)
    for key in ("confirmedMonthly", "conditionalMaxMonthly", "confirmedRate", "conditionalRate"):
        assert key in actual, (expected["name"], key)
assert len({c["name"] for c in candidates}) == 118 == len(candidates)
assert len({c["discoveryId"] for c in candidates if "discoveryId" in c}) == 100
assert {c["discoveryId"] for c in candidates if "discoveryId" in c} == set(GORILLA_PRODUCT_IDS)
old = json.loads((ROOT/"scripts/picking_evidence/baseline.json").read_text())
assert {_RENAMES.get(c["name"], c["name"]) for c in old["cards"]} <= set(cards)
assert len([c for c in candidates if not c.get("discoveryId")]) == 18
for name in ISSUER_NO_GENERAL:
    audited=cards[_RENAMES.get(name, name)]
    assert audited["benefitStatus"]=="verified_no_base" and audited["reviewOnly"] and not audited["cats"]
    assert all(audited.get(k) is None for k in ("components","txRule"))


# Independent, hand-calculated expectations (not derived from the calculator).
cases = [
    ("에너지플러스 현대카드", {"general":600000,"fuel":120000}, 800000, None, 0),
    ("굿데이카드", {"general":300000,"telecom":100000}, 600000, None, 0),
    ("K-패스 (신용)", {"general":300000,"transit":100000}, 500000, None, 0),
    ("신한카드 Mr.Life", {"general":500000,"rent":150000,"utility":100000}, 1000000, None, 0),
    (HYUN_ALPHA_T, {"general":100000,"online":100000,"overseas":100000,"rent":100000}, 0, None, 3400),
    (HYUN_ALPHA_T, {"transit":100000,"utility":100000,"tax":100000}, 500000, None, 0),
    (HYUN_ALPHA_T, {"overseas":3000000,"general":4000000}, 0, None, 88000),
    (SHIN_CLASSIC_Y, {"general":100000,"overseas":200000,"tax":100000}, 300000, None, 2100),
    (SHIN_CLASSIC_Y, {"tax":150000,"utility":200000}, 800000, None, 0),
    (SHIN_CLASSIC_Y, {"general":9000000}, 300000, None, 63000),
    (HANA_AMEX_SKY, {"general":1501,"overseas":1501,"rent":200000}, 0, None, 40),
    (HANA_AMEX_SKY, {"tax":1500000,"utility":150000,"rent":200000}, 500000, None, 0),
    (HANA_AMEX_SKY, {"general":399,"online":601,"overseas":10000}, 499999, None, 110),
    (HANA_WONDER, {"general":150000,"overseas":200000,"rent":200000,"tax":10000}, 0, None, 2450),
    (HANA_WONDER, {"utility":150000,"rent":200000,"tax":10000}, 0, None, 0),
    (SAMSUNG_MILEAGE, {"online":200000,"general":100000}, None, None, 3000),
    (AIR_ONE, {"general":300000,"online":200000}, 500000, None, 5000),
    (AIR_ONE, {"dept":500000}, 500000, None, 5000),
    (AIR_ONE, {"overseas":2500000}, 500000, None, 45000),
    (AIR_ONE, {"overseas":2500000}, 499999, None, 0),
    (AIR_ONE, {"rent":500000,"transit":100000,"general":1500}, 500000, None, 20),
    (AIR_ONE, {"general":1499}, 500000, None, 10),
    (EVERY_MILE, {"overseas":999499}, 0, None, 19980),
    (EVERY_MILE, {"overseas":999500}, 0, None, 20000),
    (EVERY_MILE, {"overseas":2500000}, 0, None, 35000),
    (OPUS, {"general":100000,"overseas":40000}, None, None, 1000),
    (NOL, {"overseas":700000}, 399999, None, 0),
    (NOL, {"overseas":700000}, 400000, None, 5000),
    (NOL, {"overseas":700000}, 799999, None, 5000),
    (NOL, {"overseas":700000}, 800000, None, 8000),
    (NOL, {"overseas":45000}, 800000, None, 4500),
    (TRAVLOG, {"overseas":700000,"general":800000}, 0, None, 29000),
    (TRAVLOG, {"overseas":1500000}, 0, None, 45000),
    (TRAVLOG_PLUS, {"overseas":1500000}, 0, None, 45000),
    (TRAVLOG, {"overseas":2500000}, 0, None, 50000 + (2500000 - 50000/0.03)*0.01),
    (SHIN_SOL_TRAVEL, {"general":12000000, "overseas":14000000}, 0, None, 100000),
    (SHIN_SOL_TRAVEL, {"general":100000, "overseas":200000, "tax":100000}, 0, None, 1500),
    (SHIN_HIPOINT_PLUS, {"general":1000000}, 499999, None, 5000),
    (SHIN_HIPOINT_PLUS, {"general":1000000}, 500000, None, 10000),
    (SHIN_HIPOINT_PLUS, {"general":1000000}, 999999, None, 10000),
    (SHIN_HIPOINT_PLUS, {"general":1000000}, 1000000, None, 15000),
    (SHIN_HIPOINT_PLUS, {"general":10000000}, 1500000, None, 70000),
    (SHIN_POINT_PLAN, {"general":1000000, "overseas":1000000}, 399999, None, 0),
    (SHIN_POINT_PLAN, {"general":1000000, "overseas":1000000}, 400000, None, 10000),
    (SHIN_POINT_PLAN, {"general":1000000, "overseas":1000000}, 800000, None, 15000),
    (SHIN_POINT_PLAN, {"general":5000000, "overseas":5000000}, 1200000, None, 50000),
    (SAMSUNG_GLOBAL, {"general":200000, "overseas":500000, "transit":50000}, 0, None, 11000),
    (SAMSUNG_GLOBAL, {"general":200000, "overseas":30000000}, 0, None, 301000),
    ("카드의정석2 SUPER", {"general":1510000}, 0, None, 30200),
    ("카드의정석2 SUPER", {"general":1230000, "rent":200000, "utility":80000}, 0, None, 24600),
    (COUPANG_WOW, {"general":1200000}, 0, None, 2000),
    (KA060, {"general":200000,"overseas":300000}, 499999, None, 0),
    (KA060, {"general":200000,"overseas":300000}, 500000, None, 5000),
    (KA120, {"general":700000}, 500000, None, 7000),
    (KA300, {"general":200000, "overseas":300000}, 499999, None, 0),
    (KA300, {"general":200000, "overseas":300000, "tax":50000}, 500000, None, 5000),
    (KAFIRST, {"general":1000000, "rent":200000}, 499999, None, 0),
    (KAFIRST, {"general":1000000, "rent":200000}, 500000, None, 10000),
    (PARIS, {"online":250000,"overseas":100000,"transit":50000,"rent":100000}, 0, None, 2450),
    ("카드의정석2 SUPER", {"general":100000,"transit":60000}, 0, 0, 2000),
    ("카드의정석2 SUPER", {"general":100000,"transit":60000}, 0, 50000, 3000),
    ("카드의정석2 SUPER", {"general":100000,"transit":60000}, 0, 100000, 3200),
    ("카드의정석2 SUPER", {"general":3000000,"overseas":2000001}, 0, None, 100000),
]
for name, spend, prev, transit, expected in cases:
    actual = evaluate(cards[name], spend, True, prior_eligible=prev, eligible_transit=transit)
    assert math.isclose(actual["monthly"], expected), (name, actual["monthly"], expected)
    assert math.isclose(sum(row["gain"] for row in actual["rows"]), expected)
    assert math.isclose(actual["total"], sum(spend.values()))
    if sum(spend.values()):
        assert math.isclose(actual["monthlyRate"], expected / sum(spend.values()) * 100)

qualified_cases = [
    (COUPANG_WOW, {"online":450000, "general":550000}, 0, {"coupang":400000}, 9200),
    (COUPANG_WOW, {"online":600000,"delivery":600000,"general":1500000}, 0, {"coupang":1200000}, 22000),
    (COUPANG_WOW, {"online":100000,"general":400000}, 0, {"coupang":600000}, 2800),
]
for name, spend, prev, special, expected in qualified_cases:
    result = evaluate(cards[name], spend, True, prior_eligible=prev, qualified=special)
    assert math.isclose(result["monthly"], expected, abs_tol=1e-7), (name, result["monthly"], expected)
    assert result["total"] == sum(spend.values()), "Details cannot inflate total spend"
# Independent card statements applied to explicit transaction lines and prior eligibility.
welfare_spend = {"dept":250000,"fuel":250000,"rent":250000,"subscription":15000,"overseas":100000}
welfare_groups = {"shopdept":"250000","fuel":"250000","mgmt":"250000","stream":"4999 5000 5001","overseas":"100000"}
onoff_spend={"online":150000,"cafe":150000,"transit":190000,"overseas":50000}
onoff_groups={"pay_online":"10000 "*15,"coffee":"10000 "*15,"bus":"20000","subway":"20000","taxi":"10000 "*15,"abroad":"50000"}
transaction_cases = [
    (SAMSUNG_KAKAOPAY, {"general":150000,"overseas":50000,"tax":100000,"transit":80000}, {"groups":{"dom_general":"150000","abroad":"50000"}},2000,"calculated"),
    (SAMSUNG_KAKAOPAY, {"general":150000}, None,0,"needs_detail"),
    (SAMSUNG_KAKAOPAY, {"general":150000}, {"groups":{"dom_general":"150001"}},0,"invalid_detail"),
    (KB_BEV5_SKY, {"general":4500,"overseas":1500}, {"previous":"500000","groups":{"weekday_eligible_general":"3000","weekend_eligible_general":"1500","weekend_eligible_overseas":"1500"}},54,"calculated"),
    (KB_BEV5_SKY, {"general":1500}, {"previous":"499999","groups":{"weekday_eligible_general":"1500"}},0,"unmet"),
    (KB_BEV5_SKY, {"general":40000000}, {"previous":"발급유예","groups":{"weekend_eligible_general":"40000000"}},300000,"calculated"),
    (HYUN_MOBILITY_PLATINUM, {"general":500000}, {"previous":"499999","groups":{"eligible_general":"500000"}},0,"unmet"),
    (HYUN_MOBILITY_PLATINUM, {"general":500000}, {"previous":"500000","groups":{"eligible_general":"500000"}},5000,"calculated"),
    (HYUN_MOBILITY_PLATINUM, {"general":2000000}, {"previous":"2000000","groups":{"eligible_general":"2000000"}},30000,"calculated"),
    (HYUN_MOBILITY_PLATINUM, {"general":500000}, {"previous":"500001","groups":{"eligible_general":"500000"}},0,"invalid_detail"),
    (LOTTE_HILTON_AMEX, {"general":2999,"overseas":2101,"tax":200000}, {"groups":{"eligible_general":"1499 1500","eligible_overseas":"2101"},"extra":{"point_won_100":"500"}},40,"calculated"),
    (LOTTE_HILTON_PREMIUM, {"general":2999,"overseas":2101,"tax":200000}, {"groups":{"eligible_general":"1499 1500","eligible_overseas":"2101"},"extra":{"point_won_100":"500"}},60,"calculated"),
    (LOTTE_HILTON_PREMIUM, {"general":2999,"overseas":2999}, {"groups":{"eligible_general":"2999","eligible_overseas":"2999"},"extra":{"point_won_100":"500"}},70,"calculated"),
    (LOTTE_HILTON_AMEX, {"general":1499}, {"groups":{"eligible_general":"1499"},"extra":{"point_won_100":"500"}},0,"calculated"),
    (LOTTE_HILTON_AMEX, {"general":1500}, {"groups":{"eligible_general":"1500"}},0,"needs_detail"),
    (SAMSUNG_ID_PLATINUM, {"general":100000,"overseas":200000,"tax":90000}, {"previous":"500000","groups":{"dom_general":"100000","abroad":"200000"}},4200,"calculated"),
    (SAMSUNG_ID_PLATINUM, {"general":100000}, {"previous":"499999","groups":{"dom_general":"100000"}},0,"unmet"),
    (SAMSUNG_ID_PLATINUM, {"general":100000}, {"previous":"발급유예","groups":{"dom_general":"100000"}},1200,"calculated"),
    (SAMSUNG_BONVOY_PRESTIGE, {"general":750,"overseas":750,"transit":90000}, {"groups":{"eligible_general":"374 376","eligible_overseas":"750"},"extra":{"point_won_100":"800"}},16,"calculated"),
    (SAMSUNG_BONVOY_PRESTIGE, {"general":1500}, {"groups":{"eligible_general":"1500"}},0,"needs_detail"),
    (SAMSUNG_BONVOY_PRESTIGE, {"general":1500}, {"groups":{"eligible_general":"1500"},"extra":{"point_won_100":"0"}},0,"invalid_detail"),
    (SHIN_BONVOY_BEST, {"general":300,"online":200,"tax":100000}, {"groups":{"eligible_general":"300","eligible_online":"200"},"extra":{"point_won_100":"800"}}, 8, "calculated"),
    (SHIN_BONVOY_BEST, {"general":150000,"overseas":100000}, {"groups":{"eligible_general":"150000"},"extra":{"point_won_100":"750"}}, 1125, "calculated"),
    (SHIN_BONVOY_BEST, {"general":150000}, {"groups":{"eligible_general":"150000"}}, 0, "needs_detail"),
    (WOORI_ALL_PREMIUM, {"general":1499}, {"groups":{"eligible_general":"1499"},"extra":{"point_won_100":"3,200"}}, 0, "calculated"),
    (WOORI_ALL_PREMIUM, {"general":800,"online":700}, {"groups":{"eligible_general":"800","eligible_online":"700"},"extra":{"point_won_100":"3,200"}}, 0, "calculated"),
    (WOORI_ALL_PREMIUM, {"general":300000,"overseas":250000}, {"groups":{"eligible_general":"300000"},"extra":{"point_won_100":"3,234"}}, 3234, "calculated"),
    (WOORI_ALL_PREMIUM, {"general":3000}, {"groups":{"eligible_general":"3000"}}, 0, "needs_detail"),
    (WOORI_ALL_PREMIUM, {"general":3000}, {"groups":{"eligible_general":"3000"},"extra":{"point_won_100":"0"}}, 0, "invalid_detail"),
    (NH_CLASSY_TRAVEL, {"general":19999,"tax":10000,"overseas":100000}, {"previous":"1000000","groups":{"eligible_general":"9999 10000","eligible_tax":"10000","eligible_overseas":"100000"}}, 3240, "calculated"),
    (NH_CLASSY_TRAVEL, {"overseas":100000}, {"previous":"1000001","groups":{"eligible_overseas":"100000"}}, 4000, "calculated"),
    (NH_CLASSY_TRAVEL, {"general":5000000,"overseas":2000000}, {"groups":{"eligible_general":"5000000","eligible_overseas":"2000000"}}, 100000, "calculated"),
    (NH_CLASSY_TRAVEL, {"general":9999}, {"groups":{"eligible_general":"9999"}}, 0, "calculated"),
    (HANA_TRAVLOG_SKY, {"general":1499}, {"groups":{"eligible_general":"1499"}}, 0, "calculated"),
    (HANA_TRAVLOG_SKY, {"general":1000,"overseas":2000,"tax":100000}, {"groups":{"eligible_general":"1000","eligible_overseas":"1000 1000"}}, 20, "calculated"),
    (HANA_TRAVLOG_SKY, {"general":1000,"overseas":2000}, {"groups":{"eligible_general":"1000"}}, 0, "calculated"),
    (SHIN_ANNIVERSE, {"overseas":50001}, {"previous":"299999","groups":{"foreign":"50001"}}, 0, "unmet"),
    (SHIN_ANNIVERSE, {"overseas":50001}, {"previous":"300000","groups":{"foreign":"50001"}}, 2500, "calculated"),
    (SHIN_ANNIVERSE, {"overseas":500000}, {"previous":"300000","groups":{"foreign":"50000 50000 50000"}}, 5000, "calculated"),
    (SHIN_ANNIVERSE, {"overseas":500000}, {"previous":"발급유예 500000","groups":{"foreign":"50000 50000 50000"}}, 7500, "calculated"),
    (WOORI_SHOPPER, {"overseas":230000,"general":400000,"utility":200000}, {"groups":{"ordinary_overseas":"230000","ordinary_general":"400000"}},6300,"calculated"),
    (WOORI_SHOPPER, {"online":120000}, None,0,"needs_detail"),
    (WOORI_MILEPOINT, {"general":150000}, {"groups":{"eligible_general":"150000"}},1000,"calculated"),
    (WOORI_MILEPOINT, {"overseas":150000}, {"groups":{"eligible_overseas":"150000"}},0,"needs_detail"),
    (WOORI_MILEPOINT, {"overseas":150000}, {"previous":"499999","groups":{"eligible_overseas":"150000"}},0,"unmet"),
    (WOORI_MILEPOINT, {"general":749,"overseas":750}, {"previous":"500000","groups":{"eligible_general":"749","eligible_overseas":"750"}},10,"calculated"),
    (WOORI_MILEPOINT, {"overseas":150000}, {"previous":"발급유예","groups":{"eligible_overseas":"150000"}},1000,"calculated"),

    (BC_SEVEN_FLEX, {"dept":400000}, {"previous":"299999","groups":{"flex_dept":"400000"}},0,"unmet"),
    (BC_SEVEN_FLEX, {"dept":400000}, {"previous":"발급유예","groups":{"flex_dept":"400000"}},10000,"calculated"),
    (BC_SEVEN_FLEX, {"online":500000}, {"previous":"600000","groups":{"pay":"500000"}},15000,"calculated"),
    (BC_SEVEN_FLEX, {"online":500000,"dept":500000,"general":500000}, {"previous":"1200000","groups":{"pay":"500000","flex_dept":"500000","health":"500000"}},50000,"calculated"),

    (SAMSUNG_TAP_NAVER, {"general":300000,"overseas":500000}, {"groups":{"dom_general":"250000","abroad":"500000"}},3750,"calculated"),
    (SAMSUNG_TAP_NAVER, {"general":300000}, None,0,"needs_detail"),
    (SAMSUNG_THE_ONE, {"general":499,"overseas":500}, {"groups":{"dom_general":"499","abroad":"500"}},10,"calculated"),
    (SAMSUNG_THE_ONE, {"general":499}, None,0,"needs_detail"),
    (SAMSUNG_KPASS, {"transit":100000,"cafe":50000,"subscription":40000,"online":500000}, {"previous":"399999","groups":{"transit":"100000"}},0,"unmet"),
    (SAMSUNG_KPASS, {"transit":100000,"cafe":50000,"subscription":40000,"online":500000}, {"previous":"400000","groups":{"transit":"100000","cafe":"50000","subscription":"40000","online":"500000"}},17000,"calculated"),
    (SAMSUNG_KPASS, {"transit":100000,"cafe":50000,"subscription":40000,"online":500000}, {"previous":"800000","groups":{"transit":"100000","cafe":"50000","subscription":"40000","online":"500000"}},34000,"calculated"),
    *[(name,{"general":1499,"overseas":1500},{"previous":"499999","groups":{"mr_general":"1499","mr_overseas":"1500"}},0,"unmet") for name in (AMEX_GREEN,AMEX_GOLD,AMEX_PLATINUM)],
    *[(name,{"general":1499,"overseas":1500},{"previous":"500000","groups":{"mr_general":"1499","mr_overseas":"1500"}},30,"calculated") for name in (AMEX_GREEN,AMEX_GOLD,AMEX_PLATINUM)],
    *[(name,{"general":499+500},{"previous":"발급유예","groups":{"mr_general":"499 500"}},10,"calculated") for name in (AMEX_GREEN,AMEX_GOLD,AMEX_PLATINUM)],

    (SAMSUNG_TAPTAP_O, {"overseas":250000}, None,0,"needs_detail"),
    (SAMSUNG_TAPTAP_O, {"overseas":250000,"general":250000}, {"groups":{"abroad":"200000"}},2600,"calculated"),
    (SAMSUNG_SELECT_ALL, {"overseas":250000,"general":700000}, {"groups":{"abroad":"200000","dom_general":"600000"}},8200,"calculated"),
    (SAMSUNG_SELECT_ALL, {"general":300000}, {"groups":{"dom_general":"300001"}},0,"invalid_detail"),
    (SAMSUNG_SELECT_ON, {"overseas":1500000,"general":900000}, {"groups":{"abroad":"1500000"}},30000,"calculated"),
    (SAMSUNG_SELECT_ON, {"general":450000}, {"groups":{}},0,"needs_detail"),
    (SAMSUNG_SELECT_UP, {"online":100000,"general":900000,"overseas":200000}, {"groups":{"dom_online":"100000","dom_general":"800000"}},4500,"calculated"),
    (SAMSUNG_SELECT_UP, {"overseas":1200000}, None,0,"needs_detail"),
    (SAMSUNG_ID_FIRST, {"general":800000,"overseas":500000}, {"previous":"499999","groups":{"dom_general":"800000","abroad":"500000"}},0,"unmet"),
    (SAMSUNG_ID_FIRST, {"general":800000,"overseas":500000}, {"previous":"500000","groups":{"dom_general":"800000","abroad":"500000"}},23000,"calculated"),
    (SAMSUNG_ID_FIRST, {"general":800000}, {"previous":"발급유예","groups":{"dom_general":"800000"}},8000,"calculated"),
    (SHIN_ACE, {"general":749}, {"groups":{"eligible_general":"749"}},0,"calculated"),
    (SHIN_ACE, {"general":750}, {"groups":{"eligible_general":"375 375"}},10,"calculated"),
    (SHIN_ACE, {"overseas":749,"general":749,"tax":100000}, {"groups":{"eligible_overseas":"749","eligible_general":"749"}},10,"calculated"),
    (SHIN_DISCOUNT_PLUS, {"general":1499999}, {"groups":{"eligible_general":"1499999"}},0,"calculated"),
    (SHIN_DISCOUNT_PLUS, {"general":1400000,"online":100000}, {"groups":{"eligible_general":"1400000","eligible_online":"100000"}},3000,"calculated"),
    (SHIN_DISCOUNT_PLUS, {"general":1799999}, {"groups":{"eligible_general":"1799999"}},3000,"calculated"),
    (SHIN_DISCOUNT_PLUS, {"general":1800000}, {"groups":{"eligible_general":"1800000"}},5000,"calculated"),
    (SHIN_DISCOUNT_PLUS, {"general":1800000}, {"groups":{"eligible_general":"1800001"}},0,"invalid_detail"),

    (BC_ALL, {"overseas":24000}, None, 0,"needs_detail"),
    (BC_ALL, {"overseas":24000}, {"previous":"299999","groups":{"abroad":"24000"}},0,"unmet"),
    (BC_ALL, {"overseas":36000,"cafe":5999,"cvs":9999}, {"previous":"300000","groups":{"abroad":"24000","coffee":"2999 3000","cvs":"4999 5000"}},1120,"calculated"),
    (BC_ALL, {"overseas":300000,"transit":100000}, {"previous":"599999","groups":{"abroad":"300000","transit":"100000"}},10000,"calculated"),
    (BC_ALL, {"overseas":300000,"transit":100000}, {"previous":"600000","groups":{"abroad":"300000","transit":"100000"}},20000,"calculated"),
    (BC_ALL, {"overseas":300000,"transit":100000,"telecom":50000}, {"previous":"1000000","groups":{"abroad":"300000","transit":"100000","telecom":"50000"}},26500,"calculated"),

    (NH_EASY,{"general":200000,"online":300000,"overseas":400000,"tax":50000},{"groups":{"offline_general":"100000","internet_general":"100000","internet_online":"300000","foreign":"400000"}},13000,"calculated"),
    (NH_EASY,{"online":4500000,"overseas":2000000},{"groups":{"internet_online":"4500000","foreign":"2000000"}},100000,"calculated"),
    (NH_EASY,{"online":100000},{"groups":{"offline_online":"100000","internet_online":"100000"}},0,"invalid_detail"),
    (HYUN_GREEN4,{"general":4639,"overseas":100000,"tax":100000},{"previous":"500000","groups":{"ordinary_general":"4639","ordinary_overseas":"100000"}},70*2/3+1000,"calculated"),
    (HYUN_GREEN4,{"general":100000},{"previous":"499999","groups":{"ordinary_general":"100000"}},0,"unmet"),
    (HYUN_GREEN4,{"general":10000000},{"previous":"발급유예","groups":{"ordinary_general":"10000000"}},100000,"calculated"),
    (HYUN_PURPLE,{"general":55500},{"previous":"500000","groups":{"ordinary_general":"55500"}},833*2/3,"calculated"),
    (HYUN_PURPLE,{"general":55500},{"previous":"500000","groups":{"skypass_general":"55500"}},560,"calculated"),
    (HYUN_PURPLE,{"general":100000,"overseas":100000},{"previous":"발급유예","groups":{"ordinary_general":"100000","skypass_overseas":"100000"}},0,"invalid_detail"),
    (HYUN_PURPLE,{"general":55500},{"previous":"499999","groups":{"skypass_general":"55500"}},0,"unmet"),
    (HYUN_NAVER3,{"general":12345,"tax":100000},{"previous":"400000","groups":{"ordinary_general":"12345"}},62,"calculated"),
    (HYUN_NAVER3,{"general":12345},{"previous":"399999","groups":{"ordinary_general":"12345"}},0,"unmet"),
    (HYUN_NAVER3,{"general":200,"online":300000},{"previous":"발급유예","groups":{"ordinary_general":"100 100"}},2,"calculated"),
    (HYUN_M,{"general":4639},{"previous":"499999","groups":{"ordinary_general":"4639"}},0,"unmet"),
    (HYUN_M,{"general":4639,"overseas":100000},{"previous":"500000","groups":{"ordinary_general":"4639","ordinary_overseas":"100000"}},70*2/3+1000,"calculated"),
    (HYUN_M,{"general":100},{"previous":"발급유예","groups":{"ordinary_general":"50 50"}},4/3,"calculated"),
    (HYUN_SUMMIT,{"general":12000000},{"previous":"500000","groups":{"ordinary_general":"12000000"}},120000,"calculated"),
    (HYUN_SUMMIT,{"general":55500,"rent":120000},{"previous":"발급유예","groups":{"ordinary_general":"55500"}},833*2/3,"calculated"),
    (HYUN_SUMMIT,{"general":55500},{"previous":"499999","groups":{"ordinary_general":"55500"}},0,"unmet"),
    (KB_HERITAGE_SMART,{"general":2998},{"groups":{"ordinary_general":"1499 1499"}},20,"calculated"),
    (KB_HERITAGE_SMART,{"general":2998},{"groups":{"ordinary_general":"2998"}},30,"calculated"),
    (KB_HERITAGE_SMART,{"general":1500,"overseas":1250,"rent":250000},{"groups":{"ordinary_general":"1500","ordinary_overseas":"1250"}},50,"calculated"),
    (KB_HERITAGE_SMART,{"general":20000},{"groups":{"ordinary_general":"21000"}},0,"invalid_detail"),
    (JADE_CLASSIC,{"general":50000,"overseas":25000},{"groups":{"ordinary_general":"25000 25000","ordinary_overseas":"25000"}},750,"calculated"),
    (JADE_CLASSIC,{"general":100},{"groups":{"ordinary_general":"50 50"}},2,"calculated"),
    (JADE_PRIME,{"general":3000000,"overseas":150000},{"previous":"1999999","groups":{"ordinary_general":"3000000"}},30000,"calculated"),
    (JADE_PRIME,{"general":3000000,"overseas":150000},{"previous":"2000000","groups":{"ordinary_general":"3000000"}},45000,"calculated"),
    (JADE_FIRST,{"general":7500000,"online":2000000},{"previous":"2000000","groups":{"ordinary_general":"7500000","ordinary_online":"2000000"}},100000,"calculated"),
    (JADE_FIRST,{"general":500000},{"previous":"0","groups":{"ordinary_general":"500000"}},5000,"calculated"),
    (JADE_CENTUM,{"general":10000000},{"previous":"1999999","groups":{"ordinary_general":"10000000"}},100000,"calculated"),
    (JADE_CENTUM,{"general":20000},{"previous":"2000000","groups":{"ordinary_general":"20000"}},300,"calculated"),
    (MOVING_ALLDAY,{"online":2500000,"delivery":50000,"general":100000,"transit":500000},{"groups":{"shop":"500000","pay_online_double":"2000000","delivery":"50000","base_general_double":"100000","transit":"500000"}},47000,"calculated"),
    (MOVING_ALLDAY,{"mart":3000000,"general":200000},{"groups":{"mart":"3000000","base_general":"200000"}},51000,"calculated"),
    (MOVING_ONLINE,{"subscription":40000,"dining":6000,"cafe":8000,"online":1500000},{"previous":"500000","groups":{"ai":"30000","digital":"10000","food":"6000","food_cafe":"8000","pay_online_double":"1500000"}},50000,"calculated"),
    (MOVING_ONLINE,{"subscription":40000,"online":100000},{"previous":"499999","groups":{"ai":"30000","digital":"10000","pay_online":"100000"}},1500,"calculated"),
    (MOVING_PLAY,{"cafe":25000,"cvs":31000,"online":100000,"delivery":100000,"subscription":10000},{"previous":"500000","groups":{"coffee":"5000","coffee_double":"20000","cvs":"1000","cvs_double":"30000","shop":"60000","fashion":"40000","delivery":"100000","sub":"10000"}},39100,"calculated"),
    (MOVING_PLAY,{"cafe":10000},{"previous":"499999","groups":{"coffee":"10000"}},0,"unmet"),
    (MOVING_PLAY,{"cafe":5},{"previous":"발급유예","groups":{"coffee":"5"}},2,"calculated"),
    (MOVING_LIFE,{"fuel":100000,"rent":60000,"telecom":90000,"general":200000,"utility":20000,"online":75000,"subscription":40000},{"previous":"500000","groups":{"gas":"40000","ev":"60000","management":"60000","tel":"90000","utility":"20000","clinic":"100000","academy":"100000","shop_double":"75000","sub":"40000"}},60000,"calculated"),
    (MOVING_GLOBAL,{"overseas":17000000,"online":2100000,"mart":200000},{"groups":{"foreign":"17000000","shop":"100000","pay_double":"2000000","mart":"200000"}},330000,"calculated"),
    (MOVING_GLOBAL,{"overseas":26},{"groups":{"foreign":"26"}},1,"calculated"),
    (NH_DISCOUNT,{"general":1000000,"overseas":2000000},{"previous":"400000","groups":{"base_general":"4.1:1000000","foreign":"1.1:500000 2.1:500000 3.1:500000 5.1:500000"}},40000,"calculated"),
    (NH_DISCOUNT,{"general":2600000,"overseas":1000000},{"previous":"400000","groups":{"base_general":"1.1:600000 1.3:200000 2.1:1000000 4.1:800000","foreign":"1.2:500000 3.1:500000"}},38000,"calculated"),
    (NH_DISCOUNT,{"general":1000000,"overseas":1500000},{"previous":"400000","groups":{"base_general":"4.1:1000000","foreign":"1.1:500000 2.1:500000 3.1:500000 5.1:1000"}},0,"invalid_detail"),
    (NH_DISCOUNT,{"rent":90000,"utility":60000,"online":100000,"mart":50000,"general":750000,"subscription":20000},{"previous":"400000","groups":{"home_bills":"2.1:60000","management":"1.1:90000","grocery":"3.1:50000","grocery_nh":"4.1:50000","mart":"5.1:50000","insurance":"6.1:700000","pets":"7.1:50000","stream":"8.1:20000"}},28200,"calculated"),
    (NH_DISCOUNT,{"rent":60000,"online":50000},{"previous":"발급유예","groups":{"management":"1.1:60000","grocery_nh":"1.2:50000"}},1000,"calculated"),
    (NH_DISCOUNT,{"rent":60000,"online":50000},{"previous":"발급유예 400000","groups":{"management":"1.1:60000","grocery_nh":"1.2:50000"}},10000,"calculated"),
    (NH_DISCOUNT,{"online":50000},{"previous":"400000","groups":{"grocery_nh":"1.1:25000","base_online":"1.1:25000"}},0,"invalid_detail"),
    (NH_DISCOUNT,{"online":50000},{"previous":"399999","groups":{"grocery_nh":"1.1:50000"}},0,"unmet"),
    (NH_PLAY,{"online":70000,"telecom":60000,"general":50000,"cafe":20000},{"previous":"700000","groups":{"games":"1:20000 1:20000 2:30000","mobile":"60000","film":"1:15000 2:15000","cafe":"1:10000 2:10000"},"extra":{"filmLeft":"5000"}},20000,"calculated"),
    (NH_PLAY,{"general":50000,"transit":50000,"online":40000},{"previous":"300000","groups":{"fitness":"50000","transport":"50000","shopbooks":"1:20000 2:20000"}},7000,"calculated"),
    (NH_PLAY,{"general":50000,"online":20000},{"previous":"300000","groups":{"fitness":"50000","games":"1:20000"}},0,"invalid_detail"),
    (NH_PLAY,{"general":20000,"cvs":10000},{"previous":"300000","groups":{"hair":"1:20000","cvs":"1:10000"}},0,"invalid_detail"),
    (NH_PLAY,{"general":20000},{"previous":"300000","groups":{"film":"1:20000"}},0,"needs_detail"),
    (NH_PLAY,{"general":20000},{"previous":"300000","groups":{"film":"1:20000"},"extra":{"filmLeft":"5001"}},0,"invalid_detail"),
    (NH_BD,{"online":160000,"transit":40000,"delivery":40000},{"previous":"300000","groups":{"online_base":"100000","online_double":"60000","transit":"40000","delivery":"40000"}},9000,"calculated"),
    (NH_BD,{"online":100000,"telecom":60000},{"previous":"700000","groups":{"online_double":"100000","mobile":"60000"}},16000,"calculated"),
    (NH_BD,{"online":300000},{"previous":"1500000","groups":{"online_base":"300000"}},20000,"calculated"),
    (NH_BD,{"online":100000},{"previous":"299999","groups":{"online_base":"100000"}},0,"unmet"),
    (NH_FLEX,{"cafe":27000,"delivery":45000,"subscription":7000,"general":10000,"transit":50000,"telecom":50000,"online":60000,"cvs":10000},{"previous":"300000","groups":{"star":"1:12000 1:5000 2:10000","yt":"7000","delivery":"1:15000 2:30000","movies":"10000","transit":"50000","mobile":"50000","shops":"1:20000 2:40000","cvs":"1:10000","nh_pay":"1:20000 2:40000"}},28500,"calculated"),
    (NH_FLEX,{"online":40000},{"previous":"발급유예","groups":{"shops":"1:20000 2:20000","nh_pay":"1:20000 2:20000"}},4000,"calculated"),
    (NH_FLEX,{"online":20000},{"previous":"300000","groups":{"nh_pay":"1:20000 2:20000"}},0,"invalid_detail"),
    (NH_FLEX,{"online":20000},{"previous":"299999","groups":{"shops":"1:20000"}},0,"unmet"),
    (NH_STREAMING,{"subscription":42000,"cafe":16000,"online":80000},{"previous":"400000","groups":{"naver":"4900 4900","wow":"7890","netflix":"14500","melon":"9800","starbucks":"1:5000 1:5000 2:6000","pay":"1:20000 1:20000 2:40000"}},20000,"calculated"),
    (NH_STREAMING,{"subscription":20000,"cafe":30000,"online":50000},{"previous":"발급유예","groups":{"naver":"4900","netflix":"9900","starbucks":"1:3000 1:10000 2:3000 3:10000","pay":"1:19999 1:20000"}},13850,"calculated"),
    (NH_STREAMING,{"online":20000},{"previous":"399999","groups":{"pay":"1:20000"}},0,"unmet"),
    (NH_STREAMING,{"subscription":4899},{"previous":"400000","groups":{"naver":"4900"}},0,"invalid_detail"),
    (LOCA365,{"rent":150000,"utility":50000,"telecom":70000,"transit":50000,"general":100000,"delivery":50000,"subscription":10000},{"previous":"500000","groups":{"management":"150000","energy":"50000","mobile":"70000","cityTransit":"50000","insurance":"50000","study":"50000","delivery":"50000","stream":"10000"}},36500,"calculated"),
    (LOCA365,{"rent":40000,"telecom":85000,"subscription":12000},{"previous":"500000","groups":{"management":"19999 20000","mobile":"15000 20000 50000","stream":"5000 7000"}},5500,"calculated"),
    (LOCA365,{"rent":100000},{"previous":"499999","groups":{"management":"100000"}},0,"unmet"),
    (LOCA365,{"delivery":50000},{"previous":"발급유예","groups":{"delivery":"50000"}},5000,"calculated"),
    (LOCA365,{"transit":50000},{"previous":"500000","groups":{"cityTransit":"10000 10000 10000 10000 10000"}},0,"calculated"),
    (LOCA365,{"delivery":100000},{"previous":"500000","groups":{"delivery":"100001"}},0,"invalid_detail"),
    (IBK_IALL,{"general":100000,"online":200000,"transit":50000,"subscription":100000},{"previous":"499999","groups":{"all_general":"100000","shops":"200000","transport":"50000","membership":"100000"}},500,"calculated"),
    (IBK_IALL,{"general":100000,"fuel":800000,"subscription":100000},{"previous":"500000","groups":{"all_general":"100000","fuel":"800000","membership":"100000"},"extra":{"preferred":"0"}},10500,"calculated"),
    (IBK_IALL,{"general":100000,"fuel":800000,"subscription":100000},{"previous":"500000","groups":{"all_general":"100000","fuel":"800000","membership":"100000"},"extra":{"preferred":"1"}},15000,"calculated"),
    (IBK_IALL,{"general":100000,"subscription":1000000},{"previous":"발급유예","groups":{"all_general":"100000","membership":"1000000"}},20500,"calculated"),
    (IBK_IALL,{"subscription":1000000},{"previous":"699999","groups":{"membership":"1000000"},"extra":{"preferred":"0"}},20000,"calculated"),
    (IBK_IALL,{"subscription":1000000},{"previous":"700000","groups":{"membership":"1000000"},"extra":{"preferred":"0"}},30000,"calculated"),
    (IBK_IALL,{"subscription":1000000},{"previous":"1000000","groups":{"membership":"1000000"},"extra":{"preferred":"0"}},40000,"calculated"),
    (IBK_IALL,{"general":100000},{"groups":{"all_general":"100000"}},500,"calculated"),
    (IBK_IALL,{"online":100000},{"previous":"500000","groups":{"shops":"100000"}},0,"needs_detail"),
    (NH_JAPAN,{"general":100000,"online":100000,"overseas":600000},{"previous":"300000","groups":{"base_general":"100000","shops":"100000","foreign":"100000","japan":"500000"},"extra":{"japanRemaining":"35000"}},38000,"calculated"),
    (NH_JAPAN,{"overseas":100000},{"previous":"299999","groups":{"foreign":"50000","japan":"50000"}},750,"calculated"),
    (NH_JAPAN,{"overseas":100000},{"previous":"300000","groups":{"japan":"100000"}},0,"needs_detail"),
    (NH_JAPAN,{"general":19999,"overseas":3000000},{"groups":{"base_general":"9999 10000","foreign":"3000000"}},30000,"calculated"),
    (NH_JAPAN,{"overseas":5000},{"previous":"300000","groups":{"japan":"5000"},"extra":{"japanRemaining":"100000"}},500,"calculated"),
    (NH_JAPAN,{"overseas":100000},{"previous":"300000","groups":{"japan":"100000"},"extra":{"japanRemaining":"0"}},0,"calculated"),
    (NH_JAPAN,{"overseas":100000},{"groups":{"japan":"100000"}},0,"needs_detail"),

    (IBK_POINT,{"general":100000},{"previous":"499999","groups":{"purchase_general":"100000"}},0,"unmet"),
    (IBK_POINT,{"general":199999},{"previous":"500000","groups":{"purchase_general":"99999 100000"}},1399.994,"calculated"),
    (IBK_POINT,{"general":599999},{"previous":"500000","groups":{"purchase_general":"299999 300000"}},5699.992,"calculated"),
    (IBK_POINT,{"general":1399999},{"previous":"발급유예","groups":{"purchase_general":"699999 700000"}},23099.989,"calculated"),
    (IBK_POINT,{"general":1999999},{"previous":"500000","groups":{"purchase_general":"999999 1000000"}},50000,"calculated"),
    (IBK_POINT,{"general":999999},{"previous":"500000","groups":{"purchase_general":"999999"}},21999.978,"calculated"),
    (IBK_POINT,{"general":1000000},{"previous":"500000","groups":{"purchase_general":"1000000"}},33000,"calculated"),
    (IBK_POINT,{"general":100000,"overseas":1500000},{"previous":"500000","groups":{"purchase_general":"100000","purchase_overseas":"1500000"}},50000,"calculated"),
    (IBK_POINT,{"general":100000,"tax":200000},{"previous":"500000","groups":{"purchase_general":"100000"}},800,"calculated"),
    (IBK_POINT38,{"overseas":300000},{"previous":"499999","groups":{"foreign":"300000"}},0,"unmet"),
    (IBK_POINT38,{"overseas":300000},{"previous":"500000","groups":{"foreign":"300000"}},19500,"calculated"),
    (IBK_POINT38,{"overseas":400000,"online":2400000,"fuel":1200000},{"previous":"500000","groups":{"foreign":"400000","shops":"2200000","base_online":"200000","gas":"1200000"}},82000,"calculated"),
    (IBK_POINT38,{"online":100000},{"previous":"500000","groups":{"base_online":"100000","shops":"100000"}},0,"invalid_detail"),

    (IBK_IMILE,{"general":500000},{"previous":"499999","groups":{"earn_general":"500000"}},0,"unmet"),
    (IBK_IMILE,{"general":249,"online":251},{"previous":"500000","groups":{"earn_general":"249","earn_online":"251"}},10,"calculated"),
    (IBK_IMILE,{"overseas":499},{"previous":"발급유예","groups":{"foreign":"499"}},0,"calculated"),
    (IBK_IMILE,{"overseas":500},{"previous":"발급유예","groups":{"foreign":"500"}},20,"calculated"),
    (IBK_IMILE,{"overseas":3000000},{"previous":"500000","groups":{"foreign":"3000000"}},50000,"calculated"),
    (IBK_IMILE,{"overseas":1900000,"dept":400000,"cafe":25000,"tax":100000},{"previous":"500000","groups":{"foreign":"1900000","duty_dept":"400000","starbucks":"10000","earn_cafe":"15000"}},47150,"calculated"),
    (IBK_IMILE,{"cafe":9999},{"previous":"500000","groups":{"starbucks":"9999"}},0,"calculated"),
    (IBK_IMILE,{"cafe":20000},{"previous":"500000","groups":{"starbucks":"10000 10000"}},0,"invalid_detail"),
    (IBK_IMILE,{"general":500000},{"groups":{"earn_general":"500000"}},0,"needs_detail"),

    (TX_VEGAS, {"general":199999}, {"groups":{"purchase_general":"99999 100000"}},1499.995,"calculated"),
    (TX_VEGAS, {"general":599999}, {"groups":{"purchase_general":"299999 300000"}},7499.99,"calculated"),
    (TX_VEGAS, {"general":999999}, {"groups":{"purchase_general":"499999 500000"}},17499.985,"calculated"),
    (TX_VEGAS, {"general":5000000,"overseas":5000000}, {"groups":{"purchase_general":"5000000","purchase_overseas":"5000000"}},100000,"calculated"),
    (TX_VEGAS, {"general":100000,"tax":100000}, {"groups":{"purchase_general":"100000"}},1000,"calculated"),
    (TX_LONDON, {"online":100000,"overseas":200000}, {"groups":{"base_online":"100000","paid_overseas":"200000"}},4100,"calculated"),
    (TX_LONDON, {"general":100000,"rent":100000}, {"groups":{"base_general":"100000"}},700,"calculated"),
    (TX_LONDON, {"general":100000}, {"groups":{"base_general":"100000","paid_general":"100000"}},0,"invalid_detail"),

    (BC_ONOFF,onoff_spend,{"previous":"299999","groups":onoff_groups},0,"unmet"),
    (BC_ONOFF,onoff_spend,{"previous":"300000","groups":onoff_groups},15000,"calculated"),
    (BC_ONOFF,onoff_spend,{"previous":"599999","groups":onoff_groups},15000,"calculated"),
    (BC_ONOFF,onoff_spend,{"previous":"600000","groups":onoff_groups},25000,"calculated"),
    (BC_ONOFF,onoff_spend,{"previous":"899999","groups":onoff_groups},25000,"calculated"),
    (BC_ONOFF,onoff_spend,{"previous":"900000","groups":onoff_groups},40000,"calculated"),
    (BC_ONOFF,onoff_spend,{"previous":"발급유예 900000","groups":onoff_groups},40000,"calculated"),
    (BC_ONOFF,{"online":50000,"transit":55000},{"previous":"300000","groups":{"pay_online":"50000","bus":"25000","subway":"25000","taxi":"5000"}},5500,"calculated"),
    (BC_ONOFF,{"transit":10000},{"previous":"300000","groups":{"pay_transit":"10000","taxi":"10000"}},0,"invalid_detail"),
    (BC_ONOFF,{"overseas":1000000},{"previous":"300000","groups":{"abroad":"1000000"}},5000,"calculated"),

    (ZERO_UP, {"online":199999}, {"groups":{"upgrade_online":"99999 100000"}},2399.992,"calculated"),
    (ZERO_UP, {"online":100000}, {"groups":{"upgrade_online":"50000 50000"}},800,"calculated"),
    (ZERO_UP, {"online":100000}, {"groups":{"base_online":"100000"}},800,"calculated"),
    (ZERO_UP, {"online":100000}, {"groups":{"upgrade_online":"100000","base_online":"100000"}},0,"invalid_detail"),
    (ZERO_UP, {"online":100000,"overseas":100000,"rent":200000,"transit":60000}, {"groups":{"upgrade_online":"100000","base_overseas":"100000","base_transit":"30000"}},2640,"calculated"),
    (ZERO_UP, {"fuel":50000000}, {"groups":{"upgrade_fuel":"50000000"}},800000,"calculated"),
    (ZERO_UP, {"rent":200000}, {"groups":{}},0,"needs_detail"),

    (LOCA_EAT, {"dining":20000}, {"previous":"399999","groups":{"restaurant":"20000"}},0,"unmet"),
    (LOCA_EAT, {"dining":10000,"delivery":3000,"cafe":3000,"subscription":4000},
     {"previous":"400000","groups":{"restaurant":"10000","delivery":"3000","coffee":"3000","member":"4000"}},12000,"calculated"),
    (LOCA_EAT, {"dining":20000,"delivery":2000}, {"previous":"400000","groups":{"restaurant":"20000","delivery":"2000"}},13000,"calculated"),
    (LOCA_EAT, {"cafe":10000}, {"previous":"발급유예","groups":{"coffee":"10000"}},6000,"calculated"),
    (LOCA_PLAY, {"fuel":10000,"general":5000,"subscription":6000},
     {"previous":"400000","groups":{"fuel":"10000","movie":"5000","stream":"5000","member":"1000"}},12600,"calculated"),
    (LOCA_PLAY, {"fuel":10000,"general":5000,"subscription":7000},
     {"previous":"400000","groups":{"fuel":"10000","movie":"5000","stream":"5000","member":"2000"}},13000,"calculated"),
    (LOCA_PLAY, {"subscription":6000}, {"previous":"400000","groups":{"stream":"6000","member":"6000"}},0,"invalid_detail"),
    (LOCA_PLAY, {"fuel":100000}, {"previous":"399999","groups":{"fuel":"100000"}},0,"unmet"),
    (LOCA_PLAY, {"fuel":100000}, {"previous":"발급유예","groups":{"fuel":"100000"}},13000,"calculated"),

    (SAMSUNG_WELFARE, welfare_spend, {"previous":"299999","groups":welfare_groups},1500,"calculated"),
    (SAMSUNG_WELFARE, welfare_spend, {"previous":"300000","groups":welfare_groups},14500,"calculated"),
    (SAMSUNG_WELFARE, welfare_spend, {"previous":"599999","groups":welfare_groups},14500,"calculated"),
    (SAMSUNG_WELFARE, welfare_spend, {"previous":"600000","groups":welfare_groups},24500,"calculated"),
    (SAMSUNG_WELFARE, welfare_spend, {"previous":"999999","groups":welfare_groups},24500,"calculated"),
    (SAMSUNG_WELFARE, welfare_spend, {"previous":"1000000","groups":welfare_groups},44500,"calculated"),
    (SAMSUNG_WELFARE, welfare_spend, {"previous":"발급유예","groups":welfare_groups},14500,"calculated"),
    (SAMSUNG_WELFARE, welfare_spend, {"previous":"발급유예 600000","groups":welfare_groups},24500,"calculated"),
    (SAMSUNG_WELFARE, {"overseas":40000000}, {"groups":{"overseas":"40000000"}},500000,"calculated"),
    (SAMSUNG_WELFARE, {"overseas":100000}, {"groups":{"overseas":"100000"}},1500,"calculated"),
    (SAMSUNG_WELFARE, welfare_spend, {"groups":welfare_groups},0,"needs_detail"),
    (SAMSUNG_WELFARE, {"online":120000}, {"previous":"300000","groups":{"shoponline":"60000","books":"60000"}},8000,"calculated"),
    (SAMSUNG_WELFARE, {"online":100000}, {"previous":"300000","groups":{"shoponline":"60000","books":"60000"}},0,"invalid_detail"),
    (SAMSUNG_WELFARE, {"subscription":4999}, {"previous":"300000","groups":{"stream":"4999"}},0,"calculated"),

    (MONIMO_PAY, {"general":40000,"subscription":10000}, {"previous":"299999","extra":{"login":"1"},"groups":{"pay_general":"40000","member":"10000"}},0,"unmet"),
    (MONIMO_PAY, {"general":40000,"subscription":10000}, {"previous":"300000","extra":{"login":"1"},"groups":{"pay_general":"40000","member":"10000"}},11000,"calculated"),
    (MONIMO_PAY, {"general":40000,"subscription":10000}, {"previous":"300000","extra":{"login":"0"},"groups":{"pay_general":"40000","member":"10000"}},9000,"calculated"),
    (MONIMO_PAY, {"general":40000,"subscription":10000}, {"previous":"발급유예","groups":{"pay_general":"40000","member":"10000"}},11000,"calculated"),
    (MONIMO_PAY, {"general":40000}, {"previous":"300000","groups":{"pay_general":"40000"}},0,"needs_detail"),
    (MONIMO_PAY, {"general":40000}, {"previous":"300000","extra":{"login":"2"},"groups":{"pay_general":"40000"}},0,"invalid_detail"),
    (MONIMO_PAY, {"general":100000,"online":300000,"subscription":30000}, {"previous":"599999","extra":{"login":"0"},"groups":{"pay_general":"100000","pay_online":"300000","member":"30000"}},15000,"calculated"),
    (MONIMO_PAY, {"general":100000,"online":300000,"subscription":30000}, {"previous":"600000","extra":{"login":"0"},"groups":{"pay_general":"100000","pay_online":"300000","member":"30000"}},27000,"calculated"),
    (MONIMO_PAY, {"general":200000,"subscription":30000}, {"previous":"발급유예 650000","groups":{"pay_general":"200000","member":"30000"}},27000,"calculated"),
    (MONIMO_PAY, {"general":200000,"subscription":30000}, {"previous":"발급유예 1000000","groups":{"pay_general":"200000","member":"30000"}},40000,"calculated"),
    (MONIMO_PAY, {"subscription":10000}, {"previous":"300000","groups":{"pay_subscription":"10000","member":"10000"}},0,"invalid_detail"),
    (MONIMO_PAY, {"subscription":10000}, {"previous":"300000","groups":{"member":"10000"}},5000,"calculated"),

    (SAMSUNG_SIMPLE, {"general":199999}, {"previous":"","groups":{"base_general":"99999 100000"}},1699.993,"calculated"),
    (SAMSUNG_SIMPLE, {"subscription":12000,"general":35000}, {"previous":"300000","groups":{"membership":"6000 6000","cinema":"5000 15000 15000"}},8140,"calculated"),
    (SAMSUNG_SIMPLE, {"subscription":12000,"general":35000}, {"previous":"299999","groups":{"membership":"6000 6000","cinema":"5000 15000 15000"}},329,"calculated"),
    (SAMSUNG_SIMPLE, {"subscription":12000,"general":35000}, {"previous":"발급유예","groups":{"membership":"6000 6000","cinema":"5000 15000 15000"}},8140,"calculated"),
    (SAMSUNG_SIMPLE, {"subscription":6000}, {"previous":"","groups":{"membership":"6000"}},0,"needs_detail"),
    (SAMSUNG_SIMPLE, {"general":310000}, {"previous":"300000","groups":{"cinema":"310000"}},3100,"calculated"),
    (SAMSUNG_SIMPLE, {"general":300000}, {"previous":"300000","groups":{"cinema":"300000"}},3000,"calculated"),
    (SAMSUNG_SIMPLE, {"subscription":16000}, {"previous":"300000","groups":{"membership":"12000 4000"}},5028,"calculated"),
    (SAMSUNG_SIMPLE, {"general":100000,"transit":60000,"tax":50000}, {"previous":"","groups":{"base_general":"100000"}},1000,"calculated"),

    (LINE_FRIENDS, {"online":190000,"subscription":10000,"general":100000,"rent":200000,"tax":100000},
     {"groups":{"naverOnline":"160000","naverDigital":"10000","other_online":"30000","other_general":"100000"}},4050,"calculated"),
    (LINE_FRIENDS, {"online":100000}, {"groups":{"other_online":"100000"}},500,"calculated"),
    (LINE_FRIENDS, {"online":100000}, {"groups":{"naverOnline":"100000","other_online":"100000"}},0,"invalid_detail"),
    (LINE_FRIENDS, {"general":50000}, {"groups":{}},0,"needs_detail"),
    (LINE_FRIENDS, {"overseas":10000000}, {"groups":{"other_overseas":"10000000"}},50000,"calculated"),

    (TMONEY, {"transit":80000,"dept":100000,"cvs":10000,"telecom":100000},
        {"previous":"300000","groups":{"mobile":"25000","go":"1:50000","dept":"3:100000","cvs":"4:10000","tel":"90000"}}, 12000, "calculated"),
    (TMONEY, {"transit":80000}, {"previous":"500000","groups":{"go":"1:50000 1:10000 3:10000"}}, 4000, "calculated"),
    (TMONEY, {"transit":80000}, {"previous":"299999","groups":{"mobile":"80000"}}, 0, "unmet"),
    (ROUTINE, {"rent":150000,"utility":60000,"overseas":100000},
        {"previous":"500000","groups":{"lifeRent":"150000","lifeUtility":"60000","abroad":"100000"},"extra":{"remaining":"1000"}},6000,"calculated"),
    (ROUTINE, {"overseas":100000}, {"previous":"500000","groups":{"abroad":"100000"}},0,"needs_detail"),
    (ROUTINE, {"overseas":100000}, {"previous":"500000","groups":{"abroad":"100000"},"extra":{"remaining":"0"}},0,"calculated"),
    (ROUTINE, {"overseas":100000}, {"previous":"500000","groups":{"abroad":"100000"},"extra":{"remaining":"60001"}},0,"invalid_detail"),
    (ROUTINE, {"online":250000,"telecom":100000},
        {"previous":"1000000","groups":{"pay":"49999 50000 50000 50000 50000","tel":"20000 80000"}},6000,"calculated"),
    (ALPHAS, {"online":160000,"mart":200000,"cafe":100000,"cvs":100000},
        {"previous":"400000","groups":{"online":"160000","mart":"200000","cafe":"100000","cvs":"100000"}},15000,"calculated"),
    (ALPHAS, {"online":500000,"transit":200000,"cafe":200000,"cvs":200000},
        {"previous":"1200000","groups":{"online":"500000","cafe":"200000","cvs":"200000","transit":"200000"}},50000,"calculated"),
    (ALPHAR, {"rent":400000,"utility":100000,"cvs":150000},
        {"previous":"800000","groups":{"rent":"400000","utility":"100000","cvs":"150000"}},25000,"calculated"),
    (ALPHAH, {"general":300000,"utility":100000,"rent":200000},
        {"previous":"800000","groups":{"edu":"150000","care":"150000","gas":"100000","rent":"200000"}},30000,"calculated"),
    (ALPHAO, {"fuel":400000,"general":50000},
        {"previous":"1199999","groups":{"fuel":"400000","car":"50000"}},20000,"calculated"),
    (ALPHAB, {"general":1000000}, {"previous":"0","groups":{"beauty":"1000000"}},0,"unmet"),
    (ALPHAB, {"general":1000000}, {"previous":"1200000","groups":{"beauty":"1000000"}},35000,"calculated"),
    (KBANK_HIDDEN, {"online":10000,"overseas":100000}, {"previous":"0","groups":{"online":"10000","abroad":"100000"}},2000,"calculated"),
    (KBANK_HIDDEN, {"online":10000}, {"previous":"399999","groups":{"online":"10000"}},0,"calculated"),
    (KBANK_HIDDEN, {"online":19999}, {"previous":"400000","groups":{"online":"9999 10000"}},600,"calculated"),
    (KBANK_HIDDEN, {"online":149999}, {"previous":"400000","groups":{"online":"49999 50000 50000"}},8999.94,"calculated"),
    (KBANK_HIDDEN, {"online":50001}, {"previous":"400000","groups":{"online":"50001"}},3000,"calculated"),
    (KBANK_HIDDEN, {"online":700000,"overseas":100000}, {"previous":"999999","groups":{"online":"50000 " * 14, "abroad":"100000"}},12000,"calculated"),
    (KBANK_HIDDEN, {"online":700000}, {"previous":"1000000","groups":{"online":"50000 " * 14}},30000,"calculated"),
    (KBANK_HIDDEN, {"online":700000}, {"previous":"1499999","groups":{"online":"50000 " * 14}},30000,"calculated"),
    (KBANK_HIDDEN, {"online":700000}, {"previous":"1500000","groups":{"online":"50000 " * 14}},40000,"calculated"),
    (KBANK_HIDDEN, {"online":700000}, {"previous":"1500000","groups":{"online":"50000 " * 15}},0,"invalid_detail"),
    (SEVEN, {"online":90000}, None, 0, "needs_detail"),
    (SEVEN, {"online":90000}, {"previous":"499999","groups":{"online":"90000"}}, 0, "unmet"),
    (SEVEN, {"online":90000,"cafe":24000}, {"previous":"500000","groups":{"online":"19,999 20,000 50,001","coffee":"24000"}}, 6400, "calculated"),
    (SEVEN, {"online":90000}, {"previous":"1000000","groups":{"online":"30000 30000 30000"}}, 6000, "calculated"),
    (SEVEN, {"online":200000}, {"previous":"2000000","groups":{"online":"200000"}}, 12000, "calculated"),
    (SEVEN, {"general":30000}, {"previous":"500000","groups":{"education":"20000","hospital":"20000"}}, 0, "invalid_detail"),
    (SEVEN, {"online":90000}, {"previous":"500000","groups":{"online":"1:90000"}}, 0, "invalid_detail"),
    (OIL, {"fuel":200000,"general":290000,"cvs":160000,"cafe":60000,"transit":60000},
        {"previous":"300000","groups":{"fuel":"200000","vehicle":"250000","cvs":"160000","coffee":"60000","taxi":"60000","movie":"1:12000 1:13000 2:14000"}}, 42500, "calculated"),
    (OIL, {"fuel":300000,"general":300000}, {"previous":"700000","groups":{"fuel":"300000","movie":"1:5000 1:6000 1:6000 8:6000 9:6000"}}, 40000, "calculated"),
    (OIL, {"fuel":200000,"general":900000}, {"previous":"299999","groups":{"fuel":"200000"}}, 0, "unmet"),
    (OIL, {"fuel":200000}, {"previous":"300000","groups":{}}, 0, "needs_detail"),
    (STORE, {"mart":500000,"cafe":50000}, {"previous":"300000","groups":{"store":"70000 100000","coffee":"1:10000 1:40000"}}, 15000, "calculated"),
    (STORE, {"mart":500000}, {"previous":"1200000","groups":{"store":"50000 50000 50000 50000 50000 10000 10000 10000 10000"}}, 38000, "calculated"),
    (STORE, {"cafe":110000}, {"previous":"300000","groups":{"coffee":"1:9999 1:10000 1:20000 2:10000 3:50000 4:10001"}}, 7000, "calculated"),
    (STORE, {"cafe":110000}, {"previous":"300000","groups":{"coffee":"1:0"}}, 0, "invalid_detail"),
]
for name, spend, detail, expected, status in transaction_cases:
    result = evaluate(cards[name], spend, True, transaction_detail=detail)
    assert math.isclose(result["monthly"], expected, abs_tol=1e-7), (name, result["monthly"], expected)
    assert result["detailStatus"] == status
    assert result["total"] == sum(spend.values()), "Transaction details cannot inflate total spend"
scenarios = [
    ("151만원 기본", EXAMPLE, None, EXAMPLE["transit"]),
    ("온라인·배달 중심", {"online":450000,"delivery":180000,"dining":160000,"cafe":50000,"subscription":30000,"general":130000}, None, None),
    ("고정비·교통 중심", {"rent":250000,"utility":100000,"telecom":90000,"transit":140000,"mart":250000,"general":220000}, None, 140000),
    ("해외·일반 중심", {"overseas":700000,"general":450000,"dining":150000,"online":200000}, None, None),
    ("경계: 무실적·교통 제외·해외 상한", {"overseas":2500000,"general":100000,"transit":60000}, 499999, 0),
    ("0원", {}, 0, 0),
    ("입력 정리", {"general":"40,000","dining":-1,"online":"not a number","foreign":500}, None, None),
]
vectors = [(c["name"], spend, prev, transit, None) for _,spend,prev,transit in scenarios for c in candidates]
vectors.extend((name, spend, prev, transit, None) for name, spend, prev, transit, _ in cases)
vectors.extend((name, spend, prev, None, special) for name, spend, prev, special, _ in qualified_cases)
vectors = [tuple(v) + (None,) for v in vectors]
vectors.extend((name, spend, None, None, None, detail) for name, spend, detail, _, _ in transaction_cases)
vectors = [(_RENAMES.get(v[0], v[0]),) + tuple(v[1:]) for v in vectors]
import tempfile
with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as qa_file:
    from picking_issuer_components import QUALIFIED_FIELDS as _QF
    json.dump({"categories": [c for c in __import__("card_picking_data").CATEGORIES],
               "qualifiedFields": {k: list(v[1]) for k, v in _QF.items()}, "cards": legacy_only+candidates}, qa_file, ensure_ascii=False)
    qa_cards_path = qa_file.name
NODE = shutil.which("node") or "/workspace/.tools/node/bin/node"
cross = subprocess.run([NODE, str(ROOT/"scripts/picking_union_qa.cjs"), qa_cards_path], input=json.dumps(vectors, ensure_ascii=False), cwd=ROOT, capture_output=True, check=True, text=True)
browser_results = json.loads(cross.stdout)
for (name, spend, prev, transit, special, txdetail), br in zip(vectors, browser_results, strict=True):
    py = evaluate(cards[name], spend, True, prior_eligible=prev, eligible_transit=transit, qualified=special, transaction_detail=txdetail)
    assert py["detailStatus"] == br["detailStatus"], (name,spend,py["detailStatus"],br["detailStatus"])
    for k in ("monthly", "counted", "monthlyRate", "maintainRate", "annualNet"):
        assert math.isclose(py[k], br[k], abs_tol=1e-7), (name,spend,k,py[k],br[k])

# The comparison report is for the current catalog only; legacy cases were already checked above.
with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as current_file:
    json.dump({"categories": [c for c in __import__("card_picking_data").CATEGORIES],
               "qualifiedFields": {k: list(v[1]) for k,v in _QF.items()}, "cards": candidates}, current_file, ensure_ascii=False)
    current_cards_path = current_file.name
comp = subprocess.run([NODE, str(ROOT/"scripts/picking_union_qa.cjs"), current_cards_path, "--compare"], input=json.dumps(scenarios, ensure_ascii=False), cwd=ROOT, capture_output=True, check=True, text=True)
(ROOT/"scripts/picking_evidence/scenario-comparison.json").write_text(json.dumps(json.loads(comp.stdout), ensure_ascii=False, indent=2)+"\n")
print(f"PASS: {len(candidates)} candidates, {len(cases) + len(qualified_cases) + len(transaction_cases)} independent issuer assertions, {len(vectors)} Python/browser JS comparisons")
print({s:sum(c.get("benefitStatus")==s for c in candidates) for s in sorted({c["benefitStatus"] for c in candidates})})
