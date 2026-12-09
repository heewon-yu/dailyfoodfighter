"""이달의 카드지도 — 내 소비 피킹률 계산기(/card/picking/) 생성기.

정적 HTML에 기본 시나리오 결과를 넣고(JS 없이도 보임), 같은 규칙을 브라우저에 넘겨
입력값을 바꾸면 다시 계산한다.

계산(연간 기준)
- 월 순수 결제 피킹률 = 월 할인·적립 ÷ 월 총사용금액 × 100
- 연간 유지 피킹률 = (월 할인·적립×12 + 연 바우처 + 연 부가혜택·달성보너스 − 연회비) ÷ (월 총사용금액×12) × 100
- 첫해 총 피킹률 = (월 할인·적립×12 + 연 바우처 + 연 부가혜택·달성보너스 + 신규 캐시백 − 연회비) ÷ (월 총사용금액×12) × 100
"""
from __future__ import annotations

import html as htmllib
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import card_data  # noqa: E402
from card_picking_data import CATEGORIES, FUEL_PRICE, MILE_VALUE, PRESET, RULES  # noqa: E402

from card_picking_verified import (
    AJEONGDANG_EDITORIAL, BANKSALAD_BENEFITS_TOP10, BANKSALAD_NO_MINIMUM, CHECKED_ON, GORILLA_PRODUCT_IDS,
    GORILLA_SNAPSHOT, REVIEW_ONLY, SOURCES, VERIFIED,
)

from picking_issuer_components import ISSUER_COMPONENT_RULES, ISSUER_AUDITED_NOT_MODELED, QUALIFIED_FIELDS, AIR_ONE, component_rows, normalized_amount, ISSUER_NO_GENERAL

from picking_transaction_rules import TX_CARDS, evaluate_transactions, DET_NEED

ROOT = card_data.ROOT
SITE = card_data.SITE
URL = f"{SITE}/card/picking/"
CSS_VERSION = "8"

DEFAULT_SCENARIO = {c["key"]: 0 for c in CATEGORIES}
EXAMPLE = dict(PRESET)


def esc(t) -> str:
    return htmllib.escape(str(t), quote=True)


def fee_of(card: dict) -> int:
    if not card.get("annualFee") or "없음" in card["annualFee"]:
        return 0
    nums = [int(x.replace(",", "")) for x in re.findall(r"([\d,]{3,})\s*원", card["annualFee"])]
    return min(nums) if nums else 0


def pre_of(card: dict) -> int:
    pm = card.get("preMonth") or ""
    if "없음" in pm:
        return 0
    m = re.search(r"(\d+)만원", pm)
    return int(m.group(1)) * 10000 if m else 0


