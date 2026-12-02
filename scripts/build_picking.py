"""이달의 카드지도 — 내 소비 피킹률 계산기(/card/picking/) 생성기.

정적 HTML에 기본 시나리오 계산 결과를 넣고(JS 없이도 보임), 같은 규칙을 브라우저에 넘겨
입력값을 바꾸면 다시 계산한다. 규칙은 `card_picking_data.py`, 카드 기본 정보는
`card/index.html` 단일 원본에서 가져온다.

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
from card_picking_data import CATEGORIES, FUEL_PRICE, MILE_VALUE, RULES  # noqa: E402

ROOT = card_data.ROOT
SITE = card_data.SITE
URL = f"{SITE}/card/picking/"
CSS_VERSION = "1"

DEFAULT_SCENARIO = {c["key"]: c["default"] for c in CATEGORIES}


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
                "rate": r["rate"],
                "cap": cap,
                "assumedCap": cat["assumedCap"],
                "basis": r["basis"],
                "capAssumed": cap is None,
            }
        voucher = rule.get("voucher")
        out.append({
            "name": c["name"],
            "issuer": c["issuer"].split("·")[0].strip(),
            "type": c["type"],
            "detailUrl": c.get("detailUrl"),
            "annualFee": fee_of(c),
            "feeText": c.get("annualFee") or "없음",
            "preMonth": pre_of(c),
            "preMonthText": c.get("preMonth") or "",
            "cats": cats,
            "perfExcluded": rule.get("perfExcluded") or [],
            "discountCounts": rule.get("discountCounts"),
            "voucher": voucher if isinstance(voucher, int) else 0,
            "voucherAmountKnown": isinstance(voucher, int),
            "voucherNote": rule.get("voucherNote", ""),
            "cashback": rule.get("cashback", 0),
            "cashbackNote": rule.get("cashbackNote", ""),
        })
    return out


def evaluate(card: dict, spends: dict, include_voucher: bool) -> dict:
    monthly = 0.0
    rows = []
    for cat in CATEGORIES:
        k = cat["key"]
        spend = spends.get(k, 0)
        r = card["cats"].get(k)
        if not r or spend <= 0:
            continue
        cap = r["cap"] if r["cap"] is not None else r["assumedCap"]
        gain = min(spend * r["rate"] / 100, cap)
        monthly += gain
        rows.append({"key": k, "label": cat["label"], "spend": spend, "rate": r["rate"], "cap": cap,
                     "capAssumed": r["capAssumed"], "gain": gain, "basis": r["basis"]})
    total_spend = sum(spends.values())
    counted = total_spend - sum(spends.get(k, 0) for k in card["perfExcluded"])
    if card["discountCounts"] is False:
        counted -= monthly
    met = counted >= card["preMonth"]
    if not met:
        monthly = 0.0
        rows = []
    fee = card["annualFee"]
    voucher = card["voucher"] if include_voucher else 0
    annual_benefit = monthly * 12
    annual_net = annual_benefit + voucher - fee
    first_year_net = annual_net + card["cashback"]
    spend_year = total_spend * 12
    return {
        "monthly": monthly,
        "rows": rows,
        "counted": counted,
        "met": met,
        "fee": fee,
        "voucher": voucher,
        "cashback": card["cashback"],
        "annualNet": annual_net,
        "firstYearNet": first_year_net,
        "monthlyRate": (monthly / total_spend * 100) if total_spend else 0,
        "maintainRate": (annual_net / spend_year * 100) if spend_year else 0,
        "firstYearRate": (first_year_net / spend_year * 100) if spend_year else 0,
    }


def won(n: float) -> str:
    return f"{int(round(n)):,}원"


def result_table(cards: list[dict], results: dict, include_voucher: bool, limit: int | None = None) -> str:
    ranked = sorted(cards, key=lambda c: (-results[c["name"]]["maintainRate"], -results[c["name"]]["monthly"]))
    if limit:
        ranked = ranked[:limit]
    rows = []
    for i, c in enumerate(ranked, 1):
        r = results[c["name"]]
        badge = "" if r["met"] else '<span class="pick-badge pick-badge--warn">실적 미달</span>'
        assumed = any(x["capAssumed"] for x in r["rows"])
        rows.append(
            f'<tr data-card="{esc(c["name"])}">'
            f'<td data-label="순위" class="cmp-rank">{i}</td>'
            f'<td data-label="카드"><strong>{esc(c["name"])}</strong><span class="cmp-issuer">{esc(c["issuer"])}</span>{badge}</td>'
            f'<td data-label="월 혜택">{won(r["monthly"])}</td>'
            f'<td data-label="월 순수 피킹률">{r["monthlyRate"]:.2f}%</td>'
            f'<td data-label="연간 유지 피킹률">{r["maintainRate"]:.2f}%</td>'
            f'<td data-label="첫해 총 피킹률">{r["firstYearRate"]:.2f}%</td>'
            f'<td data-label="연 순혜택(유지)">{won(r["annualNet"])}</td>'
            f'<td data-label="연회비">{won(r["fee"]) if r["fee"] else "없음"}</td>'
            f'<td data-label="바우처">{won(r["voucher"]) if r["voucher"] else ("미확인" if not c["voucherAmountKnown"] and c["voucherNote"] else "0원")}</td>'
            f'<td data-label="신규 캐시백">{won(r["cashback"]) if r["cashback"] else "—"}</td>'
            f'<td data-label="비고">{"한도 가정 포함" if assumed else "한도 확인"}</td>'
            "</tr>"
        )
    return (
        '<div class="cmp-wrap"><table class="cmp-table" id="pick-table"><caption class="cmp-caption">'
        f'월 총사용액 {won(sum(DEFAULT_SCENARIO.values()))} 기본 시나리오 · 바우처 {"포함" if include_voucher else "미포함"} · {card_data.CONFIRM} 기준</caption>'
        '<thead><tr><th scope="col">순위</th><th scope="col">카드</th><th scope="col">월 혜택</th>'
        '<th scope="col">월 순수 피킹률</th><th scope="col">연간 유지 피킹률</th><th scope="col">첫해 총 피킹률</th>'
        '<th scope="col">연 순혜택(유지)</th><th scope="col">연회비</th><th scope="col">바우처</th>'
        '<th scope="col">신규 캐시백</th><th scope="col">비고</th></tr></thead>'
        f'<tbody>{"".join(rows)}</tbody></table></div>'
    )


def evidence_list(cards: list[dict], results: dict, top: int = 5) -> str:
    ranked = sorted(cards, key=lambda c: -results[c["name"]]["maintainRate"])[:top]
    blocks = []
    for i, c in enumerate(ranked, 1):
        r = results[c["name"]]
        lines = []
        for row in r["rows"]:
            lines.append(
                f'<li>{esc(row["label"])} {won(row["spend"])} × {row["rate"]:g}% = '
                f'{won(row["gain"])}'
                + (f' <span class="pick-note">(월 한도 {won(row["cap"])} 가정 적용)</span>' if row["capAssumed"] else f' <span class="pick-note">(월 한도 {won(row["cap"])} 확인)</span>')
                + f' <span class="pick-note">— {esc(row["basis"])}</span></li>'
            )
        if not lines:
            lines.append("<li>이 시나리오에서는 확인된 할인·적립 항목이 없습니다.</li>")
        fee_line = f"연회비 {won(r['fee'])}" if r["fee"] else "연회비 없음"
        voucher_line = f"연 바우처 {won(r['voucher'])}" if r["voucher"] else ("바우처 금액 미확인" if c["voucherNote"] and not c["voucherAmountKnown"] else "바우처 0원")
        cash_line = f"신규 캐시백 {won(r['cashback'])}" if r["cashback"] else "신규 캐시백 없음(확인된 이벤트 기준)"
        blocks.append(
            f'<article class="cmp-card"><h3><span class="cmp-rank">{i}</span> {esc(c["name"])}</h3>'
            f'<p class="pick-sum">월 혜택 {won(r["monthly"])} · 연 순혜택 {won(r["annualNet"])} · '
            f'연간 유지 피킹률 {r["maintainRate"]:.2f}%</p>'
            f'<ul class="pick-evidence">{"".join(lines)}</ul>'
            f'<p class="pick-note">{esc(fee_line)} · {esc(voucher_line)} · {esc(cash_line)} · '
            f'실적 기준 {c["preMonthText"] or "없음"} / 계산된 실적 인정액 {won(r["counted"])} '
            f'({"충족" if r["met"] else "미달"})</p></article>'
        )
    return "".join(blocks)


def faq() -> list[tuple[str, str]]:
    return [
        ("피킹률이 무엇인가요?",
         "카드로 쓴 금액 대비 실제로 돌려받는 혜택의 비율입니다. 이 계산기는 월 순수 결제 피킹률(월 할인·적립 ÷ 월 총사용액), 연간 유지 피킹률((월 혜택×12 + 연 바우처 − 연회비) ÷ 연간 사용액), 첫해 총 피킹률((월 혜택×12 + 연 바우처 + 신규 캐시백 − 연회비) ÷ 연간 사용액) 세 가지를 함께 보여 줍니다."),
        ("연회비와 바우처를 왜 연 단위로 계산하나요?",
         "연회비와 바우처·숙박권은 1년에 한 번 발생하는 비용·혜택입니다. 12로 나눠 월 단위로 섞으면 실제 체감과 달라지므로, 연간 합산 금액과 연간 사용액으로 피킹률을 계산하고 월 순수 결제 효율은 따로 표시합니다."),
        ("전월실적을 못 채우면 어떻게 되나요?",
         "그 달에는 할인·적립이 0원이 됩니다. 계산기는 입력한 지출 중 그 카드의 실적 제외 항목을 빼서 실적 인정액을 계산하고, 기준에 못 미치면 ‘실적 미달’로 표시하고 혜택을 0원으로 계산합니다."),
        ("할인받은 결제가 실적에서 빠지는 카드는 어떻게 반영하나요?",
         "카드별로 할인받은 결제가 실적에 포함되는지 구분해 두었습니다. 실적에서 빠지는 카드는 계산된 할인액만큼 실적 인정액을 줄여 계산합니다. 카드사 약관에 따라 다르므로 카드 상세의 ‘할인·적립 결제건’ 표기를 함께 확인하세요."),
        ("월 한도가 확인되지 않은 카드는 어떻게 계산하나요?",
         "확인된 할인율만 적용하고, 월 한도는 카테고리별 기본 가정 한도(관리비 1만원, 통신 5천원, 주유 1만원, 쇼핑 2만원, 교통 5천원, 해외 3만원, 기타 1만원)를 적용합니다. 표의 ‘한도 가정 포함’ 표시와 산출 근거에서 구분해 확인할 수 있습니다. 정확한 한도는 카드사 공식 상품설명서를 확인하세요."),
        ("바우처·숙박권 가치는 어떻게 넣었나요?",
         "공식 문구에 금액이 있는 경우만 연간 가치로 넣었습니다(예: 기프트 옵션 15만원, 바우처 최대 60만원). 숙박권처럼 금액이 정해지지 않은 혜택은 0원으로 두고 ‘금액 미확인’으로 표시합니다. 바우처 포함 토글로 두 계산을 비교할 수 있습니다."),
        ("신규 발급 캐시백은 왜 따로 표시하나요?",
         "신규 발급 캐시백은 첫해 한 번만 받는 일회성 혜택입니다. 연간 유지 피킹률과 섞으면 2년차 이후 체감이 왜곡되므로, 첫해 총 피킹률에만 더하고 나머지 계산에서는 제외합니다."),
        ("체크카드도 계산할 수 있나요?",
         "이 계산기는 신용카드만 다룹니다. 이달의 카드지도는 체크카드·선불카드를 수록하지 않으며, 카드 종류는 카드고릴라 상품 분류와 카드사 공식 안내로 확인합니다."),
    ]


def render(data: dict) -> str:
    cards = build_cards(data)
    results = {c["name"]: evaluate(c, DEFAULT_SCENARIO, True) for c in cards}
    results_no_voucher = {c["name"]: evaluate(c, DEFAULT_SCENARIO, False) for c in cards}

    inputs = "".join(
        f'<label class="pick-field"><span>{esc(c["label"])}</span>'
        f'<input type="number" inputmode="numeric" min="0" step="10000" data-cat="{c["key"]}" value="{c["default"]}">'
        f'<small>{esc(c["hint"])}</small></label>'
        for c in CATEGORIES
    )
    rules_json = json.dumps({
        "cards": cards,
        "categories": CATEGORIES,
        "defaults": DEFAULT_SCENARIO,
        "mileValue": MILE_VALUE,
        "fuelPrice": FUEL_PRICE,
    }, ensure_ascii=False, separators=(",", ":"))

    graph = [
        {
            "@type": "WebApplication",
            "@id": f"{URL}#app",
            "name": "신용카드 피킹률 계산기",
            "url": URL,
            "applicationCategory": "FinanceApplication",
            "operatingSystem": "Web",
            "inLanguage": "ko-KR",
            "description": "월 소비 항목을 입력하면 전월실적·월 할인 한도·연회비·바우처·신규 캐시백을 반영해 신용카드 실질 피킹률과 연간 순혜택 순위를 계산합니다.",
            "offers": {"@type": "Offer", "price": "0", "priceCurrency": "KRW"},
            "isAccessibleForFree": True,
            "publisher": {"@type": "Organization", "name": "쓸모있는 모음.zip", "url": f"{SITE}/"},
        },
        {
            "@type": "BreadcrumbList",
            "@id": f"{URL}#breadcrumb",
            "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": "쓸모있는 모음.zip", "item": f"{SITE}/"},
                {"@type": "ListItem", "position": 2, "name": "이달의 카드지도", "item": f"{SITE}/card/"},
                {"@type": "ListItem", "position": 3, "name": "신용카드 피킹률 계산기", "item": URL},
            ],
        },
        {
            "@type": "FAQPage",
            "@id": f"{URL}#faq",
            "mainEntity": [
                {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}}
                for q, a in faq()
            ],
        },
    ]

    faq_html = "".join(f'<div class="faq-item"><h3>Q. {esc(q)}</h3><p>{esc(a)}</p></div>' for q, a in faq())
    total = sum(DEFAULT_SCENARIO.values())

    page = f"""<!doctype html>
