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
scenarios = [{}, b.EXAMPLE, {"general":100_000,"overseas":1_000_000},
             {"overseas":150_000,"dept":150_000}, {"overseas":150_000,"cafe":150_000},
             {"overseas":3_000_000}, {"cafe":166,"overseas":167}]
scenarios += [{c["key"]:amount} for c in b.CATEGORIES for amount in (1, 99_999, 100_000, 10_000_000)]
scenarios += [{c["key"]:v for c in b.CATEGORIES} for v in (150_000, 1_000_000)]
scenarios += [{"general": a} for a in (299_999, 300_000, 499_999, 500_000, 699_999, 700_000, 999_999, 1_000_000)]
scenarios += [
    {"overseas":19_999}, {"overseas":20_000},
    {"general":9_999,"overseas":9_999,"transit":100_000},
    {"general":10_000,"tax":10_000,"overseas":100_000},
    {"general":4_000_000,"overseas":3_000_000},
    {"overseas":100_000,"general":200_000,"online":100_000,"subscription":20_000},
    {"dining":50_000}, {"cafe":9_999,"cvs":9_999,"dining":9_999,"telecom":9_999},
    {"cafe":10_000,"telecom":10_000},
    {"dining":100_000,"delivery":100_000,"cafe":100_000,"telecom":50_000,"subscription":30_000},
]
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
# Hyundai Amex Edition2: eligible foreign-currency spending replaces
# rather than stacks, then the ordinary rate resumes above the overseas cap.
for name, cap_spend, low, high, overflow in (
    ("American Express® Green Card Edition2", 1_000_000, 10_000, 20_000, 42_000),
    ("American Express® Gold Card Edition2", 1_500_000, 15_000, 45_000, 62_000),
    ("American Express The Platinum Card® Edition2", 3_000_000, 30_000, 150_000, 152_000),
):
    check(name, {"overseas":cap_spend}, low, high)
    check(name, {"general":200_000, "overseas":3_000_000}, 32_000, overflow)
    check(name, {"general":200_000, "rent":200_000, "tax":50_000, "utility":20_000}, 2_000, 2_000)
    check(name, {"general":200_000, "transit":50_000}, 2_000, 2_500)

check("American Express The Platinum Card® Edition2", {"overseas":3_500_000}, 35_000, 155_000)

# The two separate Travlog SKUs share the same verified monthly earn table.
for travel in ("트래블로그 신용카드", "트래블로그+(플러스) 신용카드"):
    check(travel, {"general":200_000,"online":100_000,"overseas":700_000,"tax":100_000}, 24_000, 24_900)
    check(travel, {"overseas":2_000_000}, 50_000 + (2_000_000 - 50_000/.03)*.01, 50_000 + (2_000_000 - 50_000/.03)*.01)
    check(travel, {"rent":200_000,"utility":50_000,"tax":100_000}, 0, 0)

