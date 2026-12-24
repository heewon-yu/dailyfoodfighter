"""이달의 카드지도 검색 전용 페이지 정적 생성기.

`card/index.html`(단일 원본) → `card/<주제>/index.html` 13개 + `card/data/card-data.json`.

- JavaScript 없이도 카드 비교표·핵심 데이터가 첫 HTML 응답에 들어간다(AI 크롤러 대응).
- 원본 데이터를 고치고 이 스크립트를 다시 돌리면 13개 페이지가 한 번에 갱신된다.
- `--check`는 생성 결과가 최신인지·필수 항목이 빠지지 않았는지 검사만 한다.

사용:
    python3 scripts/build_card_pages.py          # 생성
    python3 scripts/build_card_pages.py --check  # 검증(파일 수정 없음)
"""
from __future__ import annotations

import argparse
import html as htmllib
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import card_data  # noqa: E402
from card_topics import TOPICS  # noqa: E402

ROOT = card_data.ROOT
SITE = card_data.SITE
CSS_VERSION = "8"
# 사이트 공통 head 삽입물. 생성기가 직접 내야 재생성 때 사라지지 않는다.
HEAD_ICONS = (
    '  <link rel="icon" type="image/png" sizes="192x192" href="/assets/icons/everyday-zip-relief-192.png">\n'
    '  <link rel="apple-touch-icon" sizes="180x180" href="/assets/icons/everyday-zip-relief-180.png">\n'
)
ANALYTICS = (ROOT / "_includes" / "analytics.html").read_text(encoding="utf-8").rstrip("\n") + "\n"



# ---------------------------------------------------------------- helpers
def esc(text: str | None) -> str:
    return htmllib.escape(text or "", quote=True)