<html lang="ko"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta name="theme-color" content="#b45309">
<title>신용카드 피킹률 계산기 | 내 소비로 실질 혜택 TOP 5 | 이달의 카드지도</title>
<meta name="description" content="월 소비 항목을 입력하면 전월실적·월 할인 한도·연회비·바우처·신규 발급 캐시백을 반영해 신용카드 피킹률과 연간 순혜택 상위 5장을 계산합니다. 체크카드 제외, 신용카드만 비교.">
<link rel="canonical" href="{URL}">
<meta property="og:type" content="website">
<meta property="og:locale" content="ko_KR">
<meta property="og:site_name" content="쓸모있는 모음.zip">
<meta property="og:title" content="신용카드 피킹률 계산기 | 내 소비로 실질 혜택 TOP 5">
<meta property="og:description" content="월 소비 항목을 입력하면 전월실적·월 할인 한도·연회비·바우처·신규 캐시백을 반영해 신용카드 피킹률과 연간 순혜택 상위 5장을 계산합니다.">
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
<p class="air-hero__kw">신용카드 피킹률 · 카드 실질 혜택 계산 · 전월실적 반영 · 바우처·숙박권 가치</p>
<p>월 소비 항목을 입력하면 전월실적 포함·제외와 할인·적립 결제의 실적 인정까지 반영해 연간 순혜택이 큰 신용카드 5장을 계산합니다.</p>
<p class="air-hero__meta"><span>비공식 계산 도구</span><span>{esc(data["confirmDateText"])}</span><span>신용카드만 · 체크카드 제외</span><a href="/editorial-policy/">검증 기준</a></p></header>