def build_cards(data: dict, include_union: bool = True) -> list[dict]:
    out = []
    anchor = Path(__file__).with_name("picking_original_catalog.json")
    base = json.loads(anchor.read_text(encoding="utf-8"))["cards"] if include_union else data["cards"]
    if include_union and (len(base) != 45 or len({(c["issuer"], c["name"]) for c in base}) != 45):
        raise ValueError("Original 45 candidate anchor has been corrupted")
    for c in base:
        rule = RULES.get(c["name"], {})
        cats = {}
        for cat in CATEGORIES:
            r = rule.get(cat["key"])
            if not r:
                continue
            cap = r.get("cap")
            cats[cat["key"]] = {
                "rate": r["rate"], "cap": cap, "assumedCap": cat["assumedCap"],
                "basis": r["basis"], "capAssumed": cap is None,
                "group": r.get("group"),
            }
        fixed = rule.get("voucher") if isinstance(rule.get("voucher"), int) else None
        variable = bool(rule.get("voucherVariable"))
        conservative = rule.get("voucherConservative") or 0
        out.append({
            "name": c["name"],
            "issuer": c["issuer"].split("·")[0].strip(),
            "type": c["type"],
            "detailUrl": c.get("detailUrl"),
            "annualFee": fee_of(c),
            "feeText": c.get("annualFee") or "없음",
            "preMonth": pre_of(c),
            "preMonthText": c.get("preMonth") or "없음",
            "cats": cats,
            "benefits": c["benefits"][:3],
            "perfOut": [r["text"] for r in c["perf"] if r["kind"] == "out"],
            "perfIn": [r["text"] for r in c["perf"] if r["kind"] == "in"],
            "perfDiscount": next((r["text"] for r in c["perf"] if r["kind"] == "discount"), ""),
            "perfExcluded": rule.get("perfExcluded") or [],
            "discountCounts": rule.get("discountCounts"),
            "voucherFixed": fixed or 0,
            "voucherVariable": variable,
            "voucherConservative": conservative,
            "voucherNote": rule.get("voucherNote", ""),
            "voucherItems": rule.get("voucherItems", []),
            "cashback": rule.get("cashback", 0),
            "cashbackNote": rule.get("cashbackNote", ""),
        })
    source_ranks = {product_id: rank for rank, product_id in enumerate(GORILLA_PRODUCT_IDS, 1)}
    confirmed_aliases = {("IBK기업은행", "IBK포인트3.8 (신용)"): 2778, ("현대카드", "알파벳카드T"): 2882}
    for entry in out:
        alias = confirmed_aliases.get((entry["issuer"], entry["name"]))
        if alias in source_ranks:
            entry.update(discoveryId=alias, discoveryRank=source_ranks[alias])
        match = re.match(r"https://(?:www\.)?card-gorilla\.com/card/detail/(\d+)", entry.get("detailUrl") or "")
        if match and int(match[1]) in source_ranks:
            entry.update(discoveryId=int(match[1]), discoveryRank=source_ranks[int(match[1])])
    by_name = {c["name"]: c for c in out}
    for name, v in VERIFIED.items():
        if name not in by_name:
            if not v.get("new"):
                raise ValueError(f"Verified card missing from source: {name}")
            by_name[name] = {"name": name, "type": "simple", "perfIn": [], "voucherFixed": 0,
                             "voucherVariable": False, "voucherConservative": 0, "voucherNote": "",
                             "voucherItems": [], "cashback": 0, "cashbackNote": ""}
        e = by_name[name]
        if v.get("discoveryId"):
            e.update(discoveryId=v["discoveryId"], discoveryRank=source_ranks[v["discoveryId"]])
        e.update(issuer=v["issuer"], detailUrl=v["official"], annualFee=v["fee"], feeText=f'{v["fee"]:,}원',
                 preMonth=0, preMonthText="없음", perfOut=[], perfDiscount="", perfExcluded=[],
                 discountCounts=True, verifiedOn=CHECKED_ON, officialNote=v["note"],
                 benefits=[f'국내 {v["domestic"]:g}% · 해외 {v["overseas"]:g}% 기본 혜택', v["note"]],
                 cats={cat["key"]: {"rate": v["overseas"] if cat["key"] == "overseas" else v["domestic"],
                      "cap": None, "assumedCap": None, "capAssumed": False, "unlimited": True,
                      "group": "issuer-global" if v["cap"] is not None else None, "groupCap": v["cap"],
                      "basis": "카드사 공식 기본 혜택"}
                      for cat in CATEGORIES if cat["key"] not in v["excluded"]})
    for name, (url, reason) in REVIEW_ONLY.items():
        if name in by_name:
            by_name[name].update(reviewOnly=True, detailUrl=url, officialNote=reason)
    if not include_union:
        return list(by_name.values())
    catalog = json.loads(Path(__file__).with_name("picking_chart_candidates.json").read_text(encoding="utf-8"))
    verified_names = set(VERIFIED) | set(ISSUER_COMPONENT_RULES) | set(REVIEW_ONLY)
    for row in catalog:
        if row["discoveryId"] in {c.get("discoveryId") for c in by_name.values()} or row["name"] in by_name:
            raise ValueError(f"Chart identity must be resolved explicitly: {row}")
        c = {**row, "issuer": "카드사 조건 검증 대기", "type": "unclassified", "reviewOnly": True,
             "detailUrl": f'https://www.card-gorilla.com/card/detail/{row["discoveryId"]}',
             "officialNote": "카드사 조건 검증 전으로 자동 순위에서 제외했습니다.",
             "annualFee": 0, "feeText":"미확인", "preMonth": 0, "preMonthText":"미확인",
             "cats": {}, "benefits": [], "perfOut": [], "perfIn": [], "perfDiscount":"",
             "perfExcluded": [], "discountCounts": None, "voucherFixed": 0, "voucherVariable": False,
             "voucherConservative": 0, "voucherNote":"", "voucherItems": [], "cashback": 0, "cashbackNote":""}
        by_name[c["name"]] = c
    if {c["discoveryId"] for c in by_name.values() if c.get("discoveryId")} != set(GORILLA_PRODUCT_IDS):
        raise ValueError("The staged catalog must include all 100 chart entries")
    if sum(c.get("discoveryId") is not None for c in by_name.values()) != len(GORILLA_PRODUCT_IDS):
        raise ValueError("Duplicate chart identity")
    for name, rule in ISSUER_COMPONENT_RULES.items():
        c = by_name[name]
        c.update(issuer=rule["issuer"], detailUrl=rule["url"], verifiedOn=CHECKED_ON,
                 officialNote=rule["note"], reviewOnly=False, components=rule["parts"],
                 componentExcluded=rule["excluded"], knownTransit=rule.get("knownTransit"),
                 componentSharedCapTiers=rule.get("shared_cap_tiers", []),
                 preMonth=rule["previous"], preMonthText=f'{rule["previous"] // 10000}만원' if rule["previous"] else "없음",
                 perfExcluded=rule.get("estimation_excluded", []), discountCounts=None if rule.get("estimation_excluded") else True, cats={}, benefitStatus=rule["state"],
                 type=("mileage" if "마일리지" in rule["parts"][0]["label"] else "simple"),
                 benefits=[rule["note"]], cashback=0, cashbackNote="확인된 신규 캐시백 미반영",
                 perfOut=["마일리지 적립 제외와 전월실적 제외는 별도 조건입니다."] if name == AIR_ONE else [])
        if rule["fee"] is not None:
            c.update(annualFee=rule["fee"], feeText=f'{rule["fee"]:,}원')
    for name, rule in ISSUER_AUDITED_NOT_MODELED.items():
        c = by_name[name]
        c.update(issuer=rule["issuer"], detailUrl=rule["url"], verifiedOn=CHECKED_ON,
                 reviewOnly=True, benefitStatus="official_not_ranked", officialNote=rule["note"],
                 preMonth=rule["threshold"], preMonthText=f'{rule["threshold"] // 10000}만원')
        if rule["fee"] is not None:
            c.update(annualFee=rule["fee"], feeText=f'{rule["fee"]:,}원')
    for name, rule in ISSUER_NO_GENERAL.items():
        c = by_name[name]
        c.update(issuer=rule["issuer"], verifiedOn=CHECKED_ON,
                 detailUrl=rule["url"],
                 annualFee=rule["fee"], feeText=f'{rule["fee"]:,}원', preMonthText=rule["prior"],
                 reviewOnly=True, benefitStatus="verified_no_base", officialNote=rule["note"], cats={},
                 benefits=[rule["note"]])
    for name, rule in TX_CARDS.items():
        c = by_name[name]
        c.update(issuer=rule["issuer"],detailUrl=rule["url"],verifiedOn=CHECKED_ON,
                 reviewOnly=False,benefitStatus=rule.get("benefitStatus","verified_conditional"),officialNote=rule["notes"],
                 preMonth=rule["minPrior"],preMonthText=rule.get("priorText", f'{rule["minPrior"] // 10000}만원'),
                 cats={}, txRule={**rule, "name":name}, benefits=[rule["notes"]],
                 cashback=0,cashbackNote="확인된 신규 캐시백 미반영")
        if rule.get("noLegacyVoucher"):
            c.update(voucherFixed=0, voucherVariable=False, voucherConservative=0, voucherItems=[],
                     voucherNote="약관의 연간 바우처는 별도 조건이며 자동 합산하지 않습니다.")
        if rule.get("manualVoucherOnly"):
            c.update(voucherFixed=0, voucherVariable=True, voucherConservative=0, voucherItems=[],
                     voucherNote="연간 실적을 충족한 숙박권만 실제 사용 가치로 입력하세요. 기본 비교에는 합산하지 않습니다.")
        if rule.get("rankFamily"):
            c["rankFamily"] = rule["rankFamily"]
        if "fee" in rule:
            c.update(annualFee=rule["fee"],feeText=f'{rule["fee"]:,}원')
    for name in ("카드의정석2 SUPER", "카드의정석2 SOLID"):
        if name in by_name:
            by_name[name]["requiresEligibleTransit"] = True
    for c in by_name.values():
        c.setdefault("benefitStatus", "official_not_ranked" if c.get("reviewOnly") and c["name"] in verified_names
                     else "pending" if c.get("reviewOnly") else "verified_base" if c.get("verifiedOn") else "legacy_estimate")
    return list(by_name.values())


HIGH_SPEND = 1500000   # 월 총사용액 기준(숙박권 기본값 적용 하한)
HIGH_OVERSEAS = 300000 # 월 해외결제 기준


def voucher_default(card: dict, spends: dict) -> tuple[int, str]:
    """바우처 기본값과 산출 근거. 사용자가 입력하면 그 값이 우선한다."""
    if card["voucherVariable"]:
        return card["voucherConservative"], f"숙박권·포인트 보수 기준 {card['voucherConservative']:,}원 · 수정 가능"
    if card["voucherFixed"]:
        return card["voucherFixed"], f"정액 바우처 {card['voucherFixed']:,}원(공식 기준) · 수정 가능"
    return 0, "바우처 없음"


def voucher_of(card: dict, overrides: dict | None = None, spends: dict | None = None) -> int:
    if overrides and card["name"] in overrides:
        return max(0, overrides[card["name"]])
    val, _ = voucher_default(card, spends or {})
    return val


