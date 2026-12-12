#!/usr/bin/env python3
"""2026-11-29: 9개 서비스 메뉴 SEO 보강 — FAQ(본문+FAQPage JSON-LD)·관련 서비스 링크 삽입.

각 페이지의 실제 기능·데이터 기준으로 쓴 질문/답변을 본문 하단에 넣고,
같은 텍스트를 FAQPage 구조화 데이터로 함께 넣는다(질문·답변 문구 동일).
기존 기능 JS·데이터는 건드리지 않고 HTML 블록만 추가한다.
"""
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent

STYLE = """<style>
/* 서비스 FAQ — 2026-11-29 SEO 보강(페이지 팔레트의 --svc-accent만 페이지별로 바꿔 씀) */
.svc-faq{max-width:1120px;margin:44px auto 0;padding:0 20px;color:var(--svc-ink,#202c36);line-height:1.7;font-size:15px}
.svc-faq *{box-sizing:border-box}
.svc-faq__inner{border-top:1px solid var(--svc-line,#e2e8f0);padding-top:26px}
.svc-faq h2{font-size:1.32rem;line-height:1.35;margin:0 0 6px;color:var(--svc-ink,#202c36);letter-spacing:-.01em}
.svc-faq__lead{margin:0 0 16px;font-size:.92rem;color:var(--svc-muted,#64748b)}
.svc-faq__list{display:grid;gap:10px}
.svc-faq__item{background:var(--svc-card,#fff);border:1px solid var(--svc-line,#e2e8f0);border-radius:12px;padding:14px 16px}
.svc-faq__item h3{margin:0 0 6px;font-size:.98rem;line-height:1.45;color:var(--svc-ink,#202c36)}
.svc-faq__item p{margin:0;font-size:.92rem;line-height:1.7;color:var(--svc-body,#475569)}
.svc-faq__related{margin:18px 0 0;display:flex;flex-wrap:wrap;gap:6px 16px;font-size:.9rem}
.svc-faq__related a{color:var(--svc-accent,#0f766e);font-weight:700;text-decoration:underline;text-underline-offset:3px}
@media(max-width:600px){.svc-faq{margin-top:34px;padding:0 16px;font-size:14.5px}.svc-faq__item{padding:12px 13px}}
</style>"""


def esc(t):
    return (t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))


def block(quid, title, lead, faqs, related, theme, max_width=None):
    items = "\n".join(
        f'      <div class="svc-faq__item"><h3>Q. {esc(q)}</h3><p>{esc(a)}</p></div>'
        for q, a in faqs
    )
    links = "".join(f'<a href="{h}">{esc(l)}</a>' for h, l in related)
    nav = f'\n    <nav class="svc-faq__related" aria-label="관련 서비스">{links}</nav>' if links else ""
    style = theme
    if max_width:
        style = theme.replace("</style>", f"\n.svc-faq{{max-width:{max_width}}}\n</style>")
    return f"""{style}
<section class="svc-faq" id="{quid}" aria-labelledby="{quid}-title">
  <div class="svc-faq__inner">
    <h2 id="{quid}-title">{esc(title)}</h2>
    <p class="svc-faq__lead">{esc(lead)}</p>
    <div class="svc-faq__list">
{items}
    </div>{nav}
  </div>
</section>
"""


def faq_jsonld(url, faqs):
    data = {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "@id": url + "#faq",
        "mainEntity": [
            {
                "@type": "Question",
                "name": q,
                "acceptedAnswer": {"@type": "Answer", "text": a},
            }
            for q, a in faqs
        ],
    }
    return '<script type="application/ld+json">\n' + json.dumps(data, ensure_ascii=False, indent=2) + "\n</script>\n"


