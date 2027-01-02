"""이달의 카드지도(/card/) 단일 원본 데이터 추출기.

`card/index.html`(사람이 월별로 갱신하는 원본)에서 카드·캐시백 데이터를 파싱해
`card/data/card-data.json`(기계 판독용 공개 데이터)을 만들고,
검색 전용 페이지 생성기(`build_card_pages.py`)에 넘길 구조를 만든다.

원본은 index.html 하나뿐이다. 이 모듈은 읽기만 한다.
"""
from __future__ import annotations

import html as htmllib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CARD_INDEX = ROOT / "card" / "index.html"

SITE = "https://dailyfoodfighter.com"
CONFIRM_DATE_FALLBACK = "2026-12-02"
CONFIRM = CONFIRM_DATE_FALLBACK  # load()가 실제 확인일로 갱신

TYPE_ORDER = ["mileage", "hotel", "travel", "fuel", "shopping", "simple", "transit", "premium", "utility"]

# 유형 메타: 화면 문구/문서에서 공통으로 쓰는 이름과 검색 의도
TYPE_META = {
    "mileage": {"name": "마일리지 적립", "glyph": "✈️", "slug": "mileage"},
    "hotel": {"name": "브랜드 호텔·호캉스", "glyph": "🏨", "slug": "hotel"},
    "travel": {"name": "여행·해외결제·해외직구", "glyph": "🧳", "slug": "travel"},
    "fuel": {"name": "주유·자동차", "glyph": "⛽", "slug": "fuel"},
    "shopping": {"name": "쇼핑·백화점·마트", "glyph": "🛍️", "slug": "shopping"},
    "simple": {"name": "무조건·간편결제", "glyph": "💳", "slug": "simple"},
    "transit": {"name": "대중교통·카페·편의점·구독료", "glyph": "☕", "slug": "transit"},
    "premium": {"name": "프리미엄", "glyph": "👑", "slug": "premium"},
    "utility": {"name": "통신비·아파트관리비·공과금", "glyph": "📱", "slug": "utility"},
}


def _clean(text: str) -> str:
    text = re.sub(r"<br\s*/?>", " ", text)
    text = re.sub(r"<[^>]+>", "", text)
    return re.sub(r"\s+", " ", htmllib.unescape(text)).strip()


def _div_block(html: str, start: int) -> str:
    """start(여는 div 위치)부터 div 깊이를 세어 닫는 지점까지 잘라낸다."""
    depth = 0
    i = start
    tag = re.compile(r"<(/?)div\b[^>]*>", re.I)
    for m in tag.finditer(html, start):
        if m.group(1):
            depth -= 1
            if depth == 0:
                return html[start:m.end()]
        else:
            depth += 1
    return html[start:]


def _span_block(html: str, start: int, tag: str = "span") -> str:
    depth = 0
    pattern = re.compile(rf"<(/?){tag}\b[^>]*>", re.I)
    for m in pattern.finditer(html, start):
        if m.group(1):
            depth -= 1
            if depth == 0:
                return html[start:m.end()]
        else:
            depth += 1
    return html[start:]


def _attr(block: str, name: str) -> str | None:
    m = re.search(rf'{name}="([^"]*)"', block)
    return htmllib.unescape(m.group(1)) if m else None


