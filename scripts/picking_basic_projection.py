"""Public aggregate-only projection of the issuer-audited card catalog."""
from copy import deepcopy

from picking_point_values import ALL_WON, MILE_WON, HOTEL_POINT_WON, BY_PRODUCT, point_description
HOTEL_RULES = {
    "samsung-bonvoy-prestige-aap1908": "Marriott",
    "shinhan-bonvoy-best-1200288": "Marriott",
    "lotte-hilton-amex-p14733": "Hilton",
    "lotte-hilton-premium-p14735": "Hilton",
}

# Explicit allowlist of official ordinary purchase rules, not promotions.
# Excluded card types still retain their product identity and official terms.
BASE_GROUPS = {
    "hana-travlog-skypass-17945": "eligible_*", "samsung-the-one-skypass-aap1450": "dom_* abroad",
    "woori-all-premium-103188": "eligible_*", "shinhan-bonvoy-best-1200288": "eligible_*",
    "samsung-bonvoy-prestige-aap1908": "eligible_*", "lotte-hilton-amex-p14733": "eligible_*",
    "hana-jade-classic": "ordinary_*", "ibk-point38-credit": "base_* foreign",
    "hyundai-mobility-platinum-hmhcp": "eligible_*", "samsung-kakaopay-aap1712": "dom_* abroad",
    "shinhan-naver-linefriends": "other_*", "samsung-taptap-o-aap1483": "abroad",
    "hana-moving-allday": "base_*", "hyundai-amex-platinum-ed2": "mr_*",
    "hana-jade-first": "ordinary_*", "hana-jade-centum": "ordinary_*",
    "hyundai-purple-tpe4": "ordinary_*", "shinhan-ace-blue-kal": "eligible_*",
    "nh-byuldajul": "online_base", "lotte-digiroca-london": "base_*",
    "samsung-select-all-aap1875": "dom_* abroad", "hyundai-amex-gold-ed2": "mr_*",
    "woori-the-shopper-500102": "ordinary_*", "samsung-select-on-aap1877": "abroad",
    "samsung-select-up-aap1913": "dom_*", "hana-moving-online": "base_*",
    "hana-moving-global": "foreign",
    "hyundai-naver-ed3": "ordinary_*", "lotte-digiroca-vegas": "purchase_*",
    "kb-heritage-smart-skypass": "ordinary_*", "ibk-point-credit": "purchase_*",
    "samsung-id-first-aap1886": "dom_* abroad", "woori-mile-point-104154": "eligible_*",
    "hyundai-amex-green-ed2": "mr_*", "samsung-naver-taptap-aap1544": "dom_* abroad",
    "samsung-id-simple": "base_*", "hyundai-summit-spm": "ordinary_*",
    "bc-baro-onoff": "abroad", "hyundai-green-tge4": "ordinary_*",
    "lotte-hilton-premium-p14735": "eligible_*", "kb-bev5-skypass-09306": "weekday_eligible_*",
    "hyundai-zero-up-discount": "base_*", "ibk-i-all": "all_*", "ibk-i-mileage-skypass": "earn_* foreign",
    "samsung-id-platinum-aap1874": "dom_* abroad",
    "hana-jade-prime": "ordinary_*", "hyundai-m-me4": "ordinary_*",
    "nh-zgm-easy": "offline_* foreign", "samsung-welfare-v2": "overseas",
    "nh-classy-travel-90010544": "eligible_overseas", "samsung-kpass-aap1830": "transit",
}
def tier(rows, spend):
    return next((v for minimum, v in reversed(rows or []) if spend >= minimum), None)

def matches(key, selectors):
    return any(key.startswith(p[:-1]) if p.endswith("*") else key == p for p in selectors)