THEME = {
    "air": STYLE.replace(".svc-faq{", ".svc-faq{--svc-ink:#0f2340;--svc-line:#e2e8f0;--svc-muted:#64748b;--svc-body:#334155;--svc-accent:#1d4ed8;", 1),
    "map": STYLE.replace(".svc-faq{", ".svc-faq{--svc-ink:#332323;--svc-line:#efdcd6;--svc-muted:#765b57;--svc-body:#5b403b;--svc-accent:#b73832;", 1),
    "macro": STYLE.replace(".svc-faq{", ".svc-faq{--svc-ink:#14342f;--svc-line:#dbe7e3;--svc-muted:#5b6b66;--svc-body:#3d4d49;--svc-accent:#0f766e;", 1),
    "hotel": STYLE.replace(".svc-faq{", ".svc-faq{--svc-ink:#2b2140;--svc-line:#e6e1f0;--svc-muted:#6f6889;--svc-body:#4a4361;--svc-accent:#6d28d9;", 1),
    "card": STYLE.replace(".svc-faq{", ".svc-faq{--svc-ink:#2f2418;--svc-line:#ecdfcc;--svc-muted:#8a7355;--svc-body:#57483a;--svc-accent:#b45309;", 1),
    "games": STYLE.replace(".svc-faq{", ".svc-faq{--svc-ink:#111827;--svc-line:#e5e7eb;--svc-muted:#5b6577;--svc-body:#374151;--svc-accent:#b74637;", 1),
    "cal": STYLE.replace(".svc-faq{", ".svc-faq{--svc-ink:#382c2a;--svc-line:#ebddd7;--svc-muted:#75645e;--svc-body:#5c4944;--svc-accent:#a93d30;", 1),
    "benefits": STYLE.replace(".svc-faq{", ".svc-faq{--svc-ink:#1f3d31;--svc-line:#dce8e1;--svc-muted:#647768;--svc-body:#3f5449;--svc-accent:#2a8266;", 1),
    "portal": STYLE.replace(".svc-faq{", ".svc-faq{--svc-ink:#18181b;--svc-line:#e5e7eb;--svc-muted:#6b7280;--svc-body:#3f3f46;--svc-accent:#18181b;", 1),
}

PAGES = {}

PAGES["index.html"] = dict(
    url="https://dailyfoodfighter.com/",
    quid="svc-faq",
    theme=THEME["portal"],
    anchor="\n</div>\n\n<style>\n  .living-guide .living-card__icon[data-portal-emoji] {",
    insert_at="before",
    title="자주 묻는 질문",
    lead="Everyday.zip의 서비스와 이용 방법을 한눈에 정리했습니다.",
    faqs=[
        ("Everyday.zip은 어떤 사이트인가요?",
         "생활 계산기 12종, 유튜브·미슐랭 맛집 지도, 국내 숙소와 해외 호텔 지도, 대한항공 보너스 좌석 마일지도, 이달의 카드지도, 힐튼 포인트 숙박 비교, 정책·복지 혜택 찾기, 공포탐욕지수·VIX 경제지표, 무료 웹게임 4종을 한곳에 모은 생활 도구 포털입니다. 모든 서비스를 회원가입 없이 무료로 이용할 수 있습니다."),
        ("대한항공 마일리지 보너스 좌석은 어디에서 조회하나요?",
         "상단 '항공 마일리지' 카드의 마일지도(/air/)에서 출발·도착 공항과 조회 월을 고르면 프레스티지(P)·일등석(F) 보너스 좌석 유무를 로그인 없이 확인할 수 있습니다. 매일 오전 9시 5분(KST)에 새로 열리는 360일 후 좌석을 반영합니다."),
        ("이달의 카드 발급 캐시백은 어떻게 비교하나요?",
         "이달의 카드지도(/card/)에서 네이버페이·카카오페이·아정당·카드고릴라 4개 플랫폼의 카드 발급 캐시백을 카드사별로 비교하고, 실수령(캐시백 − 연회비)과 9개 유형별 추천 카드 TOP 5의 연회비·전월실적을 확인할 수 있습니다."),
        ("미슐랭 맛집이나 유튜브에 나온 맛집은 어디서 찾나요?",
         "한입지도(/map/)에서 유튜브 영상에 소개된 국내 맛집과 미슐랭 가이드 등재 식당을, 한밤지도에서 국내 숙소를, 해외지도에서 해외 체인 호텔과 미쉐린 레스토랑을 지도에서 찾을 수 있습니다."),
        ("계산기는 무료인가요? 회원가입이 필요한가요?",
         "한번에 계산기(/cal/)의 12종 계산기는 모두 무료이고 회원가입이나 로그인이 필요 없습니다. 계산은 브라우저 안에서 이루어지며 입력한 값은 서버에 저장되지 않습니다. 환율 계산만 통화 코드를 외부 API로 보냅니다."),
        ("표시되는 정보는 어떤 출처를 기준으로 하나요?",
         "대한항공 공식 공제표, 정부24·기업마당 공고, 카드사 공지와 카드 플랫폼 이벤트 페이지, CNN 공포탐욕지수·미 재무부·FRED·미 노동통계국 등 공개 데이터를 기준으로 정리합니다. 모든 정보는 참고용이며 의료·세무·투자 판단을 대신하지 않습니다."),
    ],
    related=[],
)