<section class="topic-guide"><h2>이 계산기가 다른 점</h2>
<ul>
<li><strong>전월실적을 결제 항목별로 판정</strong> — 카드마다 실적에서 빠지는 항목(관리비·세금·교통 등)이 달라, 입력한 소비에서 그 항목을 빼고 실적 충족 여부를 계산합니다.</li>
<li><strong>할인·적립 결제건 인정 여부 반영</strong> — 할인받은 결제가 실적에서 빠지는 카드는 그만큼 실적 인정액을 줄여 계산합니다(카드별 ‘할인·적립 결제건’ 표기 기준).</li>
<li><strong>연 단위 비용·혜택</strong> — 연회비·바우처·신규 캐시백은 연간 합산으로 넣고, 월 순수 결제 효율은 따로 표시합니다.</li>
<li><strong>첫해와 2년차 분리</strong> — 신규 발급 캐시백은 첫해 피킹률에만 더해, 유지 피킹률과 섞이지 않게 병기합니다.</li>
</ul></section>

<section class="topic-guide"><h2>피킹률 계산 공식</h2>
<ul class="pick-formula">
<li><strong>월 순수 결제 피킹률</strong> = 월 할인·적립 혜택 ÷ 월 총사용액 × 100 <span class="pick-note">(연회비·바우처를 뺀 순수 결제 효율)</span></li>
<li><strong>연간 유지 피킹률</strong> = (월 할인·적립 × 12 + 연 바우처 실질가치 − 연회비) ÷ (월 총사용액 × 12) × 100</li>
<li><strong>첫해 총 피킹률</strong> = (월 할인·적립 × 12 + 연 바우처 실질가치 + 신규 발급 캐시백 − 연회비) ÷ (월 총사용액 × 12) × 100</li>
</ul>
<p>연회비·바우처·신규 캐시백은 1년에 한 번 발생하므로 12로 나누지 않고 연간 기준으로 합산합니다. 신규 발급 캐시백은 첫해 한 번만 받는 혜택이라 ‘첫해 총 피킹률’에만 더합니다.</p></section>