# The two K-pass credit products have different eligibility rules and caps.
check("K-패스 (신용)", {"general":300_000,"transit":100_000}, 0, 0)
check("K-패스 (신용)", {"fuel":500_000,"telecom":50_000,"dining":150_000}, 0, 20_600)
check("K-패스카드", {"cafe":9_999,"cvs":9_999,"dining":9_999,"telecom":9_999}, 0, 0)
check("K-패스카드", {"cafe":10_000,"telecom":10_000}, 0, 1_500)
check("K-패스카드", {"transit":50_000,"telecom":100_000,"cafe":100_000,"dining":100_000}, 0, 15_000)
check("K-패스카드", {"general":300_000,"overseas":300_000}, 0, 0)
# KB Good Day and My WE:SH: shared limits, qualifying channel and unmodeled categories.
check("굿데이카드", {"fuel":500_000,"telecom":50_000,"transit":50_000,"dining":50_000,"cafe":50_000,"cvs":50_000,"general":300_000}, 0, 27_000)
check("굿데이카드", {"dining":30_000,"cafe":30_000,"cvs":30_000}, 0, 5_000)
check("굿데이카드", {"general":300_000,"tax":300_000}, 0, 0)
check("KB국민 My WE:SH 카드", {"dining":50_000}, 0, 10_000)
check("KB국민 My WE:SH 카드", {"telecom":50_000,"subscription":50_000}, 0, 5_000)
check("KB국민 My WE:SH 카드", {"delivery":100_000,"cafe":100_000}, 0, 10_000)
check("KB국민 My WE:SH 카드", {"dining":100_000,"cvs":100_000,"delivery":100_000,"cafe":100_000,"telecom":50_000,"subscription":50_000}, 0, 20_000)
check("KB국민 My WE:SH 카드", {"overseas":100_000,"tax":100_000,"rent":100_000}, 0, 0)
# NH and Hyundai: shared and separate caps; do not infer unclassified spending.
check("NH 모두의카드(신용)", {"transit":250_000,"online":100_000,"delivery":100_000,"telecom":100_000,"cafe":20_000,"cvs":10_000}, 0, 33_000)
check("NH 모두의카드(신용)", {"general":500_000,"cafe":9_999,"cvs":9_999,"delivery":50_000}, 0, 2_500)
check("the Green Edition4", {"general":500_000,"dept":500_000}, 10_000, 10_000)
check("the Green Edition4", {"overseas":1_000_000,"dining":300_000}, 13_000, 36_333.3333333333)
# NH daily spend: online rates replace each other; play types never stack.
check("별다줄카드", {"online":100_000}, 7_000, 14_000)
check("별다줄카드", {k:200_000 for k in ("online","transit","cafe","cvs","telecom","delivery","subscription")}, 7_000, 32_000)
check("별다줄카드", {"mart":500_000,"dept":500_000,"overseas":500_000}, 0, 0)
check("zgm.play카드", {"general":100_000,"cafe":4_999,"dining":4_999,"cvs":4_999,"online":19_999}, 0, 0)
check("zgm.play카드", {"transit":50_000,"telecom":50_000,"cafe":5_000,"dining":5_000,"cvs":5_000,"online":20_000}, 0, 8_750)
# NH travel: minimum-size purchase and no double-counting across the shared cap.
check("zgm.일본여행중 카드", {"general":9_999,"overseas":9_999,"transit":100_000}, 0, 0)
check("zgm.일본여행중 카드", {"general":10_000,"online":10_000,"overseas":10_000}, 0, 300)
check("zgm.일본여행중 카드", {"online":3_000_000,"overseas":1_000_000}, 0, 30_000)
check("클래시 트래블카드", {"general":9_999,"overseas":100_000}, 3_000, 4_000)
check("클래시 트래블카드", {"general":10_000,"tax":10_000,"overseas":100_000}, 3_000, 4_240)
check("클래시 트래블카드", {"general":4_000_000,"overseas":3_000_000}, 90_000, 100_000)
# BC official tiers: shared ceilings, per-merchant qualification, overseas baseline.
check("BC 바로 케이뱅크 히든카드", {"online":9_999,"overseas":100_000}, 2_000, 2_000)
check("BC 바로 케이뱅크 히든카드", {"online":10_000,"overseas":100_000}, 2_000, 2_600)
check("BC 바로 케이뱅크 히든카드", {"online":1_000_000,"overseas":200_000}, 4_000, 44_000)
check("BC 바로 On&Off 카드", {"overseas":100_000,"transit":1_000_000}, 5_000, 9_000)
check("BC 바로 On&Off 카드", {"online":500_000,"cafe":500_000,"dining":500_000,"transit":500_000,"overseas":100_000}, 5_000, 39_000)
check("모두의카드", {"subscription":40_000,"cafe":2_999,"cvs":4_999}, 0, 6_000)
check("모두의카드", {"transit":1_000_000,"subscription":1_000_000,"overseas":1_000_000}, 0, 30_000)
check("모두의카드", {"transit":1_000_000,"overseas":1_000_000}, 0, 15_000)
check("신세계 BC 바로 SEVEN FLEX", {"general":1_000_000,"overseas":1_000_000}, 0, 0)
check("신세계 BC 바로 SEVEN FLEX", {"online":1_000_000,"dept":1_000_000,"cafe":1_000_000,"transit":1_000_000}, 0, 50_000)
check("신세계 BC 바로 SEVEN FLEX", {"cvs":1_000_000,"cafe":1_000_000}, 0, 20_000)
# Hilton: eligible complete units only; no annual fee, vouchers, or transit accrual.
hilton_spend = {"general":180_000,"overseas":180_000,"rent":180_000,
                "tax":180_000,"utility":180_000,"transit":180_000}