PAGES["blog/index.html"] = dict(
    url="https://dailyfoodfighter.com/blog/",
    quid="svc-faq",
    theme=THEME["portal"],
    anchor="\n</div>\n",
    insert_at="before_last",
    title="자주 묻는 질문",
    lead="영양학 블로그의 글과 자료 기준을 정리했습니다.",
    faqs=[
        ("영양학 블로그에서는 어떤 글을 볼 수 있나요?",
         "식재료별 영양성분과 효능, 고르는 법, 손질·보관, 조리법을 실제로 장보고 조리해 먹어본 경험과 함께 정리합니다. 글마다 기준량(100g 등)과 출처를 밝히고, 표와 계산 예시를 함께 담습니다."),
        ("영양성분 수치는 어떤 자료를 기준으로 하나요?",
         "식품의약품안전처 식품영양성분 DB, 농촌진흥청 국가표준식품성분표, 미국 USDA FoodData Central 등 공개 자료를 기준으로 정리하고, 글마다 기준 중량과 출처를 표시합니다."),
        ("영어로 쓴 글도 있나요?",
         "네. 같은 주제를 영어로 쓴 글을 /en/에서 볼 수 있고, 각 글 상단의 English 링크로 바로 이동할 수 있습니다."),
        ("식재료 영양을 직접 계산해 볼 수 있나요?",
         "식재료 영양 계산(/nutrition-calculator/)에서 재료와 중량을 넣어 열량과 영양소를 계산할 수 있습니다. 식재료 백과(/category/ingredients/)와 태그(/tags/)에서 주제별로 글을 찾을 수 있습니다."),
        ("레시피와 보관 팁도 있나요?",
         "있습니다. 손질 순서와 보관 기간, 실제 조리 과정을 사진과 함께 담고, 그 요리에서 챙길 수 있는 영양 포인트를 함께 설명합니다."),
    ],
    related=[("/cal/", "생활 계산기 12종"), ("/nutrition-calculator/", "식재료 영양 계산"), ("/map/", "맛집·숙소 지도")],
)

PAGES["cal/index.html"] = dict(
    url="https://dailyfoodfighter.com/cal/",
    quid="svc-faq",
    theme=THEME["cal"],
    anchor='<footer class="cal-footer">',
    insert_at="before",
    title="자주 묻는 질문",
    lead="한번에 계산기 12종의 이용 방법과 결과를 대할 때의 기준입니다.",
    faqs=[
        ("한번에 계산기에서는 어떤 계산기를 쓸 수 있나요?",
         "기본·공학용, 날짜·디데이, 부동산 세금·비용, 예금·적금·대출 이자, 환율, 급여·퇴직·실업급여, 시간, 나이, 단위 변환, 건강·체중, 대한항공 마일리지 가치, 호텔 포인트 가치까지 12종을 제공합니다."),
        ("연봉 실수령액은 어디서 계산하나요?",
         "급여·퇴직·실업급여 계산기에서 연봉 또는 월급과 부양가족 수를 입력하면 소득세·지방소득세와 4대보험 공제를 반영한 예상 실수령액을 확인할 수 있습니다. 시급·주휴수당, 퇴직금, 실업급여도 같은 계산기에서 계산합니다."),
        ("대한항공 마일리지 가치나 호텔 포인트 가치는 어떻게 계산하나요?",
         "마일리지 가치 계산기는 같은 노선·좌석의 현금 항공권 가격과 필요한 마일리지를 비교해 1마일 가치를 계산합니다. 호텔 포인트 계산기는 세금 포함 현금가와 필요 포인트로 1포인트 가치(원/P)를 계산합니다."),
        ("회원가입이나 결제가 필요한가요?",
         "필요 없습니다. 12종 모두 무료이며 로그인 없이 바로 계산합니다. 입력한 값은 브라우저 안에서만 계산되고 서버에 저장되지 않으며, 환율 계산만 통화 코드를 외부 API로 보냅니다."),
        ("계산 결과를 계약이나 신고에 그대로 써도 되나요?",
         "계산 결과는 입력 조건에 따른 참고값입니다. 세율·보험료율·급여 기준과 법령은 바뀌므로, 신고나 계약 전에는 국세청·근로복지공단 등 공식 자료와 실제 고지 금액을 확인하세요."),
    ],
    related=[("/air/", "대한항공 마일지도"), ("/card/", "이달의 카드지도"), ("/macro/", "경제지표지도"), ("/benefits/", "정책·복지 혜택")],
)