def plain(html: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", html)).strip()


def fee_value(card: dict) -> int | None:
    """연회비 문자열에서 가장 낮은 금액(원). '없음'이면 0."""
    if not card.get("annualFee"):
        return None
    if "없음" in card["annualFee"]:
        return 0
    nums = [int(x.replace(",", "")) for x in re.findall(r"([\d,]{3,})\s*원", card["annualFee"])]
    return min(nums) if nums else None


def won(n: int) -> str:
    return f"{n:,}원"


def perf_html(card: dict, compact: bool = False) -> str:
    rows = []
    for r in card["perf"]:
        cls = {"in": "in", "out": "out", "discount": "hl", "none": "none"}[r["kind"]]
        text = esc(r["text"])
        if compact:
            text = esc(r["text"][:120] + ("…" if len(r["text"]) > 120 else ""))
        rows.append(
            f'<span class="perf-row perf-row--{cls}"><span class="perf-tag">{esc(r["label"])}</span>'
            f"<span>{text}</span></span>"
        )
    return f'<div class="perf">{"".join(rows)}</div>' if rows else '<div class="perf"><span class="perf-row perf-row--none"><span class="perf-tag">실적 조건 없음</span><span>전월실적 조건이 없는 카드입니다.</span></span></div>'


def card_row(card: dict, cols: str = "full") -> str:
    f = card["flags"]
    issuer = card["issuer"].split("·")[0].strip()
    detail = (
        f'<a href="{esc(card["detailUrl"])}" target="_blank" rel="noopener nofollow">상세·약관 ↗</a>'
        if card.get("detailUrl") else ""
    )
    benefit = card["benefits"][0] if card["benefits"] else ""
    data_attrs = (
        f'data-issuer="{esc(issuer)}" data-type="{esc(card["type"])}" '
        f'data-nospend="{int(f["noSpending"])}" data-apartment="{f["apartment"]}" '
        f'data-tax="{f["tax"]}" data-voucher="{f["voucher"]}" data-discount="{f["discountPayment"]}" '
        f'data-fee="{fee_value(card) if fee_value(card) is not None else ""}"'
    )
    if cols == "compact":
        return (
            f"<tr {data_attrs}><td data-label=\"카드\"><strong>{esc(card['name'])}</strong>"
            f'<span class="cmp-issuer">{esc(card["issuer"])}</span></td>'
            f'<td data-label="연회비">{esc(card["annualFee"])}</td>'
            f'<td data-label="전월실적">{esc(card["preMonth"])}</td>'
            f'<td data-label="핵심 혜택">{esc(benefit)}</td></tr>'
        )
    return (
        f"<tr {data_attrs}>"
        f'<td data-label="순위" class="cmp-rank-col"><span class="cmp-rank">{card["rank"]}</span></td>'
        f'<td data-label="카드"><strong>{esc(card["name"])}</strong>'
        f'<span class="cmp-issuer">{esc(card["issuer"])}</span>'
        f'<span class="cmp-links">{detail}</span></td>'
        f'<td data-label="연회비">{esc(card["annualFee"] or "카드사 확인")}</td>'
        f'<td data-label="전월실적">{esc(card["preMonth"] or "카드사 확인")}</td>'
        f'<td data-label="전월실적 포함·제외·할인건">{perf_html(card, compact=True)}</td>'
        f'<td data-label="주요 혜택">{esc(benefit)}</td>'
        f'<td data-label="확인일">{esc(card.get("verifiedAt","확인 필요"))}</td>'
        "</tr>"
    )


def table(cards: list[dict], caption: str, cols: str = "full", table_id: str = "") -> str:
    idattr = f' id="{table_id}"' if table_id else ""
    if cols == "compact":
        head = "<tr><th scope=\"col\">카드</th><th scope=\"col\">연회비</th><th scope=\"col\">전월실적</th><th scope=\"col\">핵심 혜택</th></tr>"
        klass = "cmp-table cmp-table--compact"
    else:
        head = (
            '<tr><th scope="col" class="cmp-rank-col">순위</th><th scope="col">카드 / 카드사</th><th scope="col">연회비</th>'
            '<th scope="col">전월실적</th><th scope="col">실적 포함·제외·할인건</th>'
            '<th scope="col">주요 혜택</th><th scope="col">확인일</th></tr>'
        )
        klass = "cmp-table"
    rows = "".join(card_row(c, cols) for c in cards)
    caption_html = f'<caption class="cmp-caption">{esc(caption)}</caption>' if caption else ""
    return (
        f'<div class="cmp-wrap"><table class="{klass}"{idattr}>{caption_html}'
        f"<thead>{head}</thead><tbody>{rows}</tbody></table></div>"
    )


def pros_cons(card: dict) -> str:
    pros = [esc(b) for b in card["benefits"][:3]]
    if card["flags"]["noSpending"]:
        pros.insert(0, "전월실적 조건이 없어 사용액과 상관없이 혜택이 적용됩니다.")
    cons = []
    if card["annualFee"] and "없음" not in card["annualFee"]:
        cons.append(f"연회비 {esc(card['annualFee'])}")
    if card["preMonth"] and "없음" not in card["preMonth"]:
        cons.append(f"전월실적 {esc(card['preMonth'])} 필요")
    outs = [r["text"] for r in card["perf"] if r["kind"] == "out"]
    if outs:
        cons.append(f"실적 제외: {esc(outs[0][:110] + ('…' if len(outs[0]) > 110 else ''))}")
    if card["flags"]["discountPayment"] == "out":
        cons.append("할인·적립 받은 결제는 해당 금액 전체가 전월실적에서 제외됩니다.")
    if not cons:
        cons.append("공식 상품설명서에서 혜택 제외 항목을 확인하세요.")
    return (
        '<div class="pros-cons">'
        f'<div class="pros"><h4>장점</h4><ul>{"".join(f"<li>{p}</li>" for p in pros)}</ul></div>'
        f'<div class="cons"><h4>단점·유의사항</h4><ul>{"".join(f"<li>{c}</li>" for c in cons)}</ul></div>'
        "</div>"
    )


def card_block(card: dict) -> str:
    badges = "".join(f'<span class="badge">{esc(b)}</span>' for b in card["badges"])
    return (
        '<article class="cmp-card">'
        f'<h3><span class="cmp-rank">{card["rank"]}</span> {esc(card["name"])}'
        f'<span class="cmp-issuer">{esc(card["issuer"])}</span></h3>'
        f"{pros_cons(card)}"
        f'<div class="cmp-perf">{perf_html(card)}</div>'
        f'<p class="card-item__badges">{badges}</p>'
        "</article>"
    )


def faq_html(items: list[tuple[str, str]]) -> str:
    body = "".join(f'<details class="faq-item"><summary>{esc(q)}</summary><p>{a}</p></details>' for q, a in items)
    return f'<section class="topic-guide" aria-labelledby="faq-h"><h2 id="faq-h">자주 묻는 질문</h2><div class="faq-list">{body}</div></section>'


def faq_schema(items: list[tuple[str, str]], url: str) -> dict:
    return {
        "@type": "FAQPage",
        "@id": f"{url}#faq",
        "mainEntity": [
            {"@type": "Question", "name": plain(q), "acceptedAnswer": {"@type": "Answer", "text": plain(a)}}
            for q, a in items
        ],
    }


def itemlist_schema(cards: list[dict], url: str, name: str) -> dict:
    items = []
    for i, c in enumerate(cards, 1):
        item = {"@type": "ListItem", "position": i, "name": c["name"]}
        if c.get("detailUrl"):
            item["url"] = c["detailUrl"]
        else:
            item["url"] = f"{SITE}/card/?tab=top&type={c['type']}"
        items.append(item)
    return {"@type": "ItemList", "@id": f"{url}#cards", "name": name, "numberOfItems": len(cards), "itemListElement": items}


def schema_block(graph: list[dict]) -> str:
    return (
        '<script type="application/ld+json">'
        + json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, separators=(",", ":"))
        + "</script>"
    )