for hilton_name, expected in (("힐튼 아너스 아멕스", 3_888), ("힐튼 아너스 아멕스 프리미엄", 6_480)):
    check(hilton_name, hilton_spend, expected, expected)
# JADE: preserve the ordinary tier, separate the shared special cap, and replace
# rather than stack preferential purchases.
check("JADE Classic", {"overseas":100_000,"general":200_000}, 3_000, 3_500)
check("JADE Classic", {"cafe":10_000,"subscription":20_000,"online":500_000}, 5_300, 21_000)
check("JADE Classic", {"overseas":2_000_000,"online":5_000_000}, 70_000, 90_000)
for jade, cap in (("JADE Prime", 50_000), ("JADE First", 100_000), ("JADE First Centum", 200_000)):
    check(jade, {"overseas":100_000,"general":200_000}, 2_000, 6_000)
    check(jade, {"overseas":10_000_000,"general":10_000_000}, 100_000, 100_000+cap)
    check(jade, {"tax":100_000,"rent":100_000,"utility":100_000}, 0, 0)
check("JADE Prime", {"subscription":20_000,"general":200_000}, 2_200, 13_000)
# KB official stacking, separated payment channels, and excluded categories.
check("KB NEED Pay 카드", {"overseas":19_999}, 399.98, 399.98)
check("KB NEED Pay 카드", {"overseas":20_000}, 400, 2_400)
check("KB NEED Pay 카드", {"overseas":100_000,"general":200_000,"online":100_000,"subscription":20_000}, 2_000, 45_000)
check("KB NEED Pay 카드", {"dept":100_000,"tax":100_000,"utility":100_000}, 0, 15_000)
check("KB YOU Wish 카드", {"dining":50_000}, 0, 10_000)
check("KB YOU Wish 카드", {"dining":100_000,"delivery":100_000,"cafe":100_000,"telecom":50_000,"subscription":30_000}, 0, 20_000)
check("KB YOU Wish 카드", {"overseas":100_000,"rent":100_000,"tax":100_000,"transit":100_000}, 0, 0)
check("쿠팡 와우카드", {"rent":200_000,"utility":100_000,"transit":100_000,"overseas":200_000}, 400, 400)
# Shinhan official terms: avoid generic spend proxies and test independent/shared caps.
check("신한카드 처음(ANNIVERSE)", {"overseas":1_000_000,"dining":1_000_000,"telecom":100_000,"subscription":100_000}, 0, 58_000)
check("신한카드 처음(ANNIVERSE)", {"general":1_000_000,"transit":100_000}, 0, 0)
check("신한카드 처음(ANNIVERSE)", {"telecom":100_000,"subscription":200_000}, 0, 20_000)
check("신한카드 The CLASSIC-Y", {"overseas":2_000_000,"general":200_000,"cafe":100_000}, 66_100, 70_400)
check("신한카드 The CLASSIC-Y", {"dept":100_000,"transit":100_000,"dining":100_000,"general":100_000}, 2_800, 2_800)
check("티머니 Pay & GO 신한카드", {"transit":90_000,"dept":250_000,"cafe":100_000,"cvs":80_000,"telecom":100_000}, 0, 33_000)
check("티머니 Pay & GO 신한카드", {"general":1_000_000,"cafe":100_000,"cvs":100_000}, 0, 6_500)
# Hana MOVING: official mode benefits and the amounts separable in the 16 inputs.
check("MOVING카드 ALLDAY모드", {"transit": 2_000_000}, 0, 50_000)
check("MOVING카드 ALLDAY모드", {"online": 100_000}, 500, 2_000)
check("MOVING카드 ONLINE모드", {"subscription": 30_000, "cafe": 10_000, "dining": 10_000, "transit": 100_000}, 250, 20_050)
check("MOVING카드 ONLINE모드", {"online": 1_500_000}, 7_500, 32_500)
check("MOVING카드 ONLINE모드", {"transit": 100_000}, 0, 0)  # No taxi assumed.
check("MOVING카드 LIFE모드", {"rent": 100_000, "utility": 100_000, "telecom": 100_000, "online": 50_000, "fuel": 40_000}, 0, 30_000)
check("MOVING카드 PLAY모드", {"cafe": 10_000, "cvs": 30_000, "online": 250_000}, 0, 32_000)
check("MOVING카드 GLOBAL모드", {"overseas": 17_000_000, "mart": 2_000_000, "dept": 100_000, "general": 200_000}, 300_000, 330_000)
check("MOVING카드 GLOBAL모드", {"dept": 100_000, "general": 200_000}, 0, 0)
# Different NH scope limits: same bill bucket, all life, and domestic/foreign base.
check("zgm 할인카드", {"rent":100_000,"utility":100_000}, 0, 5_000)
check("zgm 할인카드", {"rent":50_000,"telecom":50_000,"online":50_000,"mart":50_000,"subscription":100_000}, 2_500, 21_166.6666666667)
check("zgm 할인카드", {"overseas":3_000_000,"cafe":100_000,"transit":100_000}, 40_000, 40_000)
check("zgm 할인카드", {"overseas":100_000,"cafe":100_000,"transit":100_000}, 3_000, 3_000)
check("현대카드 ZERO Up(할인형)", {"telecom":99_999}, 799.992, 799.992)
check("현대카드 ZERO Up(할인형)", {"telecom":100_000}, 800, 1_600)
check("현대카드ZERO Edition3(할인형)", {"transit":100_000,"utility":100_000,"overseas":100_000,"general":100_000}, 2_400, 2_400)
check("카드의정석2 SOLID", {"dining":3_000_000,"overseas":3_000_000}, 72_000, 72_000)
check("카드의정석2 SUPER", b.EXAMPLE, 24_600, 24_600)
check("쿠팡 와우카드", {"online":100_000}, 200, 2_000)
check("쿠팡 와우카드", {"online":1_100_000}, 2_000, 20_200)
check("신한카드 Air One", {"overseas":100_000}, 1000, 2000)
check("신한카드 Air One", {"overseas":3_000_000}, 30_000, 50_000)
check("신한카드 Air One", {"overseas":1_500,"dept":100_000}, 1_020, 1_040)
check("신한카드 Air One", {"dept":100_000}, 1_000, 1_000)
check("신한카드 Deep Store", {"online":50_000,"dept":50_000,"general":100_000}, 0, 0)
check("신한카드 Deep Store", {"cvs":49_999}, 0, 4_999.9)
check("신한카드 Deep Store", {"cvs":50_000,"cafe":9_999}, 0, 7_500)
check("신한카드 Deep Store", {"cvs":400_000,"mart":100_000,"cafe":200_000}, 0, 50_000)
check("신한 모두의카드", {"transit":10_000,"subscription":10_000,"online":19_999}, 0, 1_500)
check("신한 모두의카드", {"telecom":100_000}, 0, 3_000)
check("신한 모두의카드", {"transit":100_000,"delivery":200_000}, 0, 15_000)
check("신한카드 Simple Plan+", {"general":100_000,"overseas":100_000,"tax":100_000,"rent":100_000}, 3_500, 3_500)
check("IBK포인트3.8 (신용)", {"fuel":900_000}, 13_500, 13_500)
check("IBK포인트3.8 (신용)", {"fuel":1_100_000,"overseas":500_000,"online":2_500_000}, 60_000, 85_000)
check("IBK포인트3.8 (신용)", {"rent":900_000,"tax":900_000,"utility":900_000}, 0, 0)
check("IBK포인트3.8 (신용)", {"overseas":100_000}, 1_500, 6_500)
check("IBK포인트3.8 (신용)", {"overseas":500_000}, 7_500, 22_500)
check("삼성 iD SIMPLE 카드", {"general":99_999}, 699.993, 699.993)
check("삼성 iD SIMPLE 카드", {"general":100_000}, 700, 1000)