PAGES["air/index.html"] = dict(
    url="https://dailyfoodfighter.com/air/",
    quid="air-faq",
    theme=THEME["air"],
    anchor='<footer style="max-width:1120px;margin:36px auto 0;',
    insert_at="before",
    title="대한항공 보너스 좌석 조회 — 자주 묻는 질문",
    lead="마일지도에서 보너스 좌석을 조회할 때 가장 많이 나오는 질문입니다.",
    faqs=[
        ("대한항공 보너스 좌석은 어떻게 조회하나요?",
         "출발·도착 공항과 여정(편도·왕복), 조회 월을 고르면 노선별로 프레스티지(P)·일등석(F) 보너스 좌석이 있는지 표시됩니다. 대한항공 로그인 없이 조회할 수 있습니다."),
        ("마일지도 데이터는 언제 갱신되나요?",
         "매일 오전 9시 5분(KST)에 예약 가능일이 열리는 360일 후의 보너스 좌석을 새로 조회해 반영합니다. 좌석 변동은 마지막 조회 후 2시간 이상 지난 노선·월부터 순차적으로 다시 조회합니다."),
        ("P·F 표식과 NEW 표식은 무슨 뜻인가요?",
         "P는 프레스티지(비즈니스) 보너스 좌석, F는 일등석 보너스 좌석입니다. NEW는 이전 갱신에서는 좌석이 없다가 이번 갱신에서 생긴 경우에만 붙고, 최초 수집이나 미조회 상태에서 바뀐 기록에는 붙지 않습니다."),
        ("조회 결과가 실제 예약 가능 여부와 같은가요?",
         "마지막 수집 시점의 현황이라 실제 예약 가능 여부를 보장하지 않습니다. 보너스 좌석은 수시로 풀리고 회수되므로 발권 전 대한항공 공식 사이트에서 다시 확인하세요."),
        ("필요한 마일리지는 어떻게 확인하나요?",
         "공제표(/air/mileage/)에서 권역·좌석 등급별 평수기·성수기 공제 마일을 확인하고, 보너스 핫픽 대상 노선·날짜는 적용 마일리지를 함께 표시합니다. 현금가와 비교한 1마일 가치는 마일리지 가치 계산기(/cal/miles/)에서 계산합니다."),
        ("일등석 좌석만 따로 볼 수 있나요?",
         "네. 일등석 전용 페이지(/air/first/)에서 일등석 보너스 좌석이 확인된 노선과 날짜만 날짜순으로 볼 수 있습니다."),
    ],
    related=[("/air/mileage/", "대한항공 마일리지 공제표"), ("/air/first/", "일등석 보너스 좌석"), ("/air/calendar/", "노선 지도·달력으로 보기"), ("/cal/miles/", "마일리지 가치 계산기")],
)

PAGES["air/mileage/index.html"] = dict(
    url="https://dailyfoodfighter.com/air/mileage/",
    quid="air-faq",
    theme=THEME["air"],
    anchor='<footer style="max-width:1120px;margin:36px auto 0;',
    insert_at="before",
    title="대한항공 마일리지 공제표 — 자주 묻는 질문",
    lead="공제표를 읽고 왕복·성수기 마일을 계산하는 방법입니다.",
    faqs=[
        ("대한항공 마일리지 공제표는 어떻게 읽나요?",
         "출발 권역과 도착 권역, 좌석 등급(프레스티지·일등석), 평수기·성수기, 편도·왕복 기준으로 공제 마일을 확인합니다. 표의 값은 편도 기준이며 왕복은 가는 편과 오는 편의 공제 마일을 각각 더합니다."),
        ("성수기에는 마일리지가 얼마나 더 필요한가요?",
         "탑승일이 성수기 기간에 들면 성수기 공제 마일이 적용됩니다. 왕복은 가는 편·오는 편의 성수기 여부를 각각 판단해 더하므로 한쪽만 성수기면 그 구간만 성수기 마일이 붙습니다. 6월·11월처럼 성수기가 없는 달은 평수기로 계산합니다."),
        ("프레스티지와 일등석 공제 마일은 얼마나 차이 나나요?",
         "같은 권역이라도 일등석 공제 마일이 프레스티지보다 높습니다. 정확한 값은 위 공제표에서 좌석 등급을 바꿔 확인하세요."),
        ("세금과 유류할증료도 마일에 포함되나요?",
         "포함되지 않습니다. 보너스 항공권을 발권할 때 세금·유류할증료는 마일리지와 별도로 현금 부과됩니다."),
        ("보너스 핫픽 할인은 어떻게 적용되나요?",
         "대한항공이 특정 노선·기간에 공제 마일을 할인하는 프로모션으로, 신규 발권에만 적용됩니다. 공제표 화면에 핫픽 적용 마일리지를 함께 표시하며, 실제 적용 여부는 대한항공 예매 화면의 할인 표시로 확인해야 합니다."),
        ("보유 마일리지로 어디까지 갈 수 있는지 계산할 수 있나요?",
         "공제표 상단의 '내 마일리지로 어디 갈 수 있을까?' 계산기에 보유 마일리지를 넣으면 갈 수 있는 권역과 등급을 확인할 수 있고, 마일지도(/air/)에서 실제 보너스 좌석과 함께 비교할 수 있습니다."),
    ],
    related=[("/air/", "보너스 좌석 조회"), ("/air/first/", "일등석 보너스 좌석"), ("/cal/miles/", "마일리지 가치 계산기")],
)