def evaluate(card: dict, spends: dict, include_voucher: bool, overrides: dict | None = None,
             cashback_overrides: dict | None = None, *, prior_eligible=None,
             eligible_transit=None, qualified=None, transaction_detail=None) -> dict:
    # 음수·None 입력 방어: 0원으로 처리
    spends = {k: normalized_amount(v) for k, v in spends.items()}
    eligible_transit = None if eligible_transit is None else normalized_amount(eligible_transit)
    monthly = 0.0
    rows = []
    groups = {}
    for cat in CATEGORIES:
        k = cat["key"]
        spend = spends.get(k, 0)
        if k == "transit" and card.get("requiresEligibleTransit"):
            spend = min(spend, eligible_transit or 0)
        r = card["cats"].get(k)
        if not r or spend <= 0:
            continue
        cap = r["cap"] if r["cap"] is not None else (None if r.get("unlimited") else r["assumedCap"])
        raw = spend * r["rate"] / 100
        gain = raw if cap is None else min(raw, cap)
        row = {"key": k, "label": cat["label"], "spend": spend, "rate": r["rate"], "cap": cap,
               "capAssumed": r["cap"] is None and not r.get("unlimited"), "gain": gain, "basis": r["basis"], "group": r.get("group")}
        rows.append(row)
        if r.get("group"):
            group_cap = r.get("groupCap")
            if group_cap is None:
                group_cap = cap
            g = groups.setdefault(r["group"], {"gain": 0.0, "cap": group_cap, "rows": []})
            g["gain"] += gain
            if group_cap is not None:
                g["cap"] = group_cap if g["cap"] is None else min(g["cap"], group_cap)
            g["rows"].append(row)
        else:
            monthly += gain
    for g in groups.values():
        limited = g["gain"] if g["cap"] is None else min(g["gain"], g["cap"])
        monthly += limited
        for row in g["rows"]:
            row["groupCap"] = g["cap"]
            if g["gain"] > limited:
                row["gain"] *= limited / g["gain"]
    known_keys = {c["key"] for c in CATEGORIES}
    total_spend = sum(spends.get(k, 0) for k in known_keys)
    excluded_keys = set(card["perfExcluded"])
    excluded_sum = sum(spends.get(k, 0) for k in excluded_keys)
    discount_deduction = 0.0
    if card["discountCounts"] is False:
        # Category totals cannot identify discounted transactions; conservative estimate.
        discount_deduction = sum(row["spend"] for row in rows if row["gain"] > 0 and row["key"] not in excluded_keys)
    counted = max(0.0, total_spend - excluded_sum - discount_deduction)
    if prior_eligible is not None:
        counted = normalized_amount(prior_eligible)
    if card.get("components"):
        rows = component_rows(card, spends, sorted(known_keys), counted, eligible_transit, qualified)
        monthly = sum(row["gain"] for row in rows)
    detail_status = None
    if card.get("txRule"):
        rows, detail_status, prior = evaluate_transactions(card["txRule"], spends, transaction_detail)
        counted = prior if prior is not None else 0
        monthly = sum(row["gain"] for row in rows)
    met = counted >= card["preMonth"]
    monthly_met = monthly if met else 0.0
    if not met:
        rows = [dict(x, gain=0.0) for x in rows]
    fee = card["annualFee"]
    voucher, voucher_basis = voucher_default(card, spends)
    if overrides and card["name"] in overrides:
        voucher = max(0, overrides[card["name"]])
        voucher_basis = f"직접 입력 {voucher:,}원"
    if not include_voucher:
        voucher, voucher_basis = 0, "바우처 미반영"
    annual_benefit = monthly_met * 12
    annual_net = annual_benefit + voucher - fee
    cashback = card["cashback"]
    if cashback_overrides and card["name"] in cashback_overrides:
        cashback = max(0, cashback_overrides[card["name"]])
    first_year_net = annual_net + cashback
    spend_year = total_spend * 12
    return {
        "monthly": monthly_met, "monthlyRaw": monthly, "rows": rows, "detailStatus":detail_status,
        "counted": counted, "excludedSum": excluded_sum, "discountDeduction": discount_deduction,
        "met": met, "fee": fee, "voucher": voucher, "voucherVariable": card["voucherVariable"], "voucherBasis": voucher_basis,
        "cashback": cashback, "annualNet": annual_net, "firstYearNet": first_year_net,
        "monthlyNet": annual_net / 12,
        "monthlyRate": (monthly_met / total_spend * 100) if total_spend else 0,
        "maintainRate": (annual_net / spend_year * 100) if spend_year else 0,
        "firstYearRate": (first_year_net / spend_year * 100) if spend_year else 0,
        "total": total_spend,
    }


def _num(v) -> float:
    """'12,000,000' 같은 콤마 입력도 숫자로 받는다. 음수·빈칸은 0."""
    if isinstance(v, str):
        v = v.replace(",", "").strip()
    try:
        return max(0.0, float(v or 0))
    except (TypeError, ValueError):
        return 0.0


def manual(year_spend, year_benefit, fee, voucher, cashback, bonus=0):
    """연 단위 직접 계산. year_spend=연간 총사용금액, year_benefit=연간 할인·적립 혜택,
    bonus=연간 부가혜택·달성보너스(원/년).

    연 순혜택 = 연 혜택 + 연 바우처 + 부가혜택·달성보너스 − 연회비
    1년차 순혜택 = 연 순혜택 + 신규 캐시백
    """
    year_spend = _num(year_spend); year_benefit = _num(year_benefit)
    fee = _num(fee); voucher = _num(voucher); cashback = _num(cashback)
    bonus = _num(bonus)
    annual_net = year_benefit + voucher + bonus - fee
    first_net = annual_net + cashback
    return {
        "monthlyRate": (year_benefit / year_spend * 100) if year_spend else 0.0,
        "maintainRate": (annual_net / year_spend * 100) if year_spend else 0.0,
        "firstYearRate": (first_net / year_spend * 100) if year_spend else 0.0,
        "annualNet": annual_net, "firstNet": first_net, "monthlyNet": annual_net / 12,
    }


def won(n: float) -> str:
    return f"{int(round(n)):,}원"


def short_won(n: float) -> str:
    n = int(round(n))
    if n == 0:
        return "0원"
    if abs(n) >= 100000000:
        return f"{n/100000000:.1f}억원".replace(".0억", "억")
    if abs(n) >= 10000:
        v = n / 10000
        return (f"{v:.1f}만원".replace(".0만", "만")) if abs(v) < 100 else f"{n:,}원"
    return f"{n:,}원"


def table(cards: list[dict], results: dict, include_voucher: bool, limit: int | None = None) -> str:
    ranked = sorted(cards, key=lambda c: (-results[c["name"]]["maintainRate"], -results[c["name"]]["monthly"]))
    ranked.sort(key=lambda c: bool(c.get("reviewOnly") or results[c["name"]].get("detailStatus") == DET_NEED))
    if limit:
        ranked = ranked[:limit]
    rows = []
    for i, c in enumerate(ranked, 1):
        r = results[c["name"]]
        if r.get("detailStatus") == DET_NEED:
            rows.append(
                f'<tr data-card="{esc(c["name"])}"><td data-label="순위">—</td>'
                f'<td data-label="카드"><strong>{esc(c["name"])}</strong></td>'
                f'<td colspan="10" data-label="조건"><a href="#detail-{esc(c["txRule"]["id"])}">상세 입력 필요</a> · '
                f'<a href="{esc(c["detailUrl"])}">카드사 공식 조건</a></td></tr>'
            )
            continue
        if c.get("reviewOnly"):
            rows.append(
                f'<tr data-card="{esc(c["name"])}"><td data-label="순위">—</td>'
                f'<td data-label="카드"><strong>{esc(c["name"])}</strong></td>'
                f'<td colspan="10" data-label="조건"><a href="{esc(c["detailUrl"])}">{"후보 출처" if c.get("benefitStatus") == "pending" else "카드사 공식 조건"}</a> · {esc(benefit_label(c))} · {esc(c["officialNote"])}</td></tr>'
            )
            continue
        badge = "" if r["met"] else '<span class="pick-badge pick-badge--warn">실적 미달</span>'
        if r["voucher"]:
            vtxt = ("변동 " if r["voucherVariable"] else "") + won(r["voucher"])
        elif c["voucherNote"]:
            vtxt = "미확인"
        else:
            vtxt = "0원"
        rows.append(
            f'<tr data-card="{esc(c["name"])}">'
            f'<td data-label="순위" class="cmp-rank-col"><span class="cmp-rank">{i}</span></td>'
            f'<td data-label="카드"><strong>{esc(c["name"])}</strong><span class="cmp-issuer">{esc(c["issuer"])} · {esc(benefit_label(c))}</span>{badge}</td>'
            f'<td data-label="월 혜택">{won(r["monthly"])}</td>'
            f'<td data-label="월 순수 피킹률">{r["monthlyRate"]:.2f}%</td>'
            f'<td data-label="유지 피킹률">{r["maintainRate"]:.2f}%</td>'
            f'<td data-label="월 체감 순혜택">{won(r["monthlyNet"])}</td>'
            f'<td data-label="연 순혜택">{won(r["annualNet"])}</td>'
            f'<td data-label="1년차 피킹률">{r["firstYearRate"]:.2f}%</td>'
            f'<td data-label="1년차 순혜택">{won(r["firstYearNet"])}</td>'
            f'<td data-label="연회비">{won(r["fee"]) if r["fee"] else "없음"}</td>'
            f'<td data-label="바우처">{esc(vtxt)}</td>'
            f'<td data-label="신규 캐시백">{won(r["cashback"]) if r["cashback"] else "—"}</td>'
            "</tr>"
        )
    return (
        '<div class="cmp-wrap"><table class="cmp-table" id="pick-table"><caption class="cmp-caption">'
        f'예시 소비 월 {won(sum(EXAMPLE.values()))} · 바우처 {"포함" if include_voucher else "미포함"} · {card_data.CONFIRM} 기준</caption>'
        '<thead><tr><th scope="col" class="cmp-rank-col">순위</th><th scope="col">카드</th><th scope="col">월 혜택</th>'
        '<th scope="col">월 순수 피킹률</th><th scope="col">유지 피킹률</th><th scope="col">월 체감 순혜택</th>'
        '<th scope="col">연 순혜택</th><th scope="col">1년차 피킹률</th><th scope="col">1년차 순혜택</th>'
        '<th scope="col">연회비</th><th scope="col">바우처</th><th scope="col">신규 캐시백</th></tr></thead>'
        f'<tbody>{"".join(rows)}</tbody></table></div>'
    )