def extract_cards(panel_html: str) -> list[dict]:
    cards = []
    for m in re.finditer(r'<article class="card-item">', panel_html):
        block = _div_block(panel_html, m.start()) if panel_html[m.start():].startswith("<article") else ""
        # article 태그는 div 깊이 계산이 안 맞으므로 article 단위로 직접 자른다
        end = panel_html.find("</article>", m.start())
        block = panel_html[m.start(): end + len("</article>")]
        name_m = re.search(r"<h4>(.*?)</h4>", block, re.S)
        issuer_m = re.search(r'<p class="card-item__issuer">(.*?)</p>', block, re.S)
        rank_m = re.search(r'<span class="card-item__rank">(\d+)</span>', block)
        badge_m = re.search(r'<span class="badge badge--gold">(.*?)</span>', block, re.S)
        annual = prem = None
        for dm in re.finditer(r"<div[^>]*><dt>(.*?)</dt><dd[^>]*>(.*?)</dd></div>", block, re.S):
            label = _clean(dm.group(1))
            if label == "연회비":
                annual = _clean(dm.group(2))
            elif label == "전월실적":
                prem = _clean(dm.group(2))
        perf = []
        perf_dd = re.search(r'<dd class="perf">(.*?)</dd>', block, re.S)
        if perf_dd:
            inner = perf_dd.group(1)
            for pm in re.finditer(r'<span class="perf-row ([^"]*)">(.*?)</span>\s*(?=<span class="perf-row |$)', inner, re.S):
                row = pm.group(2)
                tag_m = re.search(r'<span class="perf-tag">(.*?)</span>', row, re.S)
                text = _clean(re.sub(r'<span class="perf-tag">.*?</span>', "", row, flags=re.S))
                kind = "in" if "perf-row--in" in pm.group(1) else \
                       "out" if "perf-row--out" in pm.group(1) else \
                       "discount" if "perf-row--hl" in pm.group(1) else "none"
                perf.append({"kind": kind, "label": _clean(tag_m.group(1)) if tag_m else "", "text": text})
        benefits = [_clean(x) for x in re.findall(r"<li>(.*?)</li>", block, re.S)]
        badges_block = re.search(r'<p class="card-item__badges">(.*?)</p>', block, re.S)
        badges = [_clean(x) for x in re.findall(r'<span class="badge[^"]*">(.*?)</span>', badges_block.group(1), re.S)] if badges_block else []
        link_m = re.search(r'href="([^"]+)"[^>]*>카드 상세', block)
        cards.append({
            "rank": int(rank_m.group(1)) if rank_m else None,
            "name": _clean(name_m.group(1)) if name_m else "",
            "issuer": _clean(issuer_m.group(1)) if issuer_m else "",
            "badge": _clean(badge_m.group(1)) if badge_m else "",
            "annualFee": annual,
            "preMonth": prem,
            "perf": perf,
            "benefits": benefits,
            "badges": badges,
            "detailUrl": htmllib.unescape(link_m.group(1)) if link_m else None,
        })
    return cards


def _flags(card: dict) -> dict:
    """검증된 3줄 표기에서만 파생한 필터 플래그. 표기에 없으면 unknown(추측 금지)."""
    out = {r["text"] for r in card["perf"] if r["kind"] == "out"}
    inn = {r["text"] for r in card["perf"] if r["kind"] == "in"}
    dis = next((r["text"] for r in card["perf"] if r["kind"] == "discount"), None)
    joined_out = " ".join(out)
    joined_in = " ".join(inn)

    def pick(kind, *keys):
        for k in keys:
            if k in kind:
                return "out"
        for k in keys:
            if k in joined_in:
                return "in"
        return "unknown"

    def status(*keys):
        if any(k in joined_out for k in keys):
            return "out"
        if any(k in joined_in for k in keys):
            return "in"
        return "unknown"

    discount = "none"
    if dis:
        if re.search(r"실적\s*포함", dis) and not re.search(r"실적\s*제외", dis):
            discount = "in"
        elif re.search(r"실적\s*제외", dis):
            discount = "out"
        elif "실적 조건 없음" in dis:
            discount = "none"
    no_spend = bool(card["preMonth"] and "없음" in card["preMonth"])
    return {
        "noSpending": no_spend,
        "apartment": status("관리비"),
        "tax": status("국세", "지방세", "세금"),
        "voucher": status("상품권"),
        "utilityBill": status("공과금", "전기요금", "도시가스"),
        "telecom": status("통신요금", "통신비", "인터넷"),
        "discountPayment": discount,
        "perfLines": {"in": len(inn), "out": len(out), "discount": 1 if dis else 0},
    }


def _tables(html: str, section_id: str, container_tag: str = "div") -> str:
    """index.html의 특정 id 컨테이너(및 앞의 sec-title)를 통째로 가져온다."""
    m = re.search(rf'<{container_tag}[^>]*id="{section_id}"', html)
    if not m:
        return ""
    block = _div_block(html, m.start())
    return block