PAGES["air/first/index.html"] = dict(
    url="https://dailyfoodfighter.com/air/first/",
    quid="air-faq",
    theme=THEME["air"],
    anchor='<footer style="max-width:1120px;margin:36px auto 0;',
    insert_at="before",
    title="대한항공 일등석 보너스 좌석 — 자주 묻는 질문",
    lead="일등석(F) 보너스 좌석 목록을 볼 때 확인할 점입니다.",
    faqs=[
        ("대한항공 일등석 보너스 좌석은 어떻게 찾나요?",
         "이 페이지는 일등석(F) 보너스 좌석이 확인된 노선과 날짜만 날짜순으로 모아 보여줍니다. 노선을 누르면 노선 상세(/air/route/)에서 좌석과 공제 마일을 함께 확인할 수 있습니다."),
        ("F 통합 표식은 무엇인가요?",
         "대한항공 공식 조회 화면에서 보너스 좌석과 좌석승급이 하나의 일등석(F)으로 함께 표시된 경우입니다. 실제 보너스 좌석인지는 대한항공 공식 조회 화면에서 최종 확인하세요."),
        ("일등석은 어느 노선에 있나요?",
         "대한항공이 일등석을 운영하는 장거리 노선에만 나타납니다. 목록에 노선이 없다면 해당 월에 일등석 보너스 좌석이 확인되지 않은 것입니다."),
        ("좌석 수와 필요한 마일리지도 알 수 있나요?",
         "좌석 수는 제공하지 않습니다. 필요한 공제 마일은 공제표(/air/mileage/)의 일등석 값을 기준으로 확인하세요."),
        ("데이터는 언제 갱신되나요?",
         "마일지도(/air/)와 같은 수집 결과를 사용하며, 매일 오전 9시 5분(KST)에 새로 열리는 좌석이 반영됩니다. 화면 상단에서 마지막 확인 일자를 볼 수 있습니다."),
    ],
    related=[("/air/", "보너스 좌석 조회"), ("/air/mileage/", "대한항공 마일리지 공제표"), ("/cal/miles/", "마일리지 가치 계산기")],
)

PAGES["map/index.html"] = dict(
    url="https://dailyfoodfighter.com/map/",
    quid="svc-faq",
    theme=THEME["map"],
    anchor="</main>",
    insert_at="before",
    title="한입지도·한밤지도·해외지도 — 자주 묻는 질문",
    lead="지도 서비스에 담긴 장소와 보는 방법입니다.",
    faqs=[
        ("한입지도는 무엇인가요?",
         "유튜브에서 소개된 국내 맛집을 영상과 함께 지도에서 찾는 서비스입니다. 구독자 10만 명 이상 채널의 방문 영상을 수록하고, 같은 가게는 구독자 수가 가장 많은 채널의 영상 하나만 보여줍니다."),
        ("미슐랭(미쉐린) 맛집도 볼 수 있나요?",
         "네. 미슐랭 가이드 등재 식당을 함께 수록해 유튜브 맛집과 미슐랭 식당을 같은 지도에서 비교할 수 있습니다."),
        ("한밤지도는 어떤 서비스인가요?",
         "영상에 소개된 국내 호텔·리조트·펜션 등 숙소를 지도에서 찾는 서비스입니다. 가격대와 지역으로 좁혀 볼 수 있습니다."),
        ("해외지도에서는 무엇을 찾을 수 있나요?",
         "해외 체인 호텔과 미쉐린 레스토랑을 지도에서 찾아 여행 동선을 짤 때 참고할 수 있습니다."),
        ("영업시간이나 예약 정보도 알 수 있나요?",
         "영업시간·지점·예약 정보는 제공하지 않고 구글 지도에서 확인하도록 안내합니다. 이 지도는 위치와 원본 영상을 함께 보여 주는 데 목적이 있습니다."),
    ],
    related=[("/map/restaurants/", "유튜브 맛집 지도"), ("/map/stays/", "국내 숙소 지도"), ("/map/overseas/", "해외 호텔·미쉐린 지도"), ("/hotel/", "힐튼 포인트 숙박")],
)