check("디지로카 London", {"cafe":100_000, "online":100_000, "overseas":100_000, "transit":100_000}, 2100, 5100)
check("LOCA 365 카드", {"rent":19_999, "transit":19_999, "general":50_000}, 0, 0)
check("LOCA 365 카드", {"rent":20_000, "utility":60_000, "delivery":60_000, "subscription":5000}, 0, 13500)
check("LOCA LIKIT Eat", {"cafe":20_000, "delivery":20_000}, 0, 13000)
check("LOCA LIKIT Play", {"general":50_000}, 0, 0)
check("LOCA LIKIT Play", {"general":50_000, "fuel":10_000, "subscription":5_000}, 0, 9000)
check("디지로카 Las Vegas", {"general":500_000}, 2500, 10000)
check("디지로카 Las Vegas", {"general":300_000, "overseas":300_000}, 3000, 9000)
check("디지로카 Las Vegas", {"general":6_000_000, "overseas":6_000_000}, 60000, 100000)
check("IBK포인트(신용)", {"general":99_999}, 599.994, 599.994)
check("IBK포인트(신용)", {"general":100_000}, 600, 800)
check("IBK포인트(신용)", {"general":700_000}, 4200, 15400)
check("IBK포인트(신용)", {"general":1_000_000}, 6000, 33000)
check("IBK포인트(신용)", {"general":2_000_000, "dept":2_000_000}, 24000, 50000)
check("zgm Easy", {"online":100_000, "overseas":100_000}, 2000, 3000)
check("zgm Easy", {"online":6_000_000, "overseas":2_000_000}, 80000, 100000)
check("zgm Easy", {"transit":50_000, "overseas":100_000}, 1000, 1000)
check("zgm.streaming카드", {"online":19_999}, 0, 0)
check("zgm.streaming카드", {"online":20_000}, 0, 1000)
check("zgm.streaming카드", {"online":100_000}, 0, 3000)
check("올바른 FLEX 카드", {"subscription":100_000,"delivery":100_000,"transit":100_000,"telecom":100_000,"online":100_000,"cvs":100_000}, 0, 15000)
check("올바른 FLEX 카드", {"subscription":6999,"delivery":14999,"online":19999,"cvs":4999,"general":9999}, 0, 0)
check("올바른 FLEX 카드", {"subscription":7000,"delivery":15000,"online":20000,"cvs":5000,"general":10000}, 0, 7150)