# 마일리지·라운지 카드 페이지 → 마일지도 역링크 (2026-12-12).
# /air/가 이 두 페이지로 링크하는데 반대 방향 링크가 없어, 주제가 가까운 두 서비스를 서로 잇는다.
AIR_LINK_TOPICS = {"mileage", "lounge"}
AIR_LINK_SECTION = (
    '<section class="topic-guide" aria-labelledby="air-link-h"><h2 id="air-link-h">모은 마일리지로 탈 좌석 찾기</h2>'
    '<p>대한항공 마일리지로 예약할 수 있는 프레스티지·일등석 보너스 좌석은 '
    '<a href="/air/">마일지도 대한항공 보너스 좌석 조회</a>에서 노선·날짜별로 볼 수 있고, '
    '필요한 마일은 <a href="/air/mileage/">대한항공 마일리지 공제표</a>에서 확인할 수 있습니다. '
    '예약이 열리는 시점은 <a href="/air/award-seat-opening/">보너스 좌석 오픈일</a>에 정리했습니다.</p></section>'
)


def related_nav(current: str) -> str:
    links = ['<a href="/card/picking/"><strong>🧮 내 소비 피킹률 계산기</strong></a>']
    for slug, cfg in TOPICS.items():
        if slug == current:
            continue
        links.append(f'<a href="/card/{slug}/">{esc(cfg["nav"])}</a>')
    # 손으로 관리하는 주제 페이지(생성 대상 아님)도 다른 주제에서 들어올 수 있게 둔다.
    links.append('<a href="/card/network-benefits/">국제브랜드 등급 혜택</a>')
    links.append('<a href="/card/">이달의 카드지도 전체</a>')
    return f'<nav class="src-list" aria-label="카드 혜택 주제별 비교">{"".join(links)}</nav>'


def examples_section(examples: list[tuple[str, str]]) -> str:
    """주제와 이어지는 사례 설명 페이지 링크 (고아 페이지 방지, 2026-12-12)."""
    items = "".join(f'<li><a href="{esc(url)}">{esc(label)}</a></li>' for url, label in examples)
    return f'<section class="topic-guide"><h2>사례로 보는 계산</h2><ul>{items}</ul></section>'


def sources_section(cards: list[dict], extra: str = "") -> str:
    def source_link(card: dict) -> str:
        if not card.get("detailUrl"):
            return "카드사 공식 상품설명서 확인"
        url = esc(card["detailUrl"])
        return f'<a href={url} target=_blank rel="noopener nofollow">카드 상세·이용조건</a>'

    rows = "".join(
        f'<tr><th scope="row">{esc(c["name"])}</th><td>{esc(c["issuer"])}</td>'
        f'<td>{source_link(c)}</td>'
        f"<td>{esc(c.get('verifiedAt', '확인 필요'))}</td></tr>"
        for c in cards
    )
    return (
        '<section class="topic-guide" aria-labelledby="src-h"><h2 id="src-h">출처와 최종 확인일</h2>'
        "<p>카드 종류·연회비·전월실적·혜택은 카드고릴라 상품 정보와 카드사 공식 안내를 대조합니다. 카드별 기존 확인일 및 최신 변경분 날짜를 별도 표시합니다. "
        "표에 적힌 실적 포함·제외는 카드사 상품설명서의 전월 이용실적 제외 조항을 카드별로 옮긴 것이며, 약관 원문을 확인하지 못한 항목은 추측하지 않고 ‘확인 필요’로 남깁니다.</p>"
        + extra
        + '<div class="cmp-wrap"><table class="cmp-table cmp-table--compact"><caption class="cmp-caption">카드별 출처·확인일</caption>'
        "<thead><tr><th scope=\"col\">카드</th><th scope=\"col\">발급사</th><th scope=\"col\">출처</th><th scope=\"col\">확인일</th></tr></thead>"
        f"<tbody>{rows}</tbody></table></div></section>"
    )