PAGES["macro/index.html"] = dict(
    url="https://dailyfoodfighter.com/macro/",
    quid="svc-faq",
    theme=THEME["macro"],
    anchor="<noscript>",
    insert_at="before",
    title="경제지표지도 — 자주 묻는 질문",
    lead="지표를 읽는 기준과 갱신 방식을 정리했습니다.",
    faqs=[
        ("공포·탐욕지수(Fear & Greed)는 무엇인가요?",
         "CNN이 주가 모멘텀, 변동성, 시장 폭 등 여러 지표를 종합해 0~100으로 표시하는 투자 심리 지수입니다. 0에 가까울수록 공포, 100에 가까울수록 탐욕 구간입니다."),
        ("VIX는 몇이면 위험한가요?",
         "VIX는 S&P500 옵션 가격으로 계산한 30일 기대 변동성입니다. 통상 20 아래는 안정, 30을 넘으면 시장 불안이 큰 구간으로 봅니다. 절대 기준이 아니라 같은 기간과 비교해 보는 지표입니다."),
        ("버핏지수는 어떻게 계산하나요?",
         "시가총액을 GDP로 나눈 값(%)입니다. 100%를 넘으면 주식시장이 경제 규모보다 비싸다고 보는 참고 지표로 쓰입니다."),
        ("김치프리미엄(김프)은 무엇인가요?",
         "국내 거래소(업비트) 비트코인 원화 가격이 해외(코인베이스) 달러 가격에 환율을 적용한 값보다 얼마나 높은지를 비율로 표시합니다. 화면에서는 2% 이상이면 '다소 높음', 5% 이상이면 '높음'으로 표시합니다."),
        ("데이터는 얼마나 자주 갱신되나요?",
         "화면을 열 때마다 공개 데이터를 새로 확인하고, 시세·금리는 5분 단위로 캐시합니다. 외부 사이트가 잠시 막히면 마지막으로 확인된 값과 기준일을 함께 표시합니다."),
        ("CPI·PPI 예상치와 실제치는 어디서 보나요?",
         "물가 그룹에서 발표치와 예상치를 나란히 보여주고, 발표 일정은 미국 노동통계국(BLS)과 나스닥 경제캘린더를 기준으로 정리합니다. 금리·물가 상세는 별도 페이지(/macro/rates-inflation/)에서 볼 수 있습니다."),
    ],
    related=[("/card/", "이달의 카드지도"), ("/benefits/", "정책·복지 혜택"), ("/macro/fear-greed/", "공포·탐욕지수와 VIX"), ("/macro/rates-inflation/", "금리·물가 지표")],
)