# Official issuer example: bonus stacks even in the confirmed eligible foreign bucket.
check("I-Mileage (대한항공)", {"overseas":3_000_000}, 50_000, 50_000)
check("I-Mileage (대한항공)", {"overseas":1499}, 20, 20)
check("I-Mileage (대한항공)", {"overseas":1500}, 40, 40)
check("I-Mileage (대한항공)", {"general":1_000_000,"transit":89_000}, 10_000, 10_000)
check("HERITAGE Smart [대한항공 마일리지형]", {"general":50_000,"overseas":50_000}, 1_500, 1_750)
check("HERITAGE Smart [대한항공 마일리지형]", {"general":8_000_000,"rent":1_000_000}, 80_000, 100_000)
check("HERITAGE Smart [대한항공 마일리지형]", {"overseas":100_000,"transit":100_000}, 2_000, 2_000)
check("BeV V카드(스카이패스형)", {"general":150_000,"overseas":150_000,"rent":150_000}, 3_600, 4_500)
check("BeV V카드(스카이패스형)", {"general":40_000_000,"overseas":10_000_000}, 300_000, 300_000)
check("BeV V카드(스카이패스형)", {"transit":100_000,"tax":350_000,"utility":100_000}, 0, 0)
check("삼성카드 & MILEAGE PLATINUM (스카이패스)", {"fuel":100_000,"cafe":100_000}, 2000, 4000)
check("삼성카드 & MILEAGE PLATINUM (스카이패스)", {"fuel":1_500_000,"dept":1_500_000,"general":500_000,"tax":100_000}, 35_000, 55_000)
check("삼성카드 & MILEAGE PLATINUM (스카이패스)", {"general":500_000,"overseas":500_000}, 10_000, 10_000)
check("대한항공카드 060", {"overseas":3_000_000}, 30000, 50000)
check("대한항공카드 120", {"overseas":100_000}, 1000, 2000)
check("대한항공카드 the First Edition2", {"overseas":100_000,"dept":100_000}, 2000, 6000)
for ka_card in ("대한항공카드 060", "대한항공카드 120", "대한항공카드 300", "대한항공카드 the First Edition2"):
    check(ka_card, {"transit": 100_000, "tax": 500_000, "utility": 500_000}, 1_000, 1_000)