def filter_bar(table_id: str) -> str:
    return f"""
<section class="filterbar" aria-label="비교표 필터">
  <div class="filterbar__row">
    <label>카드사 <select data-filter="issuer" data-target="{table_id}"><option value="">전체</option></select></label>
    <label>전월실적 <select data-filter="nospend" data-target="{table_id}"><option value="">전체</option><option value="1">실적 조건 없음</option><option value="0">실적 조건 있음</option></select></label>
    <label>관리비 실적 <select data-filter="apartment" data-target="{table_id}"><option value="">전체</option><option value="in">포함</option><option value="out">제외</option><option value="unknown">확인 필요</option></select></label>
    <label>세금 실적 <select data-filter="tax" data-target="{table_id}"><option value="">전체</option><option value="out">제외</option><option value="in">포함</option><option value="unknown">확인 필요</option></select></label>
    <label>상품권 실적 <select data-filter="voucher" data-target="{table_id}"><option value="">전체</option><option value="out">제외</option><option value="in">포함</option><option value="unknown">확인 필요</option></select></label>
    <label>할인 결제건 <select data-filter="discount" data-target="{table_id}"><option value="">전체</option><option value="in">실적 포함</option><option value="out">실적 제외</option><option value="none">실적 조건 없음</option></select></label>
    <label>정렬 <select data-sort="fee" data-target="{table_id}"><option value="">기본 순서</option><option value="asc">연회비 낮은 순</option><option value="desc">연회비 높은 순</option></select></label>
    <span class="filterbar__count" data-count-for="{table_id}"></span>
  </div>
  <p class="filterbar__note">필터는 표에 이미 들어 있는 데이터를 보여 주는 방식이라, 스크립트가 없어도 전체 표가 그대로 보입니다.</p>
</section>
<script>
(function(){{
  var bar = document.currentScript.previousElementSibling;
  var table = document.getElementById('{table_id}');
  if(!bar || !table) return;
  var rows = [].slice.call(table.tBodies[0].rows);
  var count = bar.querySelector('[data-count-for]');
  function apply(){{
    var sel = bar.querySelectorAll('select[data-filter]');
    var shown = 0;
    rows.forEach(function(r){{
      var ok = true;
      [].forEach.call(sel, function(s){{
        var v = s.value; if(!v) return;
        var key = s.getAttribute('data-filter');
        var attr = 'data-' + (key === 'nospend' ? 'nospend' : key);
        if(r.getAttribute(attr) !== v) ok = false;
      }});
      r.hidden = !ok; if(ok) shown++;
    }});
    if(count) count.textContent = shown + '개 카드 표시';
  }}
  var issuers = {{}};
  rows.forEach(function(r){{ issuers[r.getAttribute('data-issuer')] = 1; }});
  var sel = bar.querySelector('select[data-filter="issuer"]');
  Object.keys(issuers).filter(Boolean).sort().forEach(function(n){{ var o=document.createElement('option'); o.value=n; o.textContent=n; sel.appendChild(o); }});
  [].forEach.call(bar.querySelectorAll('select'), function(s){{ s.addEventListener('change', apply); }});
  var sort = bar.querySelector('select[data-sort]');
  if(sort) sort.addEventListener('change', function(){{
    var dir = sort.value; if(!dir) return;
    rows.slice().sort(function(a,b){{
      var av = parseInt(a.getAttribute('data-fee')||'999999999',10), bv = parseInt(b.getAttribute('data-fee')||'999999999',10);
      return dir === 'asc' ? av-bv : bv-av;
    }}).forEach(function(r){{ r.parentNode.appendChild(r); }});
  }});
  apply();
}})();
</script>"""


# ---------------------------------------------------------------- computed FAQ
def fee_sorted(cards: list[dict]) -> list[dict]:
    return sorted([c for c in cards if fee_value(c) is not None], key=fee_value)


def names(cards: list[dict], limit: int = 6) -> str:
    shown = [c["name"] for c in cards[:limit]]
    rest = len(cards) - len(shown)
    return ", ".join(shown) + (f" 외 {rest}장" if rest > 0 else "")