PAGES["hotel/index.html"] = dict(
    url="https://dailyfoodfighter.com/hotel/",
    quid="svc-faq",
    theme=THEME["hotel"],
    anchor="</main>",
    insert_at="before",
    title="힐튼포숙지도 — 자주 묻는 질문",
    lead="포인트 가치 계산과 주말숙박권 조건입니다.",
    faqs=[
        ("힐튼 포인트 가치는 어떻게 계산하나요?",
         "(세금 포함 현금가 − 포인트 결제 추가비용) ÷ 필요 포인트로 1포인트 가치(원/P)를 계산합니다. 7원/P 이상이면 '대박', 5~7원은 양호, 3.5~5원은 보통, 3.5원 미만이면 현금 결제가 유리합니다."),
        ("주말숙박권은 어떤 숙박에 쓸 수 있나요?",
         "국내 제휴카드 주말숙박권은 Standard Room Reward 객실의 금·토·일 체크인 1박에 사용할 수 있습니다. 같은 호텔이라도 Premium Room Rewards만 열려 있으면 사용할 수 없고, HGV 휴가지와 올인클루시브 등 제외 호텔도 있습니다."),
        ("어떤 호텔을 비교할 수 있나요?",
         "월도프 아스토리아·콘래드·LXR 등 힐튼 하이엔드 브랜드 영업 중 119곳을 대상으로 합니다. 도시·브랜드·날짜로 좁혀 조회할 수 있습니다."),
        ("요금 데이터는 언제 기준인가요?",
         "향후 30일 이내 최저가를 기준으로 매일 자동 갱신합니다. 정확한 날짜 요금은 카드의 '공식 날짜 조회' 버튼으로 힐튼 예약 화면에서 확인하세요."),
        ("조회 결과로 바로 예약할 수 있나요?",
         "예약 대행은 하지 않습니다. 힐튼 예약 화면을 열어 Standard/Premium 라벨과 세금 포함 총액을 확인한 뒤 힐튼에서 직접 예약합니다."),
    ],
    related=[("/air/", "대한항공 마일지도"), ("/card/", "이달의 카드지도"), ("/map/stays/", "국내 숙소 지도")],
)

PAGES["card/index.html"] = dict(
    url="https://dailyfoodfighter.com/card/",
    quid="svc-faq",
    theme=THEME["card"],
    anchor="</main>",
    insert_at="before",
    title="이달의 카드지도 — 자주 묻는 질문",
    lead="카드 발급 캐시백과 추천 카드를 비교할 때의 기준입니다.",
    faqs=[
        ("이달의 카드지도는 무엇을 보여주나요?",
         "네이버페이·카카오페이·아정당·카드고릴라 4개 플랫폼에서 이번 달 진행 중인 카드 발급 캐시백을 카드사별로 비교하고, 실수령(캐시백 − 연회비) 기준으로 정리합니다."),
        ("유형별 추천 카드 TOP 5는 어떤 기준인가요?",
         "마일리지·호텔·여행·주유·쇼핑·간편결제·교통·프리미엄·공과금 9개 유형으로 나눠 연회비·전월실적과 핵심 혜택을 비교해 5장씩 추천합니다."),
        ("전월실적은 어떻게 봐야 하나요?",
         "카드마다 실적에 포함되는 항목이 달라 표에 포함·제외 항목을 함께 표시합니다. 실적 제외 항목까지 더해 계산하면 혜택을 받지 못할 수 있으니 실제 결제 내역으로 확인하세요."),
        ("캐시백이 가장 큰 카드가 항상 유리한가요?",
         "아닙니다. 연회비를 뺀 실수령, 전월실적 조건, 혜택 한도와 적용 기간을 함께 비교해야 합니다. 실적을 채우지 못하면 캐시백보다 손해가 날 수 있습니다."),
        ("카드 발급을 대행하나요?",
         "대행하지 않습니다. 카드 발급·결제 대행 없이 비교 정보만 제공하며, 신청과 심사는 카드사 공식 채널에서 진행됩니다."),
        ("정보는 언제 갱신되나요?",
         "매달 카드 플랫폼 이벤트 페이지와 카드사 공지를 확인해 갱신하며, 화면 상단에 최종 확인일을 표시합니다. 신청 전 카드사 공식 안내의 최신 조건을 확인하세요."),
    ],
    related=[("/macro/", "경제지표지도"), ("/benefits/", "정책·복지 혜택"), ("/air/", "대한항공 마일지도"), ("/hotel/", "힐튼 포인트 숙박")],
)