<section class="topic-guide"><h2>내 소비 입력</h2>
<form class="pick-form" id="pick-form" onsubmit="return false">
<div class="pick-grid">{inputs}</div>
<div class="pick-actions">
<label class="pick-toggle"><input type="checkbox" id="pick-voucher" checked> 바우처·숙박권 가치 포함</label>
<button type="button" id="pick-calc" class="pick-btn">계산하기</button>
<span class="pick-total" id="pick-total">월 총사용액 {won(total)}</span>
</div>
<p class="pick-note">입력값은 서버로 보내지 않고 브라우저에서만 계산합니다. 기본값은 관리비 20만·통신 8만·주유 15만·쇼핑 30만·교통 15만·기타 40만원입니다.</p>
</form>
<div id="pick-live" class="pick-live" hidden></div></section>

<section class="topic-guide"><h2>기본 시나리오 결과 — 신용카드 TOP 10</h2>
<p>아래 표는 위 기본값(월 {won(total)}, 바우처 포함)으로 계산한 결과입니다. 자바스크립트 없이도 같은 계산 결과를 볼 수 있습니다.</p>
{result_table(cards, results, True, 10)}
<p class="pick-note">‘한도 가정 포함’은 카드 문구에 월 한도가 없어 카테고리 기본 한도를 적용한 카드입니다. 정확한 한도는 카드사 상품설명서를 확인하세요.</p></section>

