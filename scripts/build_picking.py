"""이달의 카드지도 — 내 소비 피킹률 계산기(/card/picking/) 생성기.

정적 HTML에 기본 시나리오 결과를 넣고(JS 없이도 보임), 같은 규칙을 브라우저에 넘겨
입력값을 바꾸면 다시 계산한다.

계산(연간 기준)
- 월 순수 결제 피킹률 = 월 할인·적립 ÷ 월 총사용액 × 100
- 연간 유지 피킹률 = (월 할인·적립×12 + 연 바우처 − 연회비) ÷ (월 총사용액×12) × 100
- 첫해 총 피킹률 = (월 할인·적립×12 + 연 바우처 + 신규 캐시백 − 연회비) ÷ (월 총사용액×12) × 100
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

ROOT = card_data.ROOT
SITE = card_data.SITE
URL = f"{SITE}/card/picking/"
CSS_VERSION = "3"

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


def build_cards(data: dict) -> list[dict]:
    out = []
    for c in data["cards"]:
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
            "cashback": rule.get("cashback", 0),
            "cashbackNote": rule.get("cashbackNote", ""),
        })
    return out


HIGH_SPEND = 1500000   # 월 총사용액 기준(숙박권 기본값 적용 하한)
HIGH_OVERSEAS = 300000 # 월 해외결제 기준


def voucher_default(card: dict, spends: dict) -> tuple[int, str]:
    """바우처 기본값과 산출 근거. 사용자가 입력하면 그 값이 우선한다."""
    if card["voucherVariable"]:
        total = sum(max(0, v or 0) for v in spends.values())
        overseas = max(0, spends.get("overseas", 0) or 0)
        if total >= HIGH_SPEND or overseas >= HIGH_OVERSEAS:
            return card["voucherConservative"], f"숙박권 보수 기준 {card['voucherConservative']:,}원(고액·해외 소비 기준) · 수정 가능"
        return 0, "숙박권 변동 가치 — 소액 생활비 기준 0원(고액·해외 소비 시 자동 반영) · 수정 가능"
    if card["voucherFixed"]:
        return card["voucherFixed"], f"정액 바우처 {card['voucherFixed']:,}원(공식 기준) · 수정 가능"
    return 0, "바우처 없음"


def voucher_of(card: dict, overrides: dict | None = None, spends: dict | None = None) -> int:
    if overrides and card["name"] in overrides:
        return max(0, overrides[card["name"]])
    val, _ = voucher_default(card, spends or {})
    return val


def evaluate(card: dict, spends: dict, include_voucher: bool, overrides: dict | None = None,
             cashback_overrides: dict | None = None) -> dict:
    # 음수·None 입력 방어: 0원으로 처리
    spends = {k: max(0.0, float(v or 0)) for k, v in spends.items()}
    monthly = 0.0
    rows = []
    groups = {}
    for cat in CATEGORIES:
        k = cat["key"]
        spend = spends.get(k, 0)
        r = card["cats"].get(k)
        if not r or spend <= 0:
            continue
        cap = r["cap"] if r["cap"] is not None else r["assumedCap"]
        gain = min(spend * r["rate"] / 100, cap)
        row = {"key": k, "label": cat["label"], "spend": spend, "rate": r["rate"], "cap": cap,
               "capAssumed": r["cap"] is None, "gain": gain, "basis": r["basis"], "group": r.get("group")}
        rows.append(row)
        if r.get("group"):
            g = groups.setdefault(r["group"], {"gain": 0.0, "cap": cap, "keys": []})
            g["gain"] += gain
            g["cap"] = min(g["cap"], cap)
            g["keys"].append(k)
        else:
            monthly += gain
    for g in groups.values():
        monthly += min(g["gain"], g["cap"])
        for row in rows:
            if row["key"] in g["keys"]:
                row["groupCapped"] = g["gain"] > g["cap"]
    total_spend = sum(spends.values())
    excluded_sum = sum(spends.get(k, 0) for k in card["perfExcluded"])
    counted = total_spend - excluded_sum
    discount_deduction = 0.0
    if card["discountCounts"] is False:
        discount_deduction = monthly
        counted -= monthly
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
        "monthly": monthly_met, "monthlyRaw": monthly, "rows": rows,
        "counted": counted, "excludedSum": excluded_sum, "discountDeduction": discount_deduction,
        "met": met, "fee": fee, "voucher": voucher, "voucherVariable": card["voucherVariable"], "voucherBasis": voucher_basis,
        "cashback": cashback, "annualNet": annual_net, "firstYearNet": first_year_net,
        "monthlyNet": annual_net / 12,
        "monthlyRate": (monthly_met / total_spend * 100) if total_spend else 0,
        "maintainRate": (annual_net / spend_year * 100) if spend_year else 0,
        "firstYearRate": (first_year_net / spend_year * 100) if spend_year else 0,
        "total": total_spend,
    }


def manual(year_spend, year_benefit, fee, voucher, cashback):
    """연 단위 직접 계산. year_spend=연간 총사용액, year_benefit=연간 할인·적립 혜택."""
    year_spend = max(0.0, float(year_spend or 0)); year_benefit = max(0.0, float(year_benefit or 0))
    fee = max(0.0, float(fee or 0)); voucher = max(0.0, float(voucher or 0)); cashback = max(0.0, float(cashback or 0))
    annual_net = year_benefit + voucher - fee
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


def report(cards: list[dict], results: dict, include_voucher: bool, top: int = 5) -> str:
    ranked = sorted(cards, key=lambda c: (-results[c["name"]]["maintainRate"], -results[c["name"]]["monthly"]))[:top]
    head = ('<div class="pick-report__head"><span>순위</span><span>카드</span><span>전월실적</span>'
            '<span>월 혜택</span><span>바우처·연회비·캐시백</span><span>피킹률</span><span>순혜택</span></div>')
    rows = []
    for i, c in enumerate(ranked, 1):
        r = results[c["name"]]
        vtxt = (("변동 " if r["voucherVariable"] else "") + short_won(r["voucher"])) if r["voucher"] else ("미확인" if c["voucherNote"] else "0원")
        rows.append(
            f'<article class="pick-row{" pick-row--miss" if not r["met"] else ""}">'
            f'<div class="pick-row__rank">{i}</div>'
            f'<div class="pick-row__card"><strong>{esc(c["name"])}</strong><span>{esc(c["issuer"])}</span></div>'
            f'<div class="pick-row__cell"><span class="k">전월실적</span><span class="v">{esc(c["preMonthText"])} 기준 · 인정 {short_won(r["counted"])} '
            f'<b class="{"ok" if r["met"] else "ng"}">{"충족" if r["met"] else "미달"}</b></span></div>'
            f'<div class="pick-row__cell"><span class="k">월 혜택</span><span class="v"><b>{short_won(r["monthly"])}</b></span></div>'
            f'<div class="pick-row__cell"><span class="k">바우처·연회비·캐시백</span><span class="v">{esc(vtxt)} · {short_won(r["fee"])} · {short_won(r["cashback"]) if r["cashback"] else "—"}</span></div>'
            f'<div class="pick-row__cell"><span class="k">피킹률</span><span class="v">유지 <b>{r["maintainRate"]:.2f}%</b><br>1년차 {r["firstYearRate"]:.2f}%</span></div>'
            f'<div class="pick-row__cell"><span class="k">순혜택</span><span class="v">월 {short_won(r["monthlyNet"])}<br>연 <b>{short_won(r["annualNet"])}</b></span></div>'
            "</article>"
        )
    cap = f'예시 소비 월 {short_won(sum(EXAMPLE.values()))} · 바우처 {"포함" if include_voucher else "미포함"} · {card_data.CONFIRM}'
    return f'<div class="pick-report" role="table" aria-label="피킹률 TOP {top} 비교 장표"><p class="pick-report__cap">{cap}</p>{head}{"".join(rows)}</div>'


def table(cards: list[dict], results: dict, include_voucher: bool, limit: int | None = None) -> str:
    ranked = sorted(cards, key=lambda c: (-results[c["name"]]["maintainRate"], -results[c["name"]]["monthly"]))
    if limit:
        ranked = ranked[:limit]
    rows = []
    for i, c in enumerate(ranked, 1):
        r = results[c["name"]]
        badge = "" if r["met"] else '<span class="pick-badge pick-badge--warn">실적 미달</span>'
        if r["voucher"]:
            vtxt = ("변동 " if r["voucherVariable"] else "") + won(r["voucher"])
        elif c["voucherNote"]:
            vtxt = "미확인"
        else:
            vtxt = "0원"
        rows.append(
            f'<tr data-card="{esc(c["name"])}">'
            f'<td data-label="순위" class="cmp-rank">{i}</td>'
            f'<td data-label="카드"><strong>{esc(c["name"])}</strong><span class="cmp-issuer">{esc(c["issuer"])}</span>{badge}</td>'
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
        '<thead><tr><th scope="col">순위</th><th scope="col">카드</th><th scope="col">월 혜택</th>'
        '<th scope="col">월 순수 피킹률</th><th scope="col">유지 피킹률</th><th scope="col">월 체감 순혜택</th>'
        '<th scope="col">연 순혜택</th><th scope="col">1년차 피킹률</th><th scope="col">1년차 순혜택</th>'
        '<th scope="col">연회비</th><th scope="col">바우처</th><th scope="col">신규 캐시백</th></tr></thead>'
        f'<tbody>{"".join(rows)}</tbody></table></div>'
    )


def evidence(cards: list[dict], results: dict, top: int = 5) -> str:
    ranked = sorted(cards, key=lambda c: -results[c["name"]]["maintainRate"])[:top]
    blocks = []
    for i, c in enumerate(ranked, 1):
        r = results[c["name"]]
        gain_rows = "".join(
            f'<li>{esc(x["label"])} {won(x["spend"])} × {x["rate"]:g}% = {won(x["gain"])}'
            + (f' <span class="pick-note">(월 한도 {won(x["cap"])} 가정)</span>' if x["capAssumed"] else f' <span class="pick-note">(월 한도 {won(x["cap"])} 확인)</span>')
            + f' <span class="pick-note">— {esc(x["basis"])}</span></li>'
            for x in r["rows"] if x["gain"] > 0
        ) or "<li>이 조건에서 확인된 할인·적립 항목이 없습니다.</li>"
        excluded = ", ".join(esc(dict((k["key"], k["label"]) for k in CATEGORIES).get(k, k)) for k in c["perfExcluded"]) or "없음"
        disc = f" · 할인 결제건 {won(r['discountDeduction'])} 실적 제외" if r["discountDeduction"] else ""
        vlabel = ("변동 가치(숙박권 등) " if r["voucherVariable"] else "정액 ") + won(r["voucher"]) if r["voucher"] else ("바우처 금액 미확인" if c["voucherNote"] else "바우처 없음")
        blocks.append(
            f'<article class="cmp-card"><h3><span class="cmp-rank">{i}</span> {esc(c["name"])}'
            f'<span class="cmp-issuer">{esc(c["issuer"])}</span></h3>'
            '<dl class="pick-facts">'
            f'<div><dt>전월실적</dt><dd>기준 {esc(c["preMonthText"])} · 실적 인정 {won(r["counted"])}'
            f'{" (" + f"제외 {excluded}" + disc + ")" if (c["perfExcluded"] or r["discountDeduction"]) else ""}'
            f' → <b>{"충족" if r["met"] else "미달"}</b></dd></div>'
            f'<div><dt>이때 받는 혜택</dt><dd>월 할인·적립 {won(r["monthly"])}<ul class="pick-evidence">{gain_rows}</ul></dd></div>'
            f'<div><dt>연 단위</dt><dd>연 바우처 {esc(vlabel)} · 연회비 {won(r["fee"]) if r["fee"] else "없음"} · '
            f'신규 캐시백 {won(r["cashback"]) if r["cashback"] else "해당 없음(1년차 전용)"}</dd></div>'
            f'<div><dt>피킹률</dt><dd>유지 {r["maintainRate"]:.2f}% · 1년차 {r["firstYearRate"]:.2f}% · '
            f'월 순수 {r["monthlyRate"]:.2f}%</dd></div>'
            f'<div><dt>순혜택</dt><dd>월 체감 {won(r["monthlyNet"])} · 연 {won(r["annualNet"])} · '
            f'1년차 {won(r["firstYearNet"])}</dd></div>'
            "</dl></article>"
        )
    return "".join(blocks)


def details5(cards: list[dict], results: dict, top: int = 5) -> str:
    ranked = sorted(cards, key=lambda c: -results[c["name"]]["maintainRate"])[:top]
    label = {c["key"]: c["label"] for c in CATEGORIES}
    blocks = []
    for i, c in enumerate(ranked, 1):
        r = results[c["name"]]
        pros = "".join(f"<li>{esc(b)}</li>" for b in c["benefits"]) or "<li>확인된 핵심 혜택 문구가 없습니다.</li>"
        outs = c["perfOut"][0] if c["perfOut"] else "카드사 상품설명서 확인 필요"
        disc = {"in": "실적 포함 — 할인받은 결제도 승인금액 기준으로 실적에 잡힙니다.",
                "out": "실적 제외 — 할인받은 이용금액 전체가 전월실적에서 빠집니다.",
                "none": "실적 조건이 없는 카드입니다."}.get(
                    "none" if c["preMonth"] == 0 else ("out" if r["discountDeduction"] else "in"), "확인 필요")
        caps = ", ".join(f"{label[k]} {won(v['cap'] if v['cap'] is not None else v['assumedCap'])}" + ("(가정)" if v["cap"] is None else "") for k, v in c["cats"].items()) or "확인된 월 한도 없음"
        vcond = c["voucherNote"] or "바우처 없음"
        cash = c["cashbackNote"] or "진행 중인 신규 발급 캐시백 없음(2026-12-02 확인)"
        blocks.append(
            f'<article class="pick-detail" data-card="{esc(c["name"])}"><h3><span class="cmp-rank">{i}</span> {esc(c["name"])}'
            f'<span class="cmp-issuer">{esc(c["issuer"])}</span>'
            f'<span class="pick-detail__rate">유지 {r["maintainRate"]:.2f}% · 1년차 {r["firstYearRate"]:.2f}%</span></h3>'
            f'<div class="pick-detail__inputs"><label>바우처 가치(원/년) <input type="text" inputmode="numeric" data-voucher-card="{esc(c["name"])}" value="" placeholder="{r["voucher"]:,}"></label>'
            f'<label>신규 캐시백(원, 1년차) <input type="text" inputmode="numeric" data-cashback-card="{esc(c["name"])}" value="" placeholder="{r["cashback"]:,}"></label>'
            f'<span class="pick-detail__net">연 순혜택 {won(r["annualNet"])} · 1년차 {won(r["firstYearNet"])}</span></div>'
            '<div class="pick-detail__cols">'
            f'<div class="pick-detail__pros"><h4>핵심 강점</h4><ul>{pros}</ul></div>'
            '<div class="pick-detail__cons"><h4>유의사항</h4><ul>'
            f'<li><b>전월실적 제외</b> — {esc(outs)}</li>'
            f'<li><b>할인·적립 결제건</b> — {esc(disc)}</li>'
            f'<li><b>월 할인·적립 한도</b> — {esc(caps)}</li>'
            f'<li><b>바우처·숙박권</b> — {esc(vcond)}</li>'
            f'<li><b>1년차 캐시백</b> — {esc(cash)}</li>'
            "</ul></div></div></article>"
        )
    return "".join(blocks)


def type_leaders(cards: list[dict], results: dict) -> str:
    labels = {"mileage": "마일리지", "hotel": "호텔", "travel": "여행·해외", "fuel": "주유", "shopping": "쇼핑",
              "simple": "무실적·간편결제", "transit": "교통·카페", "premium": "프리미엄", "utility": "공과금·관리비"}
    rows = []
    for t, label in labels.items():
        group = [c for c in cards if c["type"] == t]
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
         "카드별로 할인받은 결제가 실적에 포함되는지 구분해 두었습니다. 실적에서 빠지는 카드는 계산된 할인액만큼 실적 인정액을 줄이고, 그 결과로 실적 충족 여부를 다시 판정합니다. 카드사 약관에 따라 다르므로 카드 상세의 ‘할인·적립 결제건’ 표기를 함께 확인하세요."),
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
    results = {c["name"]: evaluate(c, EXAMPLE, True) for c in cards}
    results_no_voucher = {c["name"]: evaluate(c, EXAMPLE, False) for c in cards}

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
    example_total = sum(EXAMPLE.values())
    manual_html = """