def voucher_block(c: dict, r: dict) -> str:
    """바우처·숙박권·포인트 안내 — 값이나 안내문이 있는 카드만 넣는다."""
    if not (r["voucher"] or c.get("voucherNote") or c.get("voucherItems")):
        return '<div class="wide"><dt>바우처·숙박권·포인트</dt><dd><span class="pick-note">해당 없음 — 할인·적립 중심 카드</span></dd></div>'
    if r["voucher"]:
        kind = "변동 가치(숙박권·포인트)" if r["voucherVariable"] else "정액 바우처"
        head = f'<b>{won(r["voucher"])}</b> <span class="pick-note">· {kind} · 연 1회 기준</span>'
    else:
        head = '<b>금액 미확인</b> <span class="pick-note">· 카드사 공지 확인</span>'
    note = f'<span class="pick-sheet__vnote">{esc(c["voucherNote"])}</span>' if c.get("voucherNote") else ""
    items = ""
    if c.get("voucherItems"):
        items = '<ul class="pick-sheet__vitems">' + "".join(
            f'<li>{esc(x["item"])} — {won(x["value"])} <span class="pick-note">({esc(x["basis"])})</span></li>'
            for x in c["voucherItems"]) + "</ul>"
    return f'<div class="wide"><dt>바우처·숙박권·포인트</dt><dd>{head}{note}{items}</dd></div>'


def sheets(cards: list[dict], results: dict, top: int = 5) -> str:
    """카드 1장당 1개 통합 장표 — 피킹률·연회비·월/연 혜택·전월실적 인정액·바우처·장단점·유의사항."""
    ranked = sorted((c for c in cards if not c.get("reviewOnly") and results[c["name"]]["monthly"] > 0), key=lambda c: (-results[c["name"]]["monthlyRate"], -results[c["name"]]["monthly"], c["name"]))
    selected, families = [], set()
    for c in ranked:
        family = c.get("rankFamily")
        if family and family in families:
            continue
        if family:
            families.add(family)
        selected.append(c)
        if len(selected) == top:
            break
    ranked = selected
    label = {c["key"]: c["label"] for c in CATEGORIES}
    blocks = []
    for i, c in enumerate(ranked, 1):
        r = results[c["name"]]
        pros = "".join(f"<li>{esc(b)}</li>" for b in c["benefits"]) or "<li>확인된 핵심 혜택 문구가 없습니다.</li>"
        outs = c["perfOut"][0] if c["perfOut"] else "카드사 상품설명서 확인 필요"
        disc = {"in": "실적 포함 — 할인받은 결제도 승인금액 기준으로 실적에 잡힙니다.",
                "out": "실적 제외 — 할인받은 이용금액 전체가 전월실적에서 빠집니다.",
                "none": "실적 조건이 없는 카드입니다."}.get(
                    "none" if c["preMonth"] == 0 else ("out" if c["discountCounts"] is False else "in" if c["discountCounts"] is True else "unknown"), "확인 필요")
        caps = (f"통합 월 {won(next(v['groupCap'] for v in c['cats'].values() if v.get('groupCap')))}"
                if any(v.get("groupCap") for v in c["cats"].values()) else
                 "카드사 조건 별도 확인" if c.get("components") else
                "월 한도 없음(공식 확인)" if c.get("verifiedOn") else
                ", ".join(f"{label[k]} {won(v['cap'] if v['cap'] is not None else v['assumedCap'])}"
                          + ("(가정)" if v["cap"] is None else "") for k, v in c["cats"].items())
                or "확인된 월 한도 없음")
        cash = c["cashbackNote"] or "별도 캐시백 미반영"
        gain_rows = "".join(
            f'<li>{esc(x["label"])} · 대상액 {won(x["spend"])} → {won(x["gain"])}'
            + (f' <span class="pick-note">(통합 월 한도 {won(x["groupCap"])} 배분)</span>' if x.get("groupCap") is not None else
               f' <span class="pick-note">(월 한도 {won(x["cap"])}{" 가정" if x["capAssumed"] else ""})</span>' if x["cap"] is not None else "")
            + f' <span class="pick-note">— {esc(x["basis"])}</span></li>'
            for x in r["rows"] if x["gain"] > 0
        ) or "<li>이 조건에서 확인된 할인·적립 항목이 없습니다.</li>"
        counted_note = []
        if c["perfExcluded"]:
            counted_note.append("제외 " + ", ".join(esc(label.get(k, k)) for k in c["perfExcluded"]))
        if r["discountDeduction"]:
            counted_note.append(f"할인 대상 항목 {won(r['discountDeduction'])} 보수적 차감")
        counted_note_html = f'<span class="pick-note">({esc(" · ".join(counted_note))})</span>' if counted_note else ""
        cash_line = f'<br><span class="pick-note">1년차에 신규 캐시백 {won(r["cashback"])} 포함</span>' if r["cashback"] else ""
        blocks.append(
            f'<article class="pick-sheet" data-card="{esc(c["name"])}">'
            '<header class="pick-sheet__head">'
            f'<span class="pick-sheet__rank">{i}</span>'
            f'<div class="pick-sheet__title"><h3>{esc(c["name"])}</h3><p>{esc(c["issuer"])} · 전월실적 {esc(c["preMonthText"])} · {esc(benefit_label(c))}</p></div>'
            f'<div class="pick-sheet__rate"><b>{r["monthlyRate"]:.2f}%</b><small>월 순수 피킹률</small></div>'
            "</header>"
            '<dl class="pick-sheet__grid">'
            f'<div><dt>피킹률</dt><dd>월 순수 <b>{r["monthlyRate"]:.2f}%</b> · 유지 <b>{r["maintainRate"]:.2f}%</b> · 1년차 <b>{r["firstYearRate"]:.2f}%</b></dd></div>'
            f'<div><dt>연회비</dt><dd>{won(r["fee"]) if r["fee"] else "없음"}</dd></div>'
            f'<div><dt>월 혜택</dt><dd><b>{won(r["monthly"])}</b> <span class="pick-note">· 연 {won(r["monthly"] * 12)}</span></dd></div>'
            f'<div><dt>연 혜택</dt><dd>연 순혜택 <b>{won(r["annualNet"])}</b> <span class="pick-note">· 월 체감 {won(r["monthlyNet"])}</span>'
            f'<br><span class="pick-note">1년차 순혜택 {won(r["firstYearNet"])}</span>{cash_line}</dd></div>'
            f'<div class="wide"><dt>전월실적 / 인정액</dt><dd>{esc(c["preMonthText"])} 기준 · 인정 <b>{won(r["counted"])}</b> '
            f'<b class="{"ok" if r["met"] else "ng"}">{"충족" if r["met"] else "미달"}</b> {counted_note_html}</dd></div>'
            f'{voucher_block(c, r)}'
            "</dl>"
            '<div class="pick-sheet__cols">'
            f'<div class="pick-sheet__pros"><h4>장점</h4><ul>{pros}</ul></div>'
            '<div class="pick-sheet__cons"><h4>유의사항</h4><ul>'
            f'<li><b>전월실적 제외</b> — {esc(outs)}</li>'
            f'<li><b>할인·적립 결제건</b> — {esc(disc)}</li>'
            f'<li><b>월 할인·적립 한도</b> — {esc(caps)}</li>'
            f'<li><b>1년차 캐시백</b> — {esc(cash)}</li>'
            + (f'<li><a href="{esc(c["detailUrl"])}">카드사 공식 조건</a></li>' if c.get("verifiedOn") else "")
            +             "</ul></div></div>"
            f'<details class="pick-sheet__ev"><summary>항목별 산출 근거 보기</summary><ul class="pick-evidence">{gain_rows}</ul></details>'
            "</article>"
        )
    return "\n".join(blocks)