def data_faqs(cards: list[dict], label: str) -> list[tuple[str, str]]:
    out = []
    cheap = fee_sorted(cards)
    if cheap:
        c = cheap[0]
        out.append((
            f"{label} 중 연회비가 가장 낮은 카드는?",
            f"{esc(c['name'])}입니다. 연회비는 {esc(c['annualFee'])}, 전월실적은 {esc(c['preMonth'] or '카드사 확인')}입니다. "
            f"연회비만으로 우열을 정할 수는 없으니 실적 조건과 월 할인 한도를 함께 보세요.",
        ))
    zero = [c for c in cards if c["flags"]["noSpending"]]
    if zero and len(zero) < len(cards):
        out.append((
            f"{label} 중 전월실적 조건이 없는 카드는?",
            f"{esc(names(zero))} 모두 전월실적 조건 없이 혜택이 적용되는 카드입니다(실적 조건 ‘없음’ 표기 기준). "
            "다만 혜택에서 제외되는 결제 항목은 카드마다 다르므로 각 카드의 제외 항목을 확인하세요.",
        ))
    elif len(zero) < len(cards):
        out.append((
            f"{label} 중 전월실적 조건이 없는 카드는?",
            "이 목록에는 없습니다. 전월실적 조건이 없는 신용카드는 전월실적 없는 신용카드 페이지에서 따로 정리합니다.",
        ))
    incl = [c for c in cards if c["flags"]["apartment"] == "in"]
    excl = [c for c in cards if c["flags"]["apartment"] == "out"]
    unknown = [c for c in cards if c["flags"]["apartment"] == "unknown" and not c["flags"]["noSpending"]]
    parts = []
    if incl:
        parts.append(f"아파트관리비가 전월실적에 포함된다고 표기된 카드는 {esc(names(incl))}입니다")
    if excl:
        parts.append(f"제외 대상으로 명시된 카드는 {esc(names(excl))}입니다")
    if unknown:
        parts.append(f"{esc(names(unknown))}는 실적 포함·제외 조항에 관리비가 따로 적혀 있지 않아 확인이 필요합니다")
    out.append((
        "아파트관리비가 전월실적에 포함되는 카드는?",
        ("; ".join(parts) + "." if parts else "이 목록에서는 관리비 실적 인정 여부가 확인된 카드가 없습니다.") +
        " 관리비 할인 대상 여부와 실적 인정 여부는 서로 다른 조항이므로 카드사 상품설명서에서 따로 확인해야 합니다.",
    ))
    d_in = [c for c in cards if c["flags"]["discountPayment"] == "in"]
    d_out = [c for c in cards if c["flags"]["discountPayment"] == "out"]
    ans = []
    if d_in:
        ans.append(f"할인·적립을 받은 결제도 승인금액 기준으로 전월실적에 포함되는 카드는 {esc(names(d_in))}입니다")
    if d_out:
        ans.append(f"할인받은 결제 금액 전체가 실적에서 빠지는 카드는 {esc(names(d_out))}입니다")
    out.append((
        "할인받은 결제가 전월실적에 포함되나요?",
        ("; ".join(ans) + "." if ans else "이 목록의 카드는 할인·적립 결제건의 실적 인정 여부가 확인되지 않았습니다."),
    ))
    return out