def project(card):
    card = deepcopy(card)
    rule = card.pop("txRule", None)
    minimum = card["preMonth"]
    if rule and rule.get("thresholdIsCurrent"):
        # The assumption does not waive an actual current-month requirement.
        card["basicCurrentMin"] = rule["minPrior"]
        minimum = 0
    card.update(basicAssumedPrior=minimum, basicNoManualTransit=True)
    card["cashback"] = 0  # No eligibility assumed; manual calculator accepts eligible cashback.
    card["cashbackNote"] = "지급 조건을 충족한 캐시백만 직접 계산에서 1년차에 입력"
    if card.get("voucherFixed") or card.get("voucherConservative"):
        card["voucherNote"] = "연간 바우처 지급 조건·실제 사용 가치는 별도 확인 · 직접 계산에서 입력"
    card.update(voucherFixed=0, voucherConservative=0)
    card["cats"] = {k: v for k, v in card["cats"].items()
                    if v.get("cap") is not None or v.get("unlimited")}
    component_rules = card.get("components", [])
    card["components"] = [p for p in component_rules if not p.get("subset") and "추가 마일리지" not in p["label"]
                          and ("해외 우대분" not in p["label"] or p.get("eligibleInConfirmed"))]
    for p in card["components"]:
        if "마일" in p["label"]:
            p["value"] = MILE_WON
    if rule:
        card["benefits"] = [card["officialNote"]]
    if rule and not card["components"]:
        selectors = BASE_GROUPS.get(rule["id"], "").split()
        groups = [g for g in rule["groups"] if matches(g["key"], selectors) and not g["key"].endswith("_double")
                  and (g["category"] != "transit" or rule["id"] in {"samsung-kpass-aap1830", "hana-travlog-skypass-17945"}) and (not g.get("minAmount") or g.get("pointMode") == "unit_carry")]
        model = rule.get("aggregateBenefit") or {}
        mile = rule.get("mileagePools")
        if groups and (model.get("unit") or mile):
            keys = [g["category"] for g in groups]
            value = (model.get("value", 0)) if not mile else mile["mileWon"]
            if rule["id"] == "woori-all-premium-103188":
                value = ALL_WON
            elif model.get("valuationDivisor") and rule["id"] in HOTEL_RULES:
                value = HOTEL_POINT_WON[HOTEL_RULES[rule["id"]]]
            elif (model.get("value") == MILE_WON or mile) and value:
                value = MILE_WON
            if value:
                card["components"] = [{"label":"공식 기본 적립 · 월 합계 기준","keys":keys,
                                       "unit": model.get("unit") or mile["unit"], "value":value,
                                       "rounding":"floor" if model.get("rounding") == "complete_units" or rule["id"] == "woori-all-premium-103188" else "half_up"}]
                card["componentExcluded"] = []
                if rule["id"] == "ibk-i-mileage-skypass":
                    # Eligible foreign spend stacks with the base pool and is already
                    # identifiable by input category. Domestic duty-free cannot be inferred.
                    card["components"].append({
                        "label": "적격 해외 추가 마일리지 · 국내면세와 공유",
                        "keys": ["overseas"], "unit": 1000, "value": MILE_WON,
                        "rounding": "half_up", "capUnits": 2000,
                    })
        else:
            common = tier(rule.get("capTiers"), minimum)
            for g in groups:
                if g.get("daily") or g.get("countTiers") or g.get("maxAmount") or not g.get("rate"):
                    continue
                key = g["category"]
                if rule["id"] == "shinhan-naver-linefriends" and key in {"rent", "utility"}:
                    continue  # Issuer excludes management fees and electricity, gas and water.
                rate = g["rate"]
                if g.get("pointValue"):
                    rate *= g["pointValue"][0] / g["pointValue"][1]
                if g.get("pointValueKey"):
                    chain = HOTEL_RULES.get(rule["id"])
                    if not chain:
                        continue
                    rate *= HOTEL_POINT_WON[chain]
                elif g.get("mileUnit"):
                    # 마일 적립군은 적립 마일 수 × 비교 단가로 환산한다.
                    rate = g.get("mileFactor", 1) * MILE_WON * 100 / g["mileUnit"]
                pool = (rule.get("pools") or {}).get(g.get("pool"), {})
                pool_cap = tier(pool.get("gainTiers"), minimum)
                cap = tier(g.get("capTiers"), minimum)
                if key in card["cats"]:
                    raise ValueError(f"Overlapping basic transactions: {card['name']} / {key}")
                card["cats"][key] = dict(rate=rate, cap=cap, unlimited=cap is None, assumedCap=None,
                    group="basic-common" if common is not None else g.get("pool") if pool_cap is not None else None,
                    groupCap=common if pool_cap is None else pool_cap if common is None else min(common,pool_cap),
                    basis="카드사 공식 기본율 · 비교 환산 및 월 합계 추정(건별 절사·반올림과 다를 수 있음)")
    card.pop("requiresEligibleTransit", None)  # Public transport field is only postpaid city bus/subway.
    if rule and rule["id"] in HOTEL_RULES:
        chain = HOTEL_RULES[rule["id"]]
        card["benefits"] = [f"호텔 포인트 1P={HOTEL_POINT_WON[chain]:g}원 비교 추정 · 고정 현금가 아님"]
    if unit := BY_PRODUCT.get(card["name"]):
        card["pointUnit"] = unit
        card["pointConversion"] = point_description(card["name"])
        if rule and rule["id"] == "woori-all-premium-103188":
            card["benefits"] = ["국내 기본 적립 · 적립 대상 월 청구 합계 3,000원당 1 ALL 포인트, 소수점 버림"]
    card["reviewOnly"] = not bool(card["cats"] or card["components"] or card.get("condCats"))
    if card.get("confCats") and card["benefitStatus"] == "verified_no_base":
        card["benefitStatus"] = "verified_base"
    card["basicStatus"] = "no_base" if card["benefitStatus"] == "verified_no_base" else (
        "unavailable" if card["reviewOnly"] else "modeled")
    return card