def load(index_path: Path | None = None) -> dict:
    global CONFIRM
    path = index_path or CARD_INDEX
    raw = path.read_text(encoding="utf-8")

    h1 = _clean(re.search(r"<h1>(.*?)</h1>", raw, re.S).group(1))
    kw_m = re.search(r'<p class="air-hero__kw">(.*?)</p>', raw, re.S)
    lead_m = re.search(r'</p>\s*<p>(이번 달 신용카드.*?)</p>', raw, re.S)
    meta = [_clean(x) for x in re.findall(r"<span>(.*?)</span>", re.search(r'<p class="air-hero__meta">(.*?)</p>', raw, re.S).group(1), re.S)]
    confirm = next((s for s in meta if "최종 확인" in s), f"최종 확인 {CONFIRM_DATE_FALLBACK}")
    dm = re.search(r"(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일", confirm)
    confirm_iso = f"{dm.group(1)}-{int(dm.group(2)):02d}-{int(dm.group(3)):02d}" if dm else CONFIRM_DATE_FALLBACK
    CONFIRM = confirm_iso

    types = []
    for slug in TYPE_ORDER:
        m = re.search(rf'<div class="type-panel"[^>]*id="type-{slug}"', raw)
        if not m:
            continue
        panel = _div_block(raw, m.start())
        panel = panel[: panel.rfind("</div>")]
        h2 = _clean(re.search(r"<h2>(.*?)</h2>", panel, re.S).group(1))
        badge_m = re.search(r'<span class="badge badge--gold">(.*?)</span>', panel, re.S)
        desc_m = re.search(r'<p class="type-detail__desc">(.*?)</p>', panel, re.S)
        links_m = re.search(r'<div class="type-detail__links">(.*?)</div>', panel, re.S)
        links = []
        if links_m:
            for lm in re.finditer(r'<a href="([^"]+)"[^>]*>(.*?)</a>', links_m.group(1), re.S):
                links.append({"href": lm.group(1), "label": _clean(lm.group(2))})
        cards = extract_cards(panel)
        for c in cards:
            c["type"] = slug
            c["flags"] = _flags(c)
        types.append({
            "slug": slug,
            "h2": h2,
            "badge": _clean(badge_m.group(1)) if badge_m else "",
            "description": _clean(desc_m.group(1)) if desc_m else "",
            "links": links,
            "cards": cards,
        })

    # 탭1(발급 혜택) 원본 블록 — 가공 없이 그대로 옮겨 쓴다.
    issue_html = {}
    for sid in ["rate-matrix", "rate-matrix-extra", "representative"]:
        issue_html[sid] = _tables(raw, sid)
    plat = re.search(r'<div class="plat-grid">(.*?)</div>\s*(?=<div class="sec-title"|<div class="air-table)', raw, re.S)
    issue_html["plat-grid"] = f'<div class="plat-grid">{plat.group(1)}</div>' if plat else ""
    warn = re.search(r'<ul class="warn-list">(.*?)</ul>', raw, re.S)
    issue_html["warn-list"] = f'<ul class="warn-list">{warn.group(1)}</ul>' if warn else ""
    # '공식 확인 링크'(플랫폼 5곳) 목록 — 상단의 주제 링크 목록과 구분한다.
    official = re.search(r'<h3>공식 확인 링크</h3>\s*</div>\s*<div class="src-list">(.*?)</div>', raw, re.S)
    if not official:
        lists = re.findall(r'<div class="src-list">(.*?)</div>', raw, re.S)
        official = None
        for cand in lists:
            if 'card.pay.naver.com' in cand or 'kakaopay' in cand:
                official = re.match(r'(.*)', cand, re.S)
                break
    issue_html["src-list"] = f'<div class="src-list">{official.group(1)}</div>' if official else ""

    faq = []
    for m in re.finditer(r'<(?:div|details) class="svc-faq__item"><(?:h3|summary)>(?:Q\.\s*)?(.*?)</(?:h3|summary)><p>(.*?)</p></(?:div|details)>', raw, re.S):
        faq.append({"q": _clean(m.group(1)), "a": _clean(m.group(2))})

    data = {
        "_generatedFrom": "card/index.html",
        "site": SITE,
        "path": "/card/",
        "h1": h1,
        "keywordLine": _clean(kw_m.group(1)) if kw_m else "",
        "lead": _clean(lead_m.group(1)) if lead_m else "",
        "confirmDateText": confirm,
        "confirmDate": confirm_iso,
        "types": types,
        "issue": issue_html,
        "faq": faq,
        "cards": [c for t in types for c in t["cards"]],
    }
    return data


def summary(data: dict) -> dict:
    cards = data["cards"]
    return {
        "types": len(data["types"]),
        "cards": len(cards),
        "noSpending": sum(1 for c in cards if c["flags"]["noSpending"]),
        "withDetail": sum(1 for c in cards if c["detailUrl"]),
    }


if __name__ == "__main__":
    d = load()
    print(json.dumps(summary(d), ensure_ascii=False))
    for t in d["types"]:
        print(t["slug"], t["h2"], len(t["cards"]))