for ka_card in ("대한항공카드 300", "대한항공카드 the First Edition2"):
    check(ka_card, {"overseas": 3_000_000, "dept": 3_000_000, "general": 100_000}, 61_000, 141_000)
check("대한항공카드 300", {"general": 1_000_000}, 10_000, 10_000)
check("대한항공카드 300", {"overseas": 2_000_000, "dept": 2_000_000}, 40_000, 120_000)

# Official source examples: test currency conversion, qualifying categories and no double award.
check("메리어트 본보이™ 더 베스트 신한카드", {"overseas":150_000,"cafe":150_000}, 1425, 8550)
check("메리어트 본보이™ 더 베스트 신한카드", {"overseas":150_000,"dept":150_000}, 1425, 5700)
check("메리어트 본보이™ 더 베스트 신한카드", {"cafe":166,"overseas":167}, 0, 9.5)
check("메리어트 본보이 더 프레스티지™ 삼성카드", {"overseas":150_000,"dept":150_000}, 3800, 9500)
check("메리어트 본보이 더 프레스티지™ 삼성카드", {"overseas":3_000_000}, 38000, 38000+95000*2/3)

check("the OPUS silver", {"online":150_000,"overseas":150_000}, 1500, 7500)
check("the OPUS silver", {"online":3_000_000,"overseas":3_000_000}, 30000, 105000)
check("신한카드 Hi-Point Plan+", {"mart":100_000,"general":100_000}, 1000, 8000)
check("신한카드 Hi-Point Plan+", {"mart":2_000_000,"general":2_000_000}, 20000, 70000)
check("신한카드 Point Plan", {"general":300_000}, 1500, 6300)
check("신한카드 Point Plan", {"general":1_000_000}, 5000, 31000)

check("zgm.the pay", {"online":100_000,"overseas":100_000}, 2000, 2700)
check("zgm.the pay", {"online":6_800_000}, 68000, 109176.4705882353)
check("디지로카 Paris", {"online":100_000,"overseas":100_000}, 1400, 5700)
check("디지로카 Paris", {"online":3_000_000}, 21000, 107000)
check("신한카드 The ACE BLUE LABEL", {"overseas":150_000,"fuel":450_000}, 4000, 14500)
check("LOCA LIKIT 1.5", {"online":100_000,"overseas":100_000}, 2300, 2300)
check("LOCA LIKIT 2.0", {"online":100_000,"overseas":100_000}, 3200, 3200)
check("트래블로그 SKYPASS 신용카드", {"general":900,"overseas":600}, 10, 10)
check("트래블로그 SKYPASS 신용카드", {"transit":3000,"tax":1500}, 20, 20)