def type_leaders(cards: list[dict], results: dict) -> str:
    labels = {"mileage": "마일리지", "hotel": "호텔", "travel": "여행·해외", "fuel": "주유", "shopping": "쇼핑",
              "simple": "무실적·간편결제", "transit": "교통·카페", "premium": "프리미엄", "utility": "공과금·관리비"}
    rows = []
    for t, label in labels.items():
        group = [c for c in cards if c["type"] == t and not c.get("reviewOnly")]
        if not group:
            continue
        best = max(group, key=lambda c: results[c["name"]]["maintainRate"])
        r = results[best["name"]]
        rows.append(f'<tr><td data-label="유형">{esc(label)}</td>'
                    f'<td data-label="대표 카드"><strong>{esc(best["name"])}</strong></td>'
                    f'<td data-label="유지 피킹률">{r["maintainRate"]:.2f}%</td>'
                    f'<td data-label="1년차">{r["firstYearRate"]:.2f}%</td>'
                    f'<td data-label="연회비">{won(r["fee"]) if r["fee"] else "없음"}</td>'
                    f'<td data-label="바우처">{won(r["voucher"]) if r["voucher"] else "0원"}</td></tr>')
    return ('<div class="cmp-wrap"><table class="cmp-table cmp-table--compact"><caption class="cmp-caption">'
            '유형별 최고 피킹률 카드 (예시 소비 기준, 카드별 바우처 조정 전)</caption>'
            '<thead><tr><th scope="col">유형</th><th scope="col">대표 카드</th><th scope="col">유지 피킹률</th>'
            '<th scope="col">1년차</th><th scope="col">연회비</th><th scope="col">바우처</th></tr></thead>'
            f'<tbody>{"".join(rows)}</tbody></table></div>')


def faq() -> list[tuple[str, str]]:
    return [
        ("피킹률이 무엇인가요?",
         "카드로 쓴 금액 대비 실제로 돌려받는 혜택의 비율입니다. 이 계산기는 월 순수 결제 피킹률(월 할인·적립 ÷ 월 총사용액), 연간 유지 피킹률((월 혜택×12 + 연 바우처 − 연회비) ÷ 연간 사용액), 첫해 총 피킹률((월 혜택×12 + 연 바우처 + 신규 캐시백 − 연회비) ÷ 연간 사용액) 세 가지를 함께 보여 줍니다."),
        ("연회비와 바우처를 왜 연 단위로 계산하나요?",
         "연회비와 바우처·숙박권은 1년에 한 번 발생하는 비용·혜택입니다. 12로 나눠 월 단위로 섞으면 실제 체감과 달라지므로, 연간 합산 금액과 연간 사용액으로 피킹률을 계산하고 월 체감 순혜택은 참고로 함께 표시합니다."),
        ("전월실적을 못 채우면 어떻게 되나요?",
         "그 달에는 할인·적립이 0원이 됩니다. 계산기는 입력한 지출 중 그 카드의 실적 제외 항목을 빼서 실적 인정액을 계산하고, 기준에 못 미치면 ‘실적 미달’로 표시하며 혜택을 0원으로 계산합니다."),
        ("할인받은 결제가 실적에서 빠지는 카드는 어떻게 반영하나요?",
         "카드별로 할인받은 결제가 실적에 포함되는지 구분해 두었습니다. 할인받은 결제 전체가 실적에서 빠지는 카드는 할인액이 아닌 할인 대상 항목의 결제액을 보수적으로 뺍니다. 입력값이 항목별 합계라 실제 결제건별 인정액과 다를 수 있습니다. 카드사 약관에 따라 다르므로 카드 상세의 ‘할인·적립 결제건’ 표기를 함께 확인하세요."),
        ("월 한도가 확인되지 않은 카드는 어떻게 계산하나요?",
         "확인된 할인율만 적용하고, 월 한도는 항목별 가정 한도(관리비·공과금·통신 각 5천원, 대중교통·카페·편의점·구독·외식·배달 각 5천원, 온라인쇼핑·마트·백화점 각 1만원, 주유 1만원, 해외결제 3만원, 기타 1만원)를 적용합니다. 산출 근거에 ‘한도 가정’으로 표시되며, 카드사 통합 한도가 있는 항목은 묶어서 계산합니다."),
        ("숙박권처럼 가치가 달라지는 바우처는 어떻게 계산하나요?",
         "호텔 무료숙박권·마일리지 바우처는 ‘변동 가치(숙박권)’로 표시하고 보수적 기준값(10만~30만원)을 기본으로 넣습니다. 사용자가 실제 사용할 호텔·시기를 기준으로 예상 가치를 직접 수정하면 그 값으로 다시 계산합니다."),
        ("신규 발급 캐시백은 왜 따로 표시하나요?",
         "신규 발급 캐시백은 첫해 한 번만 받는 일회성 혜택입니다. 연간 유지 피킹률과 섞으면 2년차 이후 체감이 왜곡되므로, 1년차 피킹률에만 더하고 유지 피킹률에서는 제외합니다."),
        ("체크카드도 계산할 수 있나요?",
         "이 계산기는 신용카드만 다룹니다. 이달의 카드지도는 체크카드·선불카드를 수록하지 않으며, 카드 종류는 카드고릴라 상품 분류와 카드사 공식 안내로 확인합니다."),
    ]