<div class="pick-modebar">
<div class="seg" role="tablist" aria-label="계산 방식">
<button type="button" role="tab" id="mtab-manual" aria-controls="mpanel-manual" aria-selected="true">내 카드 직접 계산</button>
<button type="button" role="tab" id="mtab-top5" aria-controls="mpanel-top5" aria-selected="false">소비패턴 TOP 5 추천</button>
</div></div>
<section class="topic-guide" id="mpanel-manual" role="tabpanel" aria-labelledby="mtab-manual"><h2>① 내 카드 직접 계산</h2>
<p>지금 쓰는 카드의 월 사용액·월 혜택·연회비·바우처·신규 캐시백을 직접 넣으면 피킹률이 바로 계산됩니다.</p>
<div class="pick-grid pick-grid--manual">
<label class="pick-field"><span>연간 총사용액(원)</span><input type="text" inputmode="numeric" id="m-spend" value="TOTAL"></label>
<label class="pick-field"><span>연간 할인·적립 혜택(원)</span><input type="text" inputmode="numeric" id="m-benefit" value="360,000"></label>
<label class="pick-field"><span>연회비(원/년)</span><input type="text" inputmode="numeric" id="m-fee" value="120,000"></label>
<label class="pick-field"><span>연간 바우처 가치(원)</span><input type="text" inputmode="numeric" id="m-voucher" value="100,000"></label>
<label class="pick-field"><span>신규 캐시백(원, 1년차)</span><input type="text" inputmode="numeric" id="m-cashback" value="150,000"></label>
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
    _m = manual(example_total * 12, 360000, 120000, 100000, 150000)
    manual_html = (manual_html.replace("TOTAL", f"{example_total:,}")
                   .replace("MS1", f"{_m['monthlyRate']:.2f}%").replace("MS2", f"{_m['maintainRate']:.2f}%")
                   .replace("MS3", f"{_m['firstYearRate']:.2f}%").replace("MS4", won(_m['monthlyNet']))
                   .replace("MS5", won(_m['annualNet'])).replace("MS6", won(_m['firstNet'])))

    manual_js = """
  var mIds = ['m-spend','m-benefit','m-fee','m-voucher','m-cashback'];
  function mNum(id){ var el = document.getElementById(id); return el ? num(el.value) : 0; }
  function mCalc(){
    var spend = mNum('m-spend'), benefit = mNum('m-benefit'), fee = mNum('m-fee');
    var voucher = mNum('m-voucher'), cash = mNum('m-cashback');
    var annualNet = benefit + voucher - fee;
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
    faq_html = "".join(f'<div class="faq-item"><h3>Q. {esc(q)}</h3><p>{esc(a)}</p></div>' for q, a in faq())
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
<p>전월실적 포함·제외와 할인·적립 결제의 실적 인정, 바우처·숙박권 가치, 1년차 캐시백까지 반영해 연간 순혜택이 큰 신용카드 5장을 계산합니다.</p>
<p class="air-hero__meta"><span>비공식 계산 도구</span><span>{esc(data["confirmDateText"])}</span><span>신용카드만 · 체크카드 제외</span><a href="/editorial-policy/">검증 기준</a></p></header>

{manual_html}
<div id="mpanel-top5" role="tabpanel" aria-labelledby="mtab-top5" hidden>
<section class="topic-guide"><h2>이 계산기가 다른 점</h2>
<ul>
<li><strong>전월실적을 결제 항목별로 판정</strong> — 카드마다 실적에서 빠지는 항목(관리비·세금·교통 등)이 달라, 입력한 소비에서 그 항목을 빼고 실적 충족 여부를 계산합니다.</li>
<li><strong>할인·적립 결제건 인정 여부 반영</strong> — 할인받은 결제가 실적에서 빠지는 카드는 그만큼 실적 인정액을 줄이고, 그 결과로 실적을 다시 판정합니다.</li>
<li><strong>연 단위 비용·혜택</strong> — 연회비·바우처·신규 캐시백은 연간 합산으로 넣고, 월 순수 결제 효율은 따로 표시합니다.</li>
<li><strong>변동 가치 바우처 조정</strong> — 호텔 숙박권처럼 가치가 달라지는 혜택은 보수적 기준값을 기본으로 두고, 사용자가 예상 가치를 직접 바꿀 수 있습니다.</li>
<li><strong>첫해와 2년차 분리</strong> — 신규 발급 캐시백은 1년차 피킹률에만 더해, 유지 피킹률과 섞이지 않게 병기합니다.</li>
</ul></section>

<section class="topic-guide"><h2>피킹률 계산 공식</h2>
<ul class="pick-formula">
<li><strong>월 순수 결제 피킹률</strong> = 월 할인·적립 혜택 ÷ 월 총사용액 × 100 <span class="pick-note">(연회비·바우처 제외 순수 결제 효율)</span></li>
<li><strong>연간 유지 피킹률 (2년차 이후)</strong> = (월 할인·적립 × 12 + 연 바우처 실질가치 − 연회비) ÷ (월 총사용액 × 12) × 100</li>
<li><strong>첫해 총 피킹률 (1년차)</strong> = (월 할인·적립 × 12 + 연 바우처 실질가치 + 신규 발급 캐시백 − 연회비) ÷ (월 총사용액 × 12) × 100</li>
</ul>
<p>연회비·바우처·신규 캐시백은 1년에 한 번 발생하므로 12로 나누지 않고 연간 기준으로 합산합니다. 신규 발급 캐시백은 1년차 피킹률에만 더합니다.</p></section>

<section class="topic-guide"><h2>내 소비 입력</h2>
<form class="pick-form" id="pick-form" onsubmit="return false">
<div class="pick-grid">{inputs}</div>
<div class="pick-actions">
<button type="button" id="pick-calc" class="pick-btn">계산하기</button>
<button type="button" id="pick-preset" class="pick-btn pick-btn--ghost">예시 소비 채우기</button>
<span class="pick-total" id="pick-total">월 총사용액 {won(total)}</span>
</div>
<p class="pick-note">입력값은 서버로 보내지 않고 브라우저에서만 계산합니다. 빈칸·0원·음수는 0원으로 처리합니다. 처음에는 모든 항목이 비어 있으니, ‘예시 소비 채우기’로 한 번에 채우거나 쓰는 항목만 입력하세요.</p>
</form>

<div id="pick-live" class="pick-live" hidden></div></section>

<section class="topic-guide"><h2>기본 시나리오 결과 — 실질 피킹률 TOP 5</h2>
<p>아래는 예시 소비(월 {won(total)}, 바우처 포함)로 계산한 비교 장표입니다. 자바스크립트 없이도 같은 결과를 볼 수 있습니다.</p>
{report(cards, results, True, 5)}
<h3 class="pick-sub">TOP 5 카드별 강점·유의사항</h3>
{details5(cards, results, 5)}
<details class="pick-more"><summary>산출 근거·전체 45장 순위 보기</summary>
<h3>TOP 5 산출 근거</h3>
{evidence(cards, results, 5)}
<h3>전체 45장 계산 결과</h3>
{table(cards, results, True, None)}
<p class="pick-note">‘한도 가정 포함’은 카드 문구에 월 한도가 없어 카테고리 기본 한도를 적용한 카드입니다. 정확한 한도는 카드사 상품설명서를 확인하세요.</p>
</details></section>

<section class="topic-guide"><h2>바우처를 빼면 순위가 어떻게 바뀌나</h2>
<p>같은 소비에서 바우처·숙박권 가치를 0원으로 두고 계산한 상위 5장입니다. 연회비가 큰 프리미엄·호텔 카드는 바우처를 빼면 피킹률이 크게 낮아집니다.</p>
{report(cards, results_no_voucher, False, 5)}
<h3 class="pick-sub">유형별 최고 피킹률 카드 — 프리미엄·호텔·마일리지 포함</h3>
<p class="pick-note">전체 순위와 별개로 9개 유형에서 가장 높은 카드입니다. 연회비가 큰 프리미엄·호텔 카드는 연간 바우처·숙박권 가치를 실제 사용 계획에 맞게 조정하면 순위가 올라갑니다.</p>
{type_leaders(cards, results)}</section>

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

<footer class="card-foot">정보 제공 목적의 비공식 계산 도구입니다. 카드 발급·결제를 대행하지 않습니다. 계산 가정(마일 1마일=15원, 주유 1,700원/L, 한도 미확인 시 카테고리 기본 한도, 숙박권 보수적 기준)은 화면에 표시했으며, 실제 혜택은 카드사 공식 약관이 기준입니다. <a href="/card/">카드지도 홈</a> · <a href="/editorial-policy/">콘텐츠 검증 기준</a></footer>
</main>
<script type="application/json" id="pick-rules">{rules_json}</script>
<script>
(function(){{
  var cfg = JSON.parse(document.getElementById('pick-rules').textContent);
  var form = document.getElementById('pick-form');
  var out = document.getElementById('pick-live');
  var totalEl = document.getElementById('pick-total');
  function num(v){{ var n = parseFloat(String(v).replace(/,/g, '')); return isFinite(n) && n > 0 ? n : 0; }}
  function fmtInput(el){{
    var raw = String(el.value).replace(/[^0-9]/g, '');
    if(raw.length > 1){{ raw = raw.replace(/^0+/, ''); }}
    el.value = raw ? Number(raw).toLocaleString('ko-KR') : '';
  }}
  function readSpends(){{
    var s = {{}};
    form.querySelectorAll('input[data-cat]').forEach(function(i){{ s[i.getAttribute('data-cat')] = num(i.value); }});
    return s;
  }}
  function readCashbacks(){{
    var m = {{}};
    document.querySelectorAll('input[data-cashback-card]').forEach(function(i){{ if(String(i.value).trim()) m[i.getAttribute('data-cashback-card')] = num(i.value); }});
    return m;
  }}
  function readVouchers(){{
    var m = {{}};
    document.querySelectorAll('input[data-voucher-card]').forEach(function(i){{ if(String(i.value).trim()) m[i.getAttribute('data-voucher-card')] = num(i.value); }});
    return m;
  }}
  function voucherOf(card, ov, spends){{
    if(card.name in ov) return ov[card.name];
    if(card.voucherVariable){{
      var total = 0; Object.keys(spends).forEach(function(k){{ total += spends[k] || 0; }});
      var ovs = spends.overseas || 0;
      return (total >= 1500000 || ovs >= 300000) ? card.voucherConservative : 0;
    }}
    return card.voucherFixed || 0;
  }}
  function calc(card, spends, withVoucher, ov, cb){{
    var monthly = 0, rows = [], total = 0, excluded = 0, groups = {{}};
    cfg.categories.forEach(function(c){{ total += spends[c.key] || 0; }});
    cfg.categories.forEach(function(c){{
      var spend = spends[c.key] || 0, r = card.cats[c.key];
      if(!r || spend <= 0) return;
      var cap = (r.cap === null || r.cap === undefined) ? r.assumedCap : r.cap;
      var gain = Math.min(spend * r.rate / 100, cap);
      var row = {{label: c.label, spend: spend, rate: r.rate, cap: cap, assumed: (r.cap === null || r.cap === undefined), gain: gain, basis: r.basis}};
      rows.push(row);
      if(r.group){{
        var g = groups[r.group] || (groups[r.group] = {{gain: 0, cap: cap}});
        g.gain += gain; g.cap = Math.min(g.cap, cap);
      }} else {{
        monthly += gain;
      }}
    }});
    Object.keys(groups).forEach(function(k){{ monthly += Math.min(groups[k].gain, groups[k].cap); }});
    (card.perfExcluded || []).forEach(function(k){{ excluded += spends[k] || 0; }});
    var counted = total - excluded, disc = 0;
    if(card.discountCounts === false) {{ disc = monthly; counted -= monthly; }}
    var met = counted >= card.preMonth;
    var monthlyMet = met ? monthly : 0;
    var v = withVoucher ? voucherOf(card, ov, spends) : 0;
    var annualNet = monthlyMet * 12 + v - card.annualFee;
    var cash = (cb && (card.name in cb)) ? cb[card.name] : (card.cashback || 0);
    var firstNet = annualNet + cash;
    var spendYear = total * 12;
    return {{name: card.name, issuer: card.issuer, monthly: monthlyMet, rows: met ? rows : rows.map(function(x){{ x.gain = 0; return x; }}),
      met: met, counted: counted, excluded: excluded, disc: disc, fee: card.annualFee, voucher: v, preText: card.preMonthText,
      voucherVariable: card.voucherVariable, voucherNote: card.voucherNote, cashback: cash,
      annualNet: annualNet, firstNet: firstNet, monthlyNet: annualNet / 12,
      monthlyRate: total ? monthlyMet / total * 100 : 0,
      maintainRate: spendYear ? annualNet / spendYear * 100 : 0,
      firstYearRate: spendYear ? firstNet / spendYear * 100 : 0}};
  }}
  function render(){{
    var spends = readSpends(), ov = readVouchers(), cb = readCashbacks(), total = 0;
    cfg.categories.forEach(function(c){{ total += spends[c.key] || 0; }});
    totalEl.textContent = '월 총사용액 ' + fmt(total);
    var res = cfg.cards.map(function(c){{ return calc(c, spends, true, ov, cb); }});
    res.sort(function(a,b){{ return b.maintainRate - a.maintainRate || b.monthly - a.monthly; }});
    var top = res.slice(0, 5);
    var html = '<h3>계산 결과 — 실질 피킹률 TOP 5</h3><div class="pick-report" role="table">'
      + '<p class="pick-report__cap">월 총사용액 ' + fmt(total) + ' · 카드별 바우처·캐시백 반영</p>'
      + '<div class="pick-report__head"><span>순위</span><span>카드</span><span>전월실적</span><span>월 혜택</span><span>바우처·연회비·캐시백</span><span>피킹률</span><span>순혜택</span></div>';
    top.forEach(function(r, i){{
      var vtxt = r.voucher ? (r.voucherVariable ? '변동 ' : '') + fmt(r.voucher) : (r.voucherNote ? '미확인' : '0원');
      html += '<article class="pick-row' + (r.met ? '' : ' pick-row--miss') + '">'
        + '<div class="pick-row__rank">' + (i+1) + '</div>'
        + '<div class="pick-row__card"><strong>' + r.name + '</strong><span>' + r.issuer + '</span></div>'
        + '<div class="pick-row__cell"><span class="k">전월실적</span><span class="v">' + (r.preText || '무실적') + ' 기준 · 인정 ' + fmt(r.counted) + ' <b class="' + (r.met ? 'ok' : 'ng') + '">' + (r.met ? '충족' : '미달') + '</b></span></div>'
        + '<div class="pick-row__cell"><span class="k">월 혜택</span><span class="v"><b>' + fmt(r.monthly) + '</b></span></div>'
        + '<div class="pick-row__cell"><span class="k">바우처·연회비·캐시백</span><span class="v">' + vtxt + ' · ' + (r.fee ? fmt(r.fee) : '0원') + ' · ' + (r.cashback ? fmt(r.cashback) : '—') + '</span></div>'
        + '<div class="pick-row__cell"><span class="k">피킹률</span><span class="v">유지 <b>' + r.maintainRate.toFixed(2) + '%</b><br>1년차 ' + r.firstYearRate.toFixed(2) + '%</span></div>'
        + '<div class="pick-row__cell"><span class="k">순혜택</span><span class="v">월 ' + fmt(r.monthlyNet) + '<br>연 <b>' + fmt(r.annualNet) + '</b></span></div>'
        + '</article>';
    }});
    html += '</div><p class="pick-note">표의 ‘인정’은 입력한 소비에서 실적 제외 항목과 할인 결제건을 뺀 금액입니다. 자세한 계산은 카드별 산출 근거를 확인하세요.</p>';
    out.innerHTML = html;
    out.hidden = false;
    var byName = {{}};
    res.forEach(function(r){{ byName[r.name] = r; }});
    document.querySelectorAll('.pick-detail[data-card]').forEach(function(art){{
      var r = byName[art.getAttribute('data-card')];
      if(!r) return;
      var rate = art.querySelector('.pick-detail__rate');
      if(rate) rate.textContent = '유지 ' + r.maintainRate.toFixed(2) + '% · 1년차 ' + r.firstYearRate.toFixed(2) + '%';
      var net = art.querySelector('.pick-detail__net');
      if(net) net.textContent = '연 순혜택 ' + fmt(r.annualNet) + ' · 1년차 ' + fmt(r.firstNet);
    }});
  }}
  form.addEventListener('input', function(e){{ if(e.target.matches('input[data-cat]')) fmtInput(e.target); render(); }});
  document.querySelectorAll('input[data-voucher-card], input[data-cashback-card]').forEach(function(i){{ i.addEventListener('input', function(){{ fmtInput(i); render(); }}); }});
  document.getElementById('pick-calc').addEventListener('click', render);
  var presetBtn = document.getElementById('pick-preset');
  if(presetBtn) presetBtn.addEventListener('click', function(){{
    form.querySelectorAll('input[data-cat]').forEach(function(i){{
      var v = cfg.preset[i.getAttribute('data-cat')] || 0;
      i.value = v ? Number(v).toLocaleString('ko-KR') : '';
    }});
    render();
  }});
{manual_js}
}})();
</script>
{mode_js}
</script>
</body></html>
"""
    return page


def main() -> int:
    data = card_data.load()
    page = render(data)
    out = ROOT / "card" / "picking" / "index.html"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(page, encoding="utf-8")
    print("wrote", out.relative_to(ROOT), len(page), "bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