PAGES["games/index.html"] = dict(
    url="https://dailyfoodfighter.com/games/",
    quid="svc-faq",
    theme=THEME["games"],
    anchor='<nav class="crumb"',
    insert_at="before",
    title="무료 웹게임 — 자주 묻는 질문",
    lead="설치 없이 즐기는 웹게임 4종의 이용 방법입니다.",
    faqs=[
        ("어떤 무료 웹게임이 있나요?",
         "300초 추리게임, 5분 단타왕(주식 모의투자), 비트 클래식(3D 리듬게임), 호르무즈 해협 탈출하기(3D 회피) 4종입니다."),
        ("설치나 회원가입이 필요한가요?",
         "필요 없습니다. 브라우저에서 주소만 열면 바로 시작하며 모바일과 PC 모두 같은 화면으로 동작합니다."),
        ("게임 기록은 어디에 저장되나요?",
         "점수와 설정은 사용하는 기기의 브라우저 저장소에만 남고 서버로 전송되지 않습니다. 브라우저 데이터를 지우면 기록도 사라집니다."),
        ("300초 추리게임은 어떻게 진행되나요?",
         "미스터리 사건의 단서를 확인하고 300초 안에 정답을 고르는 방식이며, 한 판은 5분 내외입니다."),
        ("5분 단타왕은 실제 돈이 오가나요?",
         "아닙니다. 가상 투자금 1억 원으로 5분 동안 수익률을 겨루는 모의거래 게임이며 실제 투자나 결제는 없습니다."),
    ],
    related=[("/cal/", "생활 계산기 12종"), ("/air/", "대한항공 마일지도"), ("/map/", "맛집·숙소 지도")],
)

PAGES["benefits/index.html"] = dict(
    url="https://dailyfoodfighter.com/benefits/",
    quid="svc-faq",
    theme=THEME["benefits"],
    anchor="\n\t\t\t\n\t\t\t<script>\n\t\t\t\t{\n\t\t\t\t\t__sveltekit_17dbk8v",
    insert_at="before",
    title="혜택찾기 — 자주 묻는 질문",
    lead="정부지원금·복지 혜택을 찾을 때 확인할 점입니다.",
    faqs=[
        ("어떤 혜택을 찾을 수 있나요?",
         "출산·육아, 청년·취업, 주거·생활, 건강·돌봄, 창업·소상공인 정책자금까지 정부지원금과 복지 혜택을 분야별로 찾아볼 수 있습니다."),
        ("회원가입이나 주민등록번호 입력이 필요한가요?",
         "필요 없습니다. 로그인 없이 검색할 수 있고 주민등록번호·사업자등록번호를 받지 않습니다. 내 조건(지역·연령·자녀)은 기기에만 저장됩니다."),
        ("정보는 어디서 가져오나요?",
         "정부24와 기업마당의 공식 공고를 기반으로 정리하며, 마감이 확인된 공고는 제외하고 신청기간이 표시되지 않은 공고도 확인 대상으로 제공합니다."),
        ("내가 신청할 수 있는지 알려주나요?",
         "아닙니다. 조건 입력은 후보를 좁히는 탐색 도구이며 실제 신청 자격은 공식 기관이 결정합니다. 최종 확인은 해당 기관의 원문 공고에서 하세요."),
        ("이 서비스는 정부가 운영하나요?",
         "아닙니다. 공식 공공데이터를 활용한 민간 정보 탐색 서비스로, 정부·공공기관이 운영하는 사이트가 아닙니다."),
    ],
    related=[("/card/", "이달의 카드지도"), ("/macro/", "경제지표지도"), ("/cal/", "생활 계산기 12종")],
)


def insert(path: str, cfg: dict) -> str:
    p = ROOT / path
    s = p.read_text(encoding="utf-8")
    if f'id="{cfg["quid"]}"' in s:
        return f"SKIP (already) {path}"
    html = block(cfg["quid"], cfg["title"], cfg["lead"], cfg["faqs"], cfg["related"], cfg["theme"])
    anchor = cfg["anchor"]
    if cfg["insert_at"] == "before_last":
        idx = s.rfind(anchor)
    else:
        idx = s.find(anchor)
    assert idx != -1, f"anchor not found in {path}: {anchor[:60]!r}"
    # FAQPage JSON-LD: 본문 FAQ와 같은 문구를 구조화 데이터로 넣는다
    ld = faq_jsonld(cfg["url"], cfg["faqs"])
    if "</head>" in s:
        new = s.replace("</head>", ld + "</head>", 1)
        idx = new.find(cfg["anchor"]) if cfg["insert_at"] != "before_last" else new.rfind(cfg["anchor"])
        new = new[:idx] + "\n" + html + new[idx:]
    else:
        # Jekyll 프런트매터 페이지는 레이아웃이 <head>를 만들므로 본문에 함께 넣는다
        new = s[:idx] + "\n" + ld + html + s[idx:]
    p.write_text(new, encoding="utf-8")
    return f"OK {path} (+{len(new) - len(s)} bytes)"


if __name__ == "__main__":
    for path, cfg in PAGES.items():
        print(insert(path, cfg))