def render(data: dict) -> str:
    cards = build_cards(data)
    results = {c["name"]: evaluate(c, EXAMPLE, True, eligible_transit=EXAMPLE["transit"]) for c in cards}
    results_no_voucher = {c["name"]: evaluate(c, EXAMPLE, False, eligible_transit=EXAMPLE["transit"]) for c in cards}

    mode_js = """
<script>
(function(){
  var m = document.getElementById('mpanel-manual');
  var t = document.getElementById('mpanel-top5');
  var b1 = document.getElementById('mtab-manual');
  var b2 = document.getElementById('mtab-top5');
  function sel(manual){
    if(m) m.hidden = !manual;
    if(t) t.hidden = manual;
    if(b1) b1.setAttribute('aria-selected', manual ? 'true' : 'false');
    if(b2) b2.setAttribute('aria-selected', manual ? 'false' : 'true');
  }
  if(b1) b1.addEventListener('click', function(){ sel(true); });
  if(b2) b2.addEventListener('click', function(){ sel(false); });
  sel(true);
})();
</script>
"""
    discovery_links = " · ".join(f'<a href="{esc(url)}">{esc(name)}</a>' for name, url in SOURCES)
    example_total = sum(EXAMPLE.values())
    manual_html = """
<div class="pick-modebar">
<div class="seg" role="tablist" aria-label="계산 방식">
<button type="button" role="tab" id="mtab-manual" aria-controls="mpanel-manual" aria-selected="true">🧮 내 카드 직접 계산</button>
<button type="button" role="tab" id="mtab-top5" aria-controls="mpanel-top5" aria-selected="false">🏆 소비패턴 TOP 5 추천</button>
</div></div>
<section class="topic-guide" id="mpanel-manual" role="tabpanel" aria-labelledby="mtab-manual"><h2>① 내 카드 직접 계산</h2>
<p>지금 쓰는 카드의 월 사용액·월 혜택·연회비·바우처·신규 캐시백·부가혜택을 직접 넣으면 피킹률이 바로 계산됩니다.</p>
<div class="pick-grid pick-grid--manual">
<label class="pick-field"><span>연간 총사용금액(원)</span><input type="text" inputmode="numeric" id="m-spend" value="TOTAL"></label>
<label class="pick-field"><span>연간 할인·적립 혜택(원)</span><input type="text" inputmode="numeric" id="m-benefit" value="360,000"></label>
<label class="pick-field"><span>연회비(원/년)</span><input type="text" inputmode="numeric" id="m-fee" value="120,000"></label>
<label class="pick-field"><span>연간 바우처 가치(원)</span><input type="text" inputmode="numeric" id="m-voucher" value="100,000"></label>
<label class="pick-field"><span>신규 캐시백(원, 1년차)</span><input type="text" inputmode="numeric" id="m-cashback" value="150,000"></label>
<label class="pick-field"><span>부가혜택·달성보너스(원/년)</span><input type="text" inputmode="numeric" id="m-bonus" value="0" placeholder="0"></label>
</div>
<div class="pick-result" id="m-result">
<div><span>월 순수 피킹률</span><b id="m-r1">MS1</b></div>
<div><span>유지 피킹률 (2년차 이후)</span><b id="m-r2">MS2</b></div>
<div><span>1년차 피킹률</span><b id="m-r3">MS3</b></div>
<div><span>월 체감 순혜택</span><b id="m-r4">MS4</b></div>
<div><span>연 순혜택</span><b id="m-r5">MS5</b></div>
<div><span>1년차 순혜택</span><b id="m-r6">MS6</b></div>
</div>
</section>
"""
    _m = manual(example_total * 12, 360000, 120000, 100000, 150000, 0)
    manual_html = (manual_html.replace("TOTAL", f"{example_total * 12:,}")
                   .replace("MS1", f"{_m['monthlyRate']:.2f}%").replace("MS2", f"{_m['maintainRate']:.2f}%")
                   .replace("MS3", f"{_m['firstYearRate']:.2f}%").replace("MS4", won(_m['monthlyNet']))
                   .replace("MS5", won(_m['annualNet'])).replace("MS6", won(_m['firstNet'])))

    manual_js = """
    var mIds = ['m-spend','m-benefit','m-fee','m-voucher','m-cashback','m-bonus'];
  function mNum(id){ var el = document.getElementById(id); return el ? num(el.value) : 0; }
  function mCalc(){
    var spend = mNum('m-spend'), benefit = mNum('m-benefit'), fee = mNum('m-fee');
    var voucher = mNum('m-voucher'), cash = mNum('m-cashback'), bonus = mNum('m-bonus');
    var annualNet = benefit + voucher + bonus - fee;
    var firstNet = annualNet + cash;
    document.getElementById('m-r1').textContent = (spend ? benefit / spend * 100 : 0).toFixed(2) + '%';
    document.getElementById('m-r2').textContent = (spend ? annualNet / spend * 100 : 0).toFixed(2) + '%';
    document.getElementById('m-r3').textContent = (spend ? firstNet / spend * 100 : 0).toFixed(2) + '%';
    document.getElementById('m-r4').textContent = fmt(annualNet / 12);
    document.getElementById('m-r5').textContent = fmt(annualNet);
    document.getElementById('m-r6').textContent = fmt(firstNet);
  }
  mIds.forEach(function(id){ var el = document.getElementById(id); if(el){ el.addEventListener('input', function(){ fmtInput(el); mCalc(); }); } });
  mCalc();
  var mTabs = { 'mtab-manual': document.getElementById('mpanel-manual'), 'mtab-top5': document.getElementById('mpanel-top5') };
  function selectMode(id){
    Object.keys(mTabs).forEach(function(k){
      var btn = document.getElementById(k), panel = mTabs[k];
      var on = k === id;
      if(btn) btn.setAttribute('aria-selected', on ? 'true' : 'false');
      if(panel) panel.hidden = !on;
    });
  }
  Object.keys(mTabs).forEach(function(k){
    var btn = document.getElementById(k);
    if(btn) btn.addEventListener('click', function(){ selectMode(k); });
  });
  selectMode('mtab-manual');
"""
    inputs = "".join(
        f'<label class="pick-field"><span>{esc(c["label"])}</span>'
        f'<input type="text" inputmode="numeric" autocomplete="off" data-cat="{c["key"]}" value="" placeholder="0">'
        f'<small>{esc(c["hint"])}</small></label>'
        for c in CATEGORIES
    )
    qualified_inputs = "".join(
        f'<label class="pick-field"><span>{esc(label)}</span><input data-qualified="{esc(key)}" type="text" inputmode="numeric" autocomplete="off" placeholder="0"><small>{esc(hint)}</small></label>'
        for key, (label, _, hint) in QUALIFIED_FIELDS.items())
    category_labels = {c["key"]: c["label"] for c in CATEGORIES}
    def tx_field(g, ordered=False):
        date = "일자:금액으로 입력(예: 5:12000 11:18000)" if g.get("daily") else "금액을 띄어쓰기로 구분(예: 12000 18000)"
        if ordered:
            date = "일자.당일 결제순번:금액 (예: 5.1:12000 5.2:18000)"
        scope = ("이미 위 총소비에 포함한 할인 대상 NH pay 거래" if g.get("overlaysPrincipal")
                 else f'{category_labels[g["category"]]}에 포함된 거래만')
        return (f'<label class="pick-field"><span>{esc(g["label"])}</span>'
                f'<input type="text" data-tx-group="{esc(g["key"])}" autocomplete="off" placeholder="{esc(date)}">'
                f'<small>{esc(scope)} · {esc(date)}</small></label>')
    def tx_extra(rule):
        f = rule.get("extraField")
        return '' if not f else (f'<label class="pick-field"><span>{esc(f["label"])}</span>'
            f'<input type="text" inputmode="numeric" data-tx-extra="{esc(f["key"])}" autocomplete="off" placeholder="{esc(f.get("placeholder", f'{f.get("min",0):,}~{f["max"]:,}'))}"></label>')
    def tx_prior(rule):
        if rule.get("noPriorInput"):
            return ""
        period = "당월" if rule.get("thresholdIsCurrent") else "전월"
        hint = "금액 또는 발급유예" if rule.get("gracePrior") else f"{period} 실제 인정 금액"
        grace_hint = "발급월 또는 다음 달: 발급유예, 전월 인정액도 적용하려면 예: 발급유예 750000" if rule.get("graceActualPrior") else "발급 당월 또는 다음 달이면 발급유예라고 입력하세요."
        numeric = "" if rule.get("gracePrior") else ' inputmode="numeric"'
        return (f'<label class="pick-field"><span>이 카드의 {period} 인정액(원)</span>'
                f'<input type="text"{numeric} data-tx-previous autocomplete="off" placeholder="{hint}">'
                + (f'<small>{grace_hint}</small>' if rule.get("gracePrior") else "") + "</label>")
    tx_panels = "".join(
        f'<details class="pick-more" id="detail-{esc(c["txRule"]["id"])}" data-tx-card="{esc(c["txRule"]["id"])}">'
        f'<summary>{esc(c["name"])} 거래 상세</summary><p class="pick-note">{esc(c["txRule"]["notes"])}</p>'
        '<div class="pick-grid">'
        + tx_prior(c["txRule"]) + tx_extra(c["txRule"]) + "".join(tx_field(g, c["txRule"].get("orderedBenefit")) for g in c["txRule"]["groups"]) + '</div></details>'
        for c in cards if c.get("txRule")
    )
    variable_cards = [c for c in cards if c["voucherVariable"]]
    _unused_voucher_inputs = "".join(
        f'<label class="pick-field pick-field--voucher"><span>{esc(c["name"])}</span>'
        f'<input type="text" inputmode="numeric" autocomplete="off" data-voucher-card="{esc(c["name"])}" value="{c["voucherConservative"]:,}">'
        f'<small>{esc(c["voucherNote"] or "변동 가치")}</small></label>'
        for c in variable_cards
    )
    rules_json = json.dumps({
        "cards": cards, "categories": CATEGORIES, "defaults": DEFAULT_SCENARIO, "preset": PRESET,
        "mileValue": MILE_VALUE, "fuelPrice": FUEL_PRICE,
    }, ensure_ascii=False, separators=(",", ":"))

    graph = [
        {
            "@type": "WebApplication", "@id": f"{URL}#app", "name": "신용카드 피킹률 계산기",
            "url": URL, "applicationCategory": "FinanceApplication", "operatingSystem": "Web",
            "inLanguage": "ko-KR",
            "description": "월 소비 항목을 입력하면 전월실적 포함·제외와 할인·적립 결제의 실적 인정을 반영해 신용카드 실질 피킹률과 연간 순혜택 순위를 계산합니다.",
            "offers": {"@type": "Offer", "price": "0", "priceCurrency": "KRW"}, "isAccessibleForFree": True,
            "publisher": {"@type": "Organization", "name": "쓸모있는 모음.zip", "url": f"{SITE}/"},
        },
        {
            "@type": "BreadcrumbList", "@id": f"{URL}#breadcrumb",
            "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": "쓸모있는 모음.zip", "item": f"{SITE}/"},
                {"@type": "ListItem", "position": 2, "name": "이달의 카드지도", "item": f"{SITE}/card/"},
                {"@type": "ListItem", "position": 3, "name": "신용카드 피킹률 계산기", "item": URL},
            ],
        },
        {
            "@type": "FAQPage", "@id": f"{URL}#faq",
            "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in faq()],
        },
    ]
    faq_html = "".join(f'<details class="faq-item"><summary>{esc(q)}</summary><p>{esc(a)}</p></details>' for q, a in faq())
    total = sum(EXAMPLE.values())

    page = f"""<!doctype html>
<html lang="ko"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta name="theme-color" content="#b45309">
<title>신용카드 피킹률 계산기 | 내 소비로 실질 혜택 TOP 5 | 이달의 카드지도</title>
<meta name="description" content="월 소비 항목을 입력하면 전월실적 포함·제외와 할인·적립 결제의 실적 인정까지 반영해 신용카드 피킹률과 연간 순혜택 상위 5장을 계산합니다. 바우처·숙박권 가치 조정, 첫해 캐시백 분리 표시.">
<link rel="canonical" href="{URL}">
<meta property="og:type" content="website">
<meta property="og:locale" content="ko_KR">
<meta property="og:site_name" content="쓸모있는 모음.zip">
<meta property="og:title" content="신용카드 피킹률 계산기 | 내 소비로 실질 혜택 TOP 5">
<meta property="og:description" content="전월실적 포함·제외와 할인·적립 결제의 실적 인정까지 반영한 신용카드 실질 피킹률 계산기. 바우처·숙박권 가치와 신규 캐시백을 분리해 계산합니다.">
<meta property="og:url" content="{URL}">
<meta property="og:image" content="https://dailyfoodfighter.com/card/og-card.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="/air/assets/milemap-app.css?v=22">
<link rel="stylesheet" href="/card/assets/card-topics.css?v={CSS_VERSION}">
<script type="application/ld+json">{json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, separators=(",", ":"))}</script>
</head>
<body><main class="card-main">
<a class="dff-home-back" href="/card/">← 이달의 카드지도</a>
<header class="air-hero"><p class="air-hero__eyebrow">DAILY CARDS · 피킹률 계산기</p>
<h1>신용카드 피킹률 계산기 — 내 소비로 TOP 5</h1>
<p>전월실적 포함·제외와 할인·적립 결제의 실적 인정, 카드사 조건을 확인한 월 할인·적립액을 총사용액으로 나눠 피킹률 상위 카드 5장을 보여줍니다. 연회비·바우처·캐시백은 별도로 표시합니다.</p>
<p class="air-hero__meta"><span>비공식 계산 도구</span><span>{esc(data["confirmDateText"])}</span><span>신용카드만 · 체크카드 제외</span></p></header>

{manual_html}
<div id="mpanel-top5" role="tabpanel" aria-labelledby="mtab-top5" hidden>
<section class="topic-guide"><h2>계산 기준</h2><p>전월실적 포함·제외와 할인 결제건 인정을 반영한 <strong>월 순수 결제 피킹률</strong>(월 할인·적립 ÷ 월 사용액)로 추천합니다. TOP5는 현재 반영된 혜택으로만 계산해요. ‘기본 혜택 기준’인 카드는 지정 가맹점이나 추가 적립이 더해지면 순위가 달라질 수 있습니다. 연회비·바우처·캐시백은 순위에 합산하지 않습니다. 전월실적과 할인액은 월 소비 합계로 추정합니다. 가맹점·결제수단·건별 조건이 필요한 카드는 거래 상세를 입력하면 계산합니다. 같은 거래는 월 소비 항목 한 곳에만 넣으세요. 상품권·충전·무이자할부 등은 일반결제에 섞지 마세요.</p></section>

<section class="topic-guide"><h2>공식</h2><p>월 순수 결제 피킹률 = 월 할인·적립 ÷ 월 총사용액 × 100 · 유지 피킹률 = (연 혜택 + 연 바우처 − 연회비) ÷ 연 사용액 × 100 · 1년차 = 유지 + 신규 캐시백.</p></section>

<section class="topic-guide"><h2>내 소비 입력</h2>
<form class="pick-form" id="pick-form" onsubmit="return false">
<div class="pick-grid">{inputs}</div>
<details class="pick-more"><summary>실적·교통 상세 입력(선택)</summary><div class="pick-grid">{qualified_inputs}
<label class="pick-field"><span>전월 인정액(원)</span><input id="pick-prior" type="text" inputmode="numeric" autocomplete="off" placeholder="빈칸이면 이번 달로 추정"><small>공통 시뮬레이션 값입니다. 카드별 실제 인정 기준은 다릅니다.</small></label>
<label class="pick-field"><span>할인·적립 대상 교통비(원)</span><input id="pick-eligible-transit" type="text" inputmode="numeric" autocomplete="off" placeholder="0"><small>전체 교통비에 포함된 금액 중 시외·고속버스나 교통카드 충전 등을 뺀 대상액입니다. 일부 카드에서만 씁니다.</small></label>
</div></details>
<details class="pick-more"><summary>카드별 거래 상세 입력(선택)</summary>{tx_panels}</details>
<div class="pick-actions">
<button type="button" id="pick-calc" class="pick-btn">계산하기</button>
<button type="button" id="pick-preset" class="pick-btn pick-btn--ghost">예시 소비 채우기</button>
<span class="pick-total" id="pick-total">월 총사용액 {won(total)}</span>
</div>
<p class="pick-note">입력값은 서버로 보내지 않고 브라우저에서만 계산합니다. 빈칸·0원·음수는 0원으로 처리합니다. 처음에는 모든 항목이 비어 있으니, ‘예시 소비 채우기’로 한 번에 채우거나 쓰는 항목만 입력하세요.</p>
</form>

<div id="pick-live" class="pick-live" hidden></div></section>

<section class="topic-guide"><div id="pick-static"><h2>기본 시나리오 결과 — 카드별 통합 장표 TOP 5</h2>
<p>아래는 예시 소비(월 {won(total)}, 교통비는 대상 결제로 가정, 바우처는 연간 혜택에만 포함)로 계산한 <strong>카드 1장당 1장의 통합 장표</strong>입니다. 피킹률·연회비·월 혜택·연 혜택·전월실적/인정액·바우처·숙박권·포인트 안내·장단점·유의사항을 한 블록에 모았습니다. 자바스크립트 없이도 같은 결과를 볼 수 있습니다.</p>
{sheets(cards, results, 5)}
</div>
<details class="pick-more" id="pick-catalog"><summary>전체 {len(cards)}장 예시 계산 결과 보기</summary>
<h3>전체 {len(cards)}장 · 유지 피킹률 순</h3>
{table(cards, results, True, None)}
<p class="pick-note">후보 기준: {discovery_links}. 기존 45장과 카드고릴라 월간 TOP100을 합쳐 중복을 빼고, 카드사 공식 조건을 대조합니다. 단순 입력에서 계산하는 카드 {sum(not c.get("reviewOnly") and not c.get("txRule") for c in cards)}장, 거래 상세 입력으로 계산하는 카드 {sum(bool(c.get("txRule")) for c in cards)}장입니다. TOP5에는 입력한 소비에서 계산 가능한 공식 확인 혜택만 반영합니다.</p>
<p class="pick-note">일반 결제 공통 혜택이 없는 카드는 목록에 표시하되, 미구현 지정 혜택을 0원으로 간주해 순위를 매기지 않습니다. 포인트 비교가와 세부 입력 조건은 카드별 안내를 확인하세요.</p>
</details></section>



<section class="topic-guide" aria-labelledby="faq-h"><h2 id="faq-h">자주 묻는 질문</h2><div class="faq-list">{faq_html}</div></section>

<section class="topic-guide"><h2>관련 페이지</h2>
<nav class="src-list" aria-label="관련 카드 비교 페이지">
<a href="/card/">이달의 카드지도 전체</a>
<a href="/card/performance/">전월실적 포함·제외 비교</a>
<a href="/card/benefits/">신용카드 혜택 비교 45장</a>
<a href="/card/cashback/">신규 발급 캐시백 비교</a>
<a href="/card/premium/">프리미엄 카드</a>
<a href="/card/hotel/">호텔 카드</a>
</nav></section>
</div>

<div class="dff-share" data-dff-share="내 소비로 계산한 피킹률, 공유해 보세요" data-dff-share-note="링크를 복사해 카카오톡·단톡방에 붙여넣으면 같은 계산기가 열립니다."></div>
<script src="/assets/dff-share.js" defer></script>

<footer class="card-foot">정보 제공 목적의 비공식 계산 도구입니다. 카드 발급·결제를 대행하지 않습니다. 계산 가정(마일 1마일=15원, 주유 1,700원/L, 한도 미확인 시 카테고리 기본 한도, 숙박권 보수적 기준)은 화면에 표시했으며, 실제 혜택은 카드사 공식 약관이 기준입니다. <a href="/card/">카드지도 홈</a> · <a href="/editorial-policy/">검증 기준</a></footer>
</main>
<script src="/card/assets/picking.js?v=4" defer></script>
</body></html>
"""
    return page


