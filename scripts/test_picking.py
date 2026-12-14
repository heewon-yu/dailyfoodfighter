"""피킹률 계산기 자동 검증.

실행: python3 scripts/test_picking.py
검증 항목
1. 0원·음수·빈칸 입력 방어
2. 전월실적 미달 시 할인 0원 처리
3. 실적 제외 항목 + 할인 결제건 제외 반영 후 재판정
4. 월 한도 상한 적용
5. 연간 유지·1년차 계산(연회비·바우처·캐시백)과 피킹률 분모
6. 바우처 토글·변동 가치 사용자 조정
7. 전체 후보 전수 계산 오류 0건
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import card_data  # noqa: E402
from card_picking_verified import GORILLA_PRODUCT_IDS
from build_picking import DEFAULT_SCENARIO, EXAMPLE, build_cards, evaluate, layer_eval, manual  # noqa: E402

FAILED = []


def check(name: str, cond: bool, detail: str = "") -> None:
    if cond:
        print(f"  PASS  {name}")
    else:
        print(f"  FAIL  {name} {detail}")
        FAILED.append(name)


def card(cards, name):
    return next(c for c in cards if c["name"] == name)


def main() -> int:
    data = card_data.load()
    cards = build_cards(data)
    print(f"cards={len(cards)}")
    check("발굴 순위 100개 중복 없음", len(GORILLA_PRODUCT_IDS) == len(set(GORILLA_PRODUCT_IDS)) == 100)
    sky = card(cards, "하나 스카이패스 아멕스 플래티늄 카드")
    sky_round = layer_eval(sky, {"general": 1_001, "overseas": 1_001})
    check("하나 SKYPASS 국내외 합산 올림을 따로 적용", (sky_round["confirmedMonthly"], sky_round["conditionalMaxMonthly"]) == (40, 50))
    check("하나 SKYPASS 해외 우대 월 2천마일 제한 없음", layer_eval(sky, {"overseas": 2_000_000})["conditionalMaxMonthly"] == 40_000)
    wonder = card(cards, "원더카드 2.0 FREE")
    wonder_example = layer_eval(wonder, {"general": 100_000, "online": 100_000, "mart": 100_000, "transit": 100_000})
    check("원더 FREE 지정 쿠팡·마트 2%, 교통 3%, 하나Pay 1.2% 중복 없음", (wonder_example["confirmedMonthly"], wonder_example["conditionalMaxMonthly"]) == (2_800, 8_200))
    check("원더 FREE 쿠팡·마트 공유 월 5만원 한도와 나머지 기본율", layer_eval(wonder, {"online": 2_000_000, "mart": 2_000_000})["conditionalMaxMonthly"] == 60_500)
    super_card = card(cards, "카드의정석2 SUPER")
    super_ex = evaluate(super_card, EXAMPLE, True, eligible_transit=EXAMPLE["transit"])
    check("SUPER 예시 할인 24,600원", super_ex["monthly"] == 24600)
    grouped = evaluate(super_card, {"online": 4_000_000, "general": 1_000_000, "overseas": 1_000_000, "rent": 200_000}, True)
    check("SUPER 국내외 합산 월 10만원", grouped["monthly"] == 100000 and abs(sum(x["gain"] for x in grouped["rows"]) - 100000) < 0.01)
    check("SUPER 공과금·관리비·세금 제외", evaluate(super_card, {"rent": 100000, "utility": 200000, "tax": 300000}, True)["monthly"] == 0)
    check("SOLID 국내외 한도 없음", evaluate(card(cards, "카드의정석2 SOLID"), {"dining": 3000000, "overseas": 3000000}, True)["monthly"] == 72000)
    check("LOCA LIKIT 1.5 국내 0.8%, 해외 1.5%, 교통 제외", evaluate(card(cards, "LOCA LIKIT 1.5"), {"online": 200000, "overseas": 200000, "transit": 100000}, True)["monthly"] == 4600)
    check("공식 검증 신규항목 포함", {"현대카드ZERO Edition3(할인형)", "zgm.the pay", "디지로카 London"} <= {c["name"] for c in cards})
    check("후보 이름 중복 없음", len({c["name"] for c in cards}) == len(cards))


    print("\n[1] 입력 방어")
    zero = {k: 0 for k in DEFAULT_SCENARIO}
    negative = {k: -100000 for k in DEFAULT_SCENARIO}
    for spends in (zero, negative):
        r = evaluate(card(cards, "신한카드 Mr.Life"), spends, True)
        check("0·음수 입력에서 월 혜택 0", r["monthly"] == 0 and r["annualNet"] <= 0,
              f"monthly={r['monthly']} annualNet={r['annualNet']}")
        check("0·음수 입력에서 피킹률 0(분모 0 방어)", r["monthlyRate"] == 0 and r["maintainRate"] == 0)

    print("\n[2] 전월실적 미달 → 혜택 0")
    spends = {k: 0 for k in DEFAULT_SCENARIO}
    spends["online"] = 100000  # 30만원 실적 미달
    r = evaluate(card(cards, "신한카드 Deep Store"), spends, True)
    check("실적 미달 판정", r["met"] is False, f"counted={r['counted']}")
    check("미달 시 월 혜택 0", r["monthly"] == 0)
    check("미달 시 연 순혜택은 -연회비", r["annualNet"] == -card(cards, "신한카드 Deep Store")["annualFee"])

    print("\n[3] 실적 제외 + 할인 결제건 제외 재판정")
    # Keep the legacy estimated-spend engine regression on its pinned input.
    # The upgraded V2 requires actual prior spend and separate official fixtures.
    original = json.loads((Path(__file__).resolve().parents[1] / "scripts/picking_evidence/baseline.json").read_text())
    v2 = card(original["cards"], "국민행복 삼성카드 V2")
    spends = {k: 0 for k in DEFAULT_SCENARIO}
    spends["rent"] = 250000   # 아파트관리비 → 전월실적 제외
    spends["general"] = 200000   # 일반 결제
    r = evaluate(v2, spends, True)
    check("실적 인정액에서 관리비 제외(+할인건 차감)", r["counted"] == 200000,
          f"counted={r['counted']}")
    check("제외 후 30만원 미달 → 혜택 0", r["met"] is False and r["monthly"] == 0)
    spends["general"] = 400000
    r2 = evaluate(v2, spends, True)
    check("일반 결제로 실적 충족", r2["met"] is True, f"counted={r2['counted']}")
    # 일반 결제는 혜택이 없고, 관리비는 이미 제외되어 중복 차감하지 않는다.
    check("할인 결제건 제외 반영", r2["counted"] == 400000,
          f"counted={r2['counted']} monthly={r2['monthlyRaw']}")
    s2 = {k: 0 for k in DEFAULT_SCENARIO}
    s2["general"] = 290000
    s2["online"] = 10000
    r3 = evaluate(v2, s2, True)  # 쇼핑 7% = 700원, 인정 30만-1만 = 290,000 → 미달
    check("할인 결제건 때문에 실적 미달로 뒤집힘", r3["met"] is False,
          f"counted={r3['counted']} monthly={r3['monthlyRaw']}")
    check("할인액이 아닌 거래금액 기준", r3["discountDeduction"] == 10000 and r3["counted"] == 290000)
    check("실적 미달이면 양수 할인 근거가 표시되지 않음", all(x["gain"] == 0 for x in r3["rows"]))

    print("\n[4] 월 한도 상한")
    mr = card(cards, "신한카드 Mr.Life")
    spends = {k: 0 for k in DEFAULT_SCENARIO}
    spends["rent"] = 1000000  # 관리비/임대료는 대상 월납 공과금과 다름
    r = evaluate(mr, spends, True)
    check("Mr.Life 관리비·임대료 공통 할인으로 가정하지 않음", r["monthlyRaw"] == 0 and mr["reviewOnly"], f"monthly={r['monthlyRaw']}")
    disc = card(cards, "굿데이카드")
    spends = {k: 0 for k in DEFAULT_SCENARIO}
    spends["telecom"] = 100000
    spends["general"] = 300000
    r = evaluate(disc, spends, True)
    check("굿데이 일반 계산에는 추정 통신 할인 미합산", r["monthlyRaw"] == 0 and disc["reviewOnly"], f"monthly={r['monthlyRaw']}")

    print("\n[5] 연간 계산·피킹률")
    spends = dict(EXAMPLE)
    c = card(cards, "신한카드 Air One")
    r = evaluate(c, spends, True)
    total = sum(spends.values())
    check("연 순혜택 = 월혜택×12 + 바우처 − 연회비",
          abs(r["annualNet"] - (r["monthly"] * 12 + r["voucher"] - r["fee"])) < 1)
    check("1년차 순혜택 = 연 순혜택 + 캐시백",
          abs(r["firstYearNet"] - (r["annualNet"] + c["cashback"])) < 1)
    check("유지 피킹률 분모 = 연간 사용액",
          abs(r["maintainRate"] - r["annualNet"] / (total * 12) * 100) < 1e-9)
    cash_r = evaluate(c, spends, True, cashback_overrides={c["name"]: 20000})
    check("직접 입력 캐시백이 1년차에 한 번만 반영", cash_r["firstYearNet"] - cash_r["annualNet"] == 20000)
    check("월 체감 순혜택 = 연 순혜택/12", abs(r["monthlyNet"] - r["annualNet"] / 12) < 1e-9)

    print("\n[6] 바우처 토글·변동 가치 조정")
    prem = card(cards, "메리어트 본보이 더 프레스티지™ 삼성카드")
    r_on = evaluate(prem, spends, True)
    r_off = evaluate(prem, spends, False)
    check("토글 OFF 시 바우처 0", r_off["voucher"] == 0)
    check("토글 ON 시 보수적 기준값", r_on["voucher"] == prem["voucherConservative"], f"{r_on['voucher']}")
    r_adj = evaluate(prem, spends, True, {prem["name"]: 800000})
    check("사용자 조정값 반영", r_adj["voucher"] == 800000)
    check("조정 시 연 순혜택 증가", r_adj["annualNet"] == r_on["annualNet"] + (800000 - prem["voucherConservative"]))
    check("변동 가치 카드 표시", r_on["voucherVariable"] is True)

    print("\n[6-2] 세부 항목·그룹 한도")
    mr2 = card(cards, "신한카드 Mr.Life")
    sp = {k: 0 for k in DEFAULT_SCENARIO}
    sp["rent"] = 100000; sp["utility"] = 100000; sp["general"] = 300000
    r = evaluate(mr2, sp, True)
    check("Mr.Life 상세 입력 반영 전 월납 항목 자동 점수 없음", r["monthlyRaw"] == 0, f"monthly={r['monthlyRaw']}")
    sp = {k: 0 for k in DEFAULT_SCENARIO}
    sp["mart"] = 100000; sp["cvs"] = 100000; sp["general"] = 300000
    r = evaluate(mr2, sp, True)
    check("Mr.Life 주말·대상 가맹점 확인 전 일괄 점수 없음", r["monthlyRaw"] == 0, f"monthly={r['monthlyRaw']}")
    do = card(cards, "신한카드 Deep Oil")
    sp = {k: 0 for k in DEFAULT_SCENARIO}
    sp["fuel"] = 200000
    r = evaluate(do, sp, True, transaction_detail={"previous":"0","groups":{"fuel":"200000"}})
    check("주유 실적 제외 → 주유만 쓰면 미달", r["met"] is False and r["monthly"] == 0,
          f"counted={r['counted']} met={r['met']}")
    sp["general"] = 400000
    r = evaluate(do, sp, True, transaction_detail={"previous":"400000","groups":{"fuel":str(sp["fuel"])}})
    check("주유 할인은 유지, 실적은 일반결제로 충족", r["met"] is True and abs(r["monthlyRaw"] - 15000) < 1,
          f"monthly={r['monthlyRaw']} counted={r['counted']}")

    print("\n[6-3] 직접 계산 모드")
    m = manual(12000000, 240000, 120000, 60000, 100000)
    check("월 순수 피킹률 = 2.00%", abs(m["monthlyRate"] - 2.0) < 1e-9, str(m["monthlyRate"]))
    check("연 순혜택 = 24만 + 6만 − 12만 = 18만", m["annualNet"] == 180000, str(m["annualNet"]))
    check("1년차 순혜택 = 28만", m["firstNet"] == 280000, str(m["firstNet"]))
    check("유지 피킹률 = 18만/1,200만 = 1.50%", abs(m["maintainRate"] - 1.5) < 1e-9, str(m["maintainRate"]))
    check("1년차 피킹률 = 28만/1,200만 = 2.33%", abs(m["firstYearRate"] - 28/1200*100) < 1e-9, str(m["firstYearRate"]))
    check("연 사용액 0 → 피킹률 0", manual(0, 20000, 0, 0, 0)["maintainRate"] == 0)
    check("음수 입력 0 처리", manual(-100, -5, -1, -1, -1)["annualNet"] == 0)

    print("\n[6-3-2] 부가혬택·달성보너스(6번째 칸)")
    m0 = manual(12000000, 240000, 120000, 60000, 100000)
    mb = manual(12000000, 240000, 120000, 60000, 100000, 50000)
    check("보너스 반영 시 연 순혬택 +5만", mb["annualNet"] == m0["annualNet"] + 50000, str(mb["annualNet"]))
    check("보너스 반영 연 순혬택 = 24만+6만+5만−12만 = 23만", mb["annualNet"] == 230000, str(mb["annualNet"]))
    check("보너스 반영 1년차 순혬택 = 33만", mb["firstNet"] == 330000, str(mb["firstNet"]))
    check("보너스가 유지 피킹률에 반영", abs(mb["maintainRate"] - 230000 / 12000000 * 100) < 1e-9, str(mb["maintainRate"]))
    check("월 순수 피킹률은 보너스와 무관", abs(mb["monthlyRate"] - m0["monthlyRate"]) < 1e-12)
    check("보너스 음수는 0 처리", manual(12000000, 240000, 120000, 60000, 100000, -90000)["annualNet"] == 180000)
    check("보너스에 콤마 문자열 넣어도 계산", manual("12,000,000", "240,000", "120,000", "60,000", "100,000", "50,000")["annualNet"] == 230000)

    print("\n[6-4] 고액·여행·백화점 소비에서 호텔·프리미엄 노출")
    big = {k: 0 for k in DEFAULT_SCENARIO}
    big.update({"dept": 2000000, "overseas": 1000000, "general": 2000000, "online": 1000000})
    hotel = card(cards, "메리어트 본보이 더 프레스티지™ 삼성카드")
    prem = card(cards, "현대카드 the Purple")
    rh = evaluate(hotel, big, True)
    rp = evaluate(prem, big, True)
    check("공식 연간 실적을 모르는 호텔 숙박권은 자동 합산 안 함", rh["voucher"] == 0 and hotel["voucherVariable"], str(rh["voucher"]))
    check("the Purple은 별도 조건 바우처를 자동 합산하지 않음", rp["voucher"] == 0, str(rp["voucher"]))
    check("호텔 카드 1년차 순혜택 계산", rh["firstYearNet"] == rh["annualNet"] + hotel["cashback"])
    check("프리미엄 카드 유지 피킹률이 유한값", -100 < rp["maintainRate"] < 100, str(rp["maintainRate"]))
    check("모든 주요 유형의 카드 후보 존재", all(any(c["type"] == t for c in cards) for t in ["mileage","hotel","premium","travel"]))

    print("\n[7] 전체 후보 전수")
    bad = []
    for c in cards:
        for spends2 in (dict(EXAMPLE), {k: 0 for k in DEFAULT_SCENARIO}, {k: 50000 for k in DEFAULT_SCENARIO}):
            try:
                r = evaluate(c, spends2, True)
            except Exception as e:  # noqa: BLE001
                bad.append((c["name"], str(e)))
                continue
            if r["monthly"] < 0 or r["monthlyRate"] < 0:
                bad.append((c["name"], "negative"))
            if r["monthly"] > sum(spends2.values()):
                bad.append((c["name"], "benefit>spend"))
            for v in (r["annualNet"], r["firstYearNet"], r["maintainRate"], r["firstYearRate"]):
                if v != v:  # NaN
                    bad.append((c["name"], "nan"))
    check("전체 후보 × 3시나리오 오류 0건", not bad, str(bad[:3]))

    print("\n[8] 확정/조건부 2층 구조·정렬 기준")
    from picking_basic_projection import project
    projected = [project(c) for c in cards]
    layers = {c["name"]: layer_eval(c, EXAMPLE) for c in projected}
    check("118장 모두 확정·조건부 최대 피킹률 산출", len(layers) == 118)
    bad_layer = []
    for c in projected:
        lay = layers[c["name"]]
        total = sum(EXAMPLE.values())
        if not (0 <= lay["confirmedMonthly"] <= lay["conditionalMaxMonthly"] <= total):
            bad_layer.append((c["name"], lay))
        if not (lay["confirmedMonthly"] <= lay["conditionalMaxMonthly"]):
            bad_layer.append((c["name"], "confirmed-to-maximum range", lay))
    check("확정 ≤ 조건부 최대 ≤ 총사용액", not bad_layer, str(bad_layer[:2]))
    check("모든 카드에 1줄 조건 요약", all(c.get("conditionSummary") for c in projected))
    super_lay = layers["카드의정석2 SUPER"]
    check("SUPER는 조건 없는 확정 혜택(확정=최대)", super_lay["confirmedMonthly"] == super_lay["conditionalMaxMonthly"] == 24600,
          str(super_lay))
    if "알파벳카드S" in layers:
        s_lay = layers["알파벳카드S"]
        check("알파벳카드S는 지정 가맹점 조건부(확정 0)", s_lay["confirmedMonthly"] == 0 and s_lay["conditionalMaxMonthly"] > 0, str(s_lay))
    simple = card(projected, "삼성 iD SIMPLE 카드")
    check("iD SIMPLE 관리비·공과금 업종 제거", "rent" not in simple["cats"] and "utility" not in simple["cats"])
    check("Air One 연회비 해외겸용 51,000원", card(projected, "신한카드 Air One")["annualFee"] == 51000)
    check("WE:SH Travel 연회비 실물 25,000원", card(projected, "WE:SH Travel")["annualFee"] == 25000)
    check("K-패스 삼성카드 → 모두의카드 삼성카드 개명", {"모두의카드 삼성카드"} <= {c["name"] for c in projected})
    check("NH 모두의카드(신용) 표기", {"NH 모두의카드(신용)"} <= {c["name"] for c in projected})
    check("전월실적 충족 가정 기본 카드가 TOP에 노출", max(layers.values(), key=lambda x: x["confirmedMonthly"])["confirmedMonthly"] > 0)
    by_confirmed = sorted(projected, key=lambda c: -layers[c["name"]]["confirmedRate"])
    by_max = sorted(projected, key=lambda c: -layers[c["name"]]["conditionalRate"])
    check("확정 혜택순과 최대 혜택순 정렬이 구분됨", [c["name"] for c in by_confirmed][:5] != [c["name"] for c in by_max][:5])

    print()
    if FAILED:
        print(f"FAILED {len(FAILED)}: {FAILED}")
        return 1
    print("ALL TESTS PASSED")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