<section class="topic-guide"><h2>기본 시나리오 TOP 5 산출 근거</h2>
{evidence_list(cards, results, 5)}</section>

<section class="topic-guide"><h2>바우처를 빼면 순위가 어떻게 바뀌나</h2>
<p>같은 소비에서 바우처·숙박권 가치를 0원으로 두고 계산한 상위 5장입니다. 연회비가 큰 프리미엄·호텔 카드는 바우처를 빼면 피킹률이 크게 낮아집니다.</p>
{result_table(cards, results_no_voucher, False, 5)}</section>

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

<footer class="card-foot">정보 제공 목적의 비공식 계산 도구입니다. 카드 발급·결제를 대행하지 않습니다. 계산에 쓰인 가정(마일 1마일=15원, 주유 1,700원/L, 한도 미확인 시 카테고리 기본 한도)은 화면에 표시했으며, 실제 혜택은 카드사 공식 약관이 기준입니다. <a href="/card/">카드지도 홈</a> · <a href="/editorial-policy/">콘텐츠 검증 기준</a></footer>
</main>
<script type="application/json" id="pick-rules">{rules_json}</script>
<script>
(function(){{
  var cfg = JSON.parse(document.getElementById('pick-rules').textContent);
  var form = document.getElementById('pick-form');
  var out = document.getElementById('pick-live');
  var totalEl = document.getElementById('pick-total');
  var voucher = document.getElementById('pick-voucher');
  function num(v){{ var n = Number(v); return isFinite(n) && n > 0 ? n : 0; }}
  function readSpends(){{
    var s = {{}};
    form.querySelectorAll('input[data-cat]').forEach(function(i){{ s[i.getAttribute('data-cat')] = num(i.value); }});
    return s;
  }}
  function fmt(n){{ return Math.round(n).toLocaleString('ko-KR') + '원'; }}
  function calc(card, spends, withVoucher){{
    var monthly = 0, rows = [], total = 0;
    cfg.categories.forEach(function(c){{ total += spends[c.key] || 0; }});
    cfg.categories.forEach(function(c){{
      var spend = spends[c.key] || 0, r = card.cats[c.key];
      if(!r || spend <= 0) return;
      var cap = r.cap === null ? r.assumedCap : r.cap;
      var gain = Math.min(spend * r.rate / 100, cap);
      monthly += gain;
      rows.push({{label: c.label, spend: spend, rate: r.rate, cap: cap, assumed: r.cap === null, gain: gain, basis: r.basis}});
    }});
    var counted = total;
    (card.perfExcluded || []).forEach(function(k){{ counted -= spends[k] || 0; }});
    if(card.discountCounts === false) counted -= monthly;
    var met = counted >= card.preMonth;
    if(!met) {{ monthly = 0; rows = []; }}
    var v = (withVoucher ? (card.voucher || 0) : 0);
    var annualNet = monthly * 12 + v - card.annualFee;
    var firstNet = annualNet + (card.cashback || 0);
    var spendYear = total * 12;
    return {{name: card.name, issuer: card.issuer, monthly: monthly, rows: rows, met: met, counted: counted,
      fee: card.annualFee, voucher: v, voucherNote: card.voucherNote, cashback: card.cashback || 0,
      annualNet: annualNet, firstNet: firstNet,
      monthlyRate: total ? monthly / total * 100 : 0,
      maintainRate: spendYear ? annualNet / spendYear * 100 : 0,
      firstRate: spendYear ? firstNet / spendYear * 100 : 0, total: total}});
  }}
  function render(){{
    var spends = readSpends(), total = 0;
    cfg.categories.forEach(function(c){{ total += spends[c.key] || 0; }});
    totalEl.textContent = '월 총사용액 ' + fmt(total);
    var res = cfg.cards.map(function(c){{ return calc(c, spends, voucher.checked); }});
    res.sort(function(a,b){{ return b.maintainRate - a.maintainRate || b.monthly - a.monthly; }});
    var top = res.slice(0, 5);
    var html = '<h3>계산 결과 — 연간 유지 피킹률 TOP 5</h3><div class="cmp-wrap"><table class="cmp-table"><thead><tr>'
      + '<th>순위</th><th>카드</th><th>월 혜택</th><th>월 순수</th><th>연간 유지</th><th>월 체감 순혜택</th><th>연 순혜택</th><th>첫해</th><th>첫해 순혜택</th><th>연회비</th><th>바우처</th><th>신규 캐시백</th></tr></thead><tbody>';
    top.forEach(function(r, i){{
      html += '<tr><td data-label="순위" class="cmp-rank">' + (i+1) + '</td>'
        + '<td data-label="카드"><strong>' + r.name + '</strong><span class="cmp-issuer">' + r.issuer + '</span>'
        + (r.met ? '' : '<span class="pick-badge pick-badge--warn">실적 미달</span>') + '</td>'
        + '<td data-label="월 혜택">' + fmt(r.monthly) + '</td>'
        + '<td data-label="월 순수">' + r.monthlyRate.toFixed(2) + '%</td>'
        + '<td data-label="연간 유지">' + r.maintainRate.toFixed(2) + '%</td>'
        + '<td data-label="월 체감 순혜택">' + fmt(r.annualNet / 12) + '</td>'
        + '<td data-label="연 순혜택">' + fmt(r.annualNet) + '</td>'
        + '<td data-label="첫해">' + r.firstRate.toFixed(2) + '%</td>'
        + '<td data-label="첫해 순혜택">' + fmt(r.firstNet) + '</td>'
        + '<td data-label="연회비">' + (r.fee ? fmt(r.fee) : '없음') + '</td>'
        + '<td data-label="바우처">' + (r.voucher ? fmt(r.voucher) : (r.voucherNote ? '미확인' : '0원')) + '</td>'
        + '<td data-label="신규 캐시백">' + (r.cashback ? fmt(r.cashback) : '—') + '</td></tr>';
    }});
    html += '</tbody></table></div><div class="pick-evidence-wrap">';
    top.forEach(function(r, i){{
      html += '<article class="cmp-card"><h3><span class="cmp-rank">' + (i+1) + '</span> ' + r.name + '</h3>'
        + '<p class="pick-sum">월 혜택 ' + fmt(r.monthly) + ' · 월 체감 순혜택 ' + fmt(r.annualNet / 12) + ' · 연 순혜택 ' + fmt(r.annualNet) + ' · 연간 유지 피킹률 ' + r.maintainRate.toFixed(2) + '% · 첫해 순혜택 ' + fmt(r.firstNet) + ' (' + r.firstRate.toFixed(2) + '%)</p><ul class="pick-evidence">';
      if(!r.rows.length) html += '<li>이 조건에서는 확인된 할인·적립이 없습니다.</li>';
      r.rows.forEach(function(x){{
        html += '<li>' + x.label + ' ' + fmt(x.spend) + ' × ' + x.rate + '% = ' + fmt(x.gain)
          + (x.assumed ? ' <span class="pick-note">(월 한도 ' + fmt(x.cap) + ' 가정)</span>' : ' <span class="pick-note">(월 한도 ' + fmt(x.cap) + ' 확인)</span>')
          + ' <span class="pick-note">— ' + x.basis + '</span></li>';
      }});
      html += '</ul><p class="pick-note">연회비 ' + (r.fee ? fmt(r.fee) : '없음') + ' · 바우처 ' + (r.voucher ? fmt(r.voucher) : '0원')
        + ' · 신규 캐시백 ' + (r.cashback ? fmt(r.cashback) : '없음') + ' · 실적 인정액 ' + fmt(r.counted)
        + ' (' + (r.met ? '충족' : '미달') + ')</p></article>';
    }});
    html += '</div>';
    out.innerHTML = html;
    out.hidden = false;
  }}
  form.addEventListener('input', render);
  voucher.addEventListener('change', render);
  document.getElementById('pick-calc').addEventListener('click', render);
  if(totalEl) totalEl.textContent = '월 총사용액 ' + fmt(Object.keys(cfg.defaults).reduce(function(a,k){{ return a + cfg.defaults[k]; }}, 0));
}})();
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