check("카드의정석 EVERY MILE SKYPASS", {"overseas":499}, 0, 0)
check("카드의정석 EVERY MILE SKYPASS", {"overseas":500}, 10, 20)
check("카드의정석 EVERY MILE SKYPASS", {"overseas":1_200_000}, 12_000, 22_000)
check("카드의정석2 7CORE", {"online":19_999}, 0, 0)
check("카드의정석2 7CORE", {"online":20_000}, 0, 2_000)
check("카드의정석2 7CORE", dict.fromkeys(("online","mart","delivery","cafe","general","fuel"),300_000), 0, 84_000)
check("카드의정석2 SHOPPING+", {"online":100_000}, 0, 15_000)
check("카드의정석2 SHOPPING+", {"online":300_000,"mart":150_000,"dept":150_000,"cvs":150_000}, 0, 40_000)
check("카드의정석2 ROUTINE", {"rent":100_000,"utility":100_000}, 0, 10_000)
check("카드의정석2 ROUTINE", {"rent":100_000,"utility":100_000,"telecom":100_000,"general":300_000,"subscription":100_000}, 0, 60_000)
check("카드의정석2 ROUTINE", {"overseas":5_000_000}, 0, 60_000)
check("WE:SH Travel", {"online":100_000,"cafe":100_000,"cvs":150_000}, 0, 30_000)
check("WE:SH Travel", {"dept":200_000,"general":200_000,"overseas":200_000}, 0, 0)
check("I-ALL", {"fuel":600_000,"subscription":100_000,"general":100_000}, 500, 15_000)
check("I-ALL", {"subscription":1_000_000,"fuel":500_000}, 0, 40_000)

check("신한카드 Deep Oil", {"fuel":150_001}, 0, 15_000.1)
check("신한카드 Deep Oil", {"fuel":400_000,"cvs":200_000,"cafe":200_000}, 0, 45_000)
check("신한카드 Deep Oil", {"general":500_000,"transit":200_000}, 0, 0)
check("신한카드 Mr.Life", {"utility":200_000,"telecom":200_000}, 0, 10_000)
check("신한카드 Mr.Life", {"online":300_000,"dining":300_000,"cvs":300_000}, 0, 25_000)
check("신한카드 Mr.Life", {"mart":500_000,"fuel":300_000,"transit":100_000,"general":100_000}, 0, 10_000)

check("신한카드 SOL트래블", {"dining":100000,"delivery":100000,"overseas":100000,"telecom":100000}, 1500, 4500)
check("신한카드 SOL트래블", {"dining":2400000,"general":1500000,"overseas":1200000}, 25500, 56000)
check("신한카드 SOL트래블", {"online":200000,"general":300000,"telecom":100000}, 2500, 2500)
check("신한카드 SOL트래블", {"dining":12000000,"overseas":20000000}, 100000, 100000)
check("네이버페이 라인프렌즈 신한카드", {"online":3000000,"subscription":300000,"rent":300000}, 16500, 66000)
check("네이버페이 라인프렌즈 신한카드", {"online":10000,"general":100000,"overseas":100000}, 1050, 1200)

check("신한카드 Discount Plan+", {"overseas":500_000}, 0, 12_500)
check("신한카드 Discount Plan+", {"online":400_000,"mart":400_000,"fuel":400_000,"overseas":400_000}, 0, 50_000)
check("신한카드 Discount Plan+", {"rent":100_000,"subscription":100_000,"telecom":100_000}, 0, 20_000)
check("신한카드 Discount Plan+", {"cafe":300_000,"delivery":300_000}, 0, 20_000)
check("신한카드 Discount Plan+", {"general":900_000,"dept":100_000,"transit":100_000}, 0, 0)

js = r"""
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const cfgFixture=JSON.parse(fs.readFileSync('card/picking/picking-data.json'));
const cards=new Map(cfgFixture.cards.map(c=>[c.name,c]));
const src=fs.readFileSync('card/assets/picking.js','utf8').split('  bind();')[0];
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