BENEFIT_LABELS = {
    "legacy_estimate": "기존 추정",
    "verified_base": "기본 혜택 기준",
    "verified_conditional": "공식 조건 기반",
    "verified_no_base": "공통 기본 혜택 없음 · 지정 혜택 보강 예정",
}

def benefit_label(card):
    return BENEFIT_LABELS.get(card.get("benefitStatus"), "검증 중")

def release_blockers(cards, phase):
    blockers = []
    for c in cards:
        status = c.get("benefitStatus")
        if status in {"verified_base", "verified_conditional", "verified_no_base"}:
            if not c.get("verifiedOn") or not (c.get("detailUrl") or "").startswith("https://") or "card-gorilla.com" in c["detailUrl"]:
                blockers.append((c["name"], "공식 출처 없음"))
            elif status == "verified_no_base" and (phase == "full" or not c.get("reviewOnly") or not c.get("officialNote")):
                blockers.append((c["name"], "지정 혜택 또는 공식 근거 미반영"))
            else:
                continue
        else:
            blockers.append((c["name"], "기본 혜택 공식 검증 미완료"))
    return blockers


def main() -> int:
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--release-check", action="store_true", help="Check full publication prerequisites without writing")
    parser.add_argument("--base-release-check", action="store_true", help="Check Stage 1 prerequisites without writing")
    args = parser.parse_args()
    data = card_data.load()
    if args.release_check or args.base_release_check:
        phase = "full" if args.release_check else "base"
        unresolved = release_blockers(build_cards(data), phase)
        if unresolved:
            print(f"NOT READY ({phase}): {len(unresolved)} blockers", file=sys.stderr)
            for name, reason in unresolved:
                print(f"- {name}: {reason}", file=sys.stderr)
            return 1
        print(f"All {phase} records cleared the official-source gate; scenario and browser QA are still required.")
        return 0
    page = render(data)
    out = ROOT / "card" / "picking" / "index.html"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(page, encoding="utf-8")
    payload = {
        "confirmDate": card_data.CONFIRM,
        "categories": CATEGORIES,
        "qualifiedFields": {k: list(v[1]) for k, v in QUALIFIED_FIELDS.items()},
        "defaults": DEFAULT_SCENARIO,
        "preset": PRESET,
        "cards": build_cards(data),
        "discoverySources": [{"name": name, "url": url} for name, url in SOURCES],
        "discovery": {
            "gorilla": {"month": GORILLA_SNAPSHOT,
                        "url": "https://www.card-gorilla.com/chart/top100?date=2026-11-01&term=monthly",
                        "productIdsByRank": GORILLA_PRODUCT_IDS},
            "banksaladBenefitsTop10": BANKSALAD_BENEFITS_TOP10,
            "banksaladNoMinimumEditorial": BANKSALAD_NO_MINIMUM,
            "ajeongdangEditorial": AJEONGDANG_EDITORIAL,
        },
        "note": "1차 기본판입니다. 카드사 확인 기본 혜택과 이미 검증된 조건부 계산을 반영했습니다. 추가 혜택·환산 가정·상세 입력은 카드별로 표시합니다.",
    }
    (ROOT / "card" / "picking" / "picking-data.json").write_text(
        json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("wrote", out.relative_to(ROOT), len(page), "bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