# ---------------------------------------------------------------- page render
def render(slug: str, cfg: dict, data: dict) -> tuple[str, str]:
    cards = cfg["cards"](data)
    # 카드 수가 바뀌어도 제목·설명·FAQ의 "N장"이 표와 어긋나지 않게 실제 개수로 채운다.
    count = str(len(cards))
    cfg = {k: (v.replace("{n}", count) if isinstance(v, str) else v) for k, v in cfg.items()}
    cfg["faq"] = [(q.replace("{n}", count), a.replace("{n}", count)) for q, a in cfg["faq"]]
    url = f"{SITE}/card/{slug}/"
    title = cfg["title"]
    desc = cfg["description"]
    graph = [
        {
            "@type": "CollectionPage",
            "@id": f"{url}#webpage",
            "url": url,
            "name": title,
            "description": desc,
            "inLanguage": "ko-KR",
            "dateModified": f"{card_data.CONFIRM}T09:00:00+09:00",
            "isPartOf": {"@type": "WebSite", "@id": "https://dailyfoodfighter.com/#website", "name": "Everyday.zip", "url": f"{SITE}/"},
            "publisher": {"@type": "Organization", "@id": "https://dailyfoodfighter.com/#organization", "name": "Everyday.zip", "url": f"{SITE}/"},
            "breadcrumb": {"@id": f"{url}#breadcrumb"},
            "mainEntity": {"@id": f"{url}#cards"},
        },
        {
            "@type": "BreadcrumbList",
            "@id": f"{url}#breadcrumb",
            "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": "Everyday.zip", "item": f"{SITE}/"},
                {"@type": "ListItem", "position": 2, "name": "이달의 카드지도", "item": f"{SITE}/card/"},
                {"@type": "ListItem", "position": 3, "name": cfg["h1"], "item": url},
            ],
        },
    ]
    if cards:
        graph.append(itemlist_schema(cards, url, f"{cfg['h1']} 카드 비교"))
    authored = list(cfg["faq"])
    seen_text = re.sub(r"[\s?？.·,]", "", " ".join(q for q, _ in authored))
    KEYS = {
        "연회비가 가장 낮은": "연회비가장낮은",
        "전월실적 조건이 없는": "전월실적조건이없는",
        "아파트관리비가 전월실적에": "아파트관리비가전월실적에",
        "할인받은 결제가": "할인받은결제",
    }
    extra = []
    if cards:
        for q, a in data_faqs(cards, cfg.get("faq_label", "이 유형")):
            if any(k in q and v in seen_text for k, v in KEYS.items()):
                continue
            extra.append((q, a))
    faqs = authored + extra
    graph.append(faq_schema(faqs, url))

    hero = (
        f'<header class="air-hero"><p class="air-hero__eyebrow">{esc(cfg["eyebrow"])}</p>'
        f"<h1>{esc(cfg['h1'])}</h1>"
        f"<p>{esc(cfg['lead'])}</p>"
        f'<p class="air-hero__meta"><span>비공식 참고용 비교 도구</span><span>{esc(data["confirmDateText"])}</span>'
        f'<a href="/editorial-policy/">검증 기준</a></p></header>'
    )
    definition = (
        '<section class="topic-guide" aria-labelledby="def-h"><h2 id="def-h">이 페이지에서 비교하는 것</h2>'
        f"<p>{cfg['definition']} 모든 카드는 신용카드만 다루며, 체크·선불카드는 제외했습니다. "
        '발급 캐시백·연회비·전월실적 전체 기준은 <a href="/card/">이달의 카드지도</a>에 정리되어 있습니다.</p></section>'
    )
    criteria = (
        '<section class="topic-guide" aria-labelledby="crit-h"><h2 id="crit-h">카드 선택 기준</h2><ul>'
        + "".join(f"<li>{c}</li>" for c in cfg["criteria"])
        + "</ul></section>"
    )

    body_parts = [hero, definition, criteria]
    body_parts.extend(cfg["blocks"](cards, data))
    if cfg.get("show_cards", True):
        body_parts.append(
            f'<section class="topic-guide" aria-labelledby="detail-h"><h2 id="detail-h">{esc(cfg["label"])} 카드별 장점과 유의사항</h2>'
            + "".join(card_block(c) for c in cards)
            + "</section>"
        )
    body_parts.append(faq_html(faqs))
    if slug in AIR_LINK_TOPICS:
        body_parts.append(AIR_LINK_SECTION)
    if cfg.get("examples"):
        body_parts.append(examples_section(cfg["examples"]))
    body_parts.append(f'<section class="topic-guide"><h2>다른 신용카드 비교 페이지</h2>{related_nav(slug)}</section>')
    share_prompt = f"{cfg['label']} 순위, 지인에게 공유해 보세요"

    page = f"""<!doctype html>
<html lang="ko"><head>
{HEAD_ICONS}<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta name="theme-color" content="#b45309">
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
<link rel="canonical" href="{url}">
<meta property="og:type" content="article">
<meta property="og:locale" content="ko_KR">
<meta property="og:site_name" content="Everyday.zip">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="https://dailyfoodfighter.com/card/og-card.jpg">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{esc(title)}">
<meta name="twitter:description" content="{esc(desc)}">
<meta name="twitter:image" content="https://dailyfoodfighter.com/card/og-card.jpg">
<link rel="stylesheet" href="/air/assets/air-app.css?v=22">
<link rel="stylesheet" href="/card/assets/card-topics.css?v={CSS_VERSION}">
{schema_block(graph)}
{ANALYTICS}</head>
<body><main class="card-main">
<a class="dff-home-back" href="/card/">← 이달의 카드지도</a>
{"".join(body_parts)}
<div class="dff-share" data-dff-share="{share_prompt}" data-dff-share-note="링크를 복사해 카카오톡·단톡방에 붙여넣으면 같은 비교표가 열립니다."></div>
<script src="/assets/dff-share.js" defer></script>
<footer class="card-foot">정보 제공 목적의 비공식 비교 서비스입니다. 카드 발급·결제 대행을 하지 않습니다. 혜택·실적·지급 조건은 변경될 수 있으며 최종 판단은 카드사 공식 약관을 기준으로 합니다. <a href="/card/">카드지도 홈</a> · <a href="/blog/">여행 가이드</a> · <a href="/editorial-policy/">콘텐츠 검증 기준</a> · <a href="/">Everyday.zip</a></footer>
</main></body></html>
"""
    return page, url


def write_css() -> None:
    src = ROOT / "card" / "_src"
    css = (src / "base.css").read_text(encoding="utf-8") + "\n" + (src / "topics.css").read_text(encoding="utf-8")
    out = ROOT / "card" / "assets" / "card-topics.css"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(css, encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()

    data = card_data.load()
    card_data.CONFIRM = data["confirmDate"]
    verification = json.loads((ROOT / "card" / "_src" / "card-verification.json").read_text(encoding="utf-8"))
    vmap = {v["name"]: v for v in verification["cards"]}
    for card in data["cards"]:
        card["verifiedAt"] = vmap.get(card["name"], {}).get("checkedAt", "확인 필요")
    problems: list[str] = []
    written = []

    for slug, cfg in TOPICS.items():
        page, url = render(slug, cfg, data)
        path = ROOT / "card" / slug / "index.html"
        if args.check:
            if not path.exists():
                problems.append(f"{slug}: 파일 없음")
                continue
            current = path.read_text(encoding="utf-8")
            if current != page:
                problems.append(f"{slug}: 원본 데이터와 페이지가 다릅니다(재생성 필요)")
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(page, encoding="utf-8")
            written.append(str(path.relative_to(ROOT)))

    verification = json.loads((ROOT / "card" / "_src" / "card-verification.json").read_text(encoding="utf-8"))
    vmap = {v["name"]: v for v in verification["cards"]}
    payload = {
        "_note": "card/index.html 단일 원본에서 자동 생성된 데이터입니다. 직접 수정하지 마세요.",
        "verifiedAt": verification["checkedAt"],
        "cardTypePolicy": verification["policy"],
        "site": SITE,
        "path": "/card/",
        "confirmDate": data["confirmDate"],
        "confirmDateText": data["confirmDateText"],
        "types": [
            {
                "slug": t["slug"],
                "name": card_data.TYPE_META[t["slug"]]["name"],
                "description": t["description"],
                "cards": [
                    {k: c[k] for k in ["rank", "name", "issuer", "annualFee", "preMonth", "perf", "benefits", "badges", "detailUrl"]}
                    | {"type": t["slug"], "perfFlags": c["flags"],
                       "cardType": vmap.get(c["name"], {}).get("cardType", "신용"),
                       "cardTypeSource": vmap.get(c["name"], {}).get("category_source", ""),
                       "verifiedAt": vmap.get(c["name"], {}).get("checkedAt", card_data.CONFIRM)}
                    for c in t["cards"]
                ],
            }
            for t in data["types"]
        ],
        "faq": data["faq"],
        "verificationNotes": [{"name": v["name"], "note": v["note"]} for v in verification["cards"] if v["note"]],
    }
    json_path = ROOT / "card" / "data" / "card-data.json"
    if args.check:
        if not json_path.exists() or json.loads(json_path.read_text(encoding="utf-8")) != payload:
            problems.append("card/data/card-data.json이 오래되었습니다")
    else:
        json_path.parent.mkdir(parents=True, exist_ok=True)
        json_path.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        write_css()
        written.append(str(json_path.relative_to(ROOT)))

    if args.check:
        if problems:
            print("FAIL")
            for p in problems:
                print(" -", p)
            return 1
        print("OK: 13개 페이지·데이터 JSON이 원본과 일치합니다.")
        return 0

    print(f"generated {len(written)} files")
    for w in written:
        print(" ", w)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
