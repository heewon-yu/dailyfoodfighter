"""마일지도(/air/) 정적 페이지가 함께 쓰는 하단 조각 — 교차 도구 카드 + 사이트 링크 푸터.

한 곳에서만 정의한다.
- scripts/generate_air_route_pages.py 가 노선 페이지를 만들 때 FOOTER 로 쓴다.
- scripts/add_air_cross_links.py 가 메인·달력·공제표 같은 손으로 관리하는 페이지에 같은 조각을 넣거나 새로 바꾼다.
모양은 air/assets/air-app.css 의 .air-cross / .air-sitefoot 이 맡는다(인라인 스타일 없음).
"""
from __future__ import annotations

import re

CROSS_CARDS: tuple[tuple[str, str, str], ...] = (
    ("/card/mileage/", "대한항공 마일리지 카드", "적립률·연회비·전월실적 비교 TOP 5"),
    ("/card/lounge/", "공항라운지 무료 카드", "이용 횟수·동반자·실적 조건"),
    ("/cal/miles/", "마일리지 가치 계산기", "1마일이 현금 얼마인지 계산"),
    ("/hotel/", "힐튼포숙지도", "포인트 숙박 vs 세금 포함 현금가"),
    ("/map/overseas/", "해외지도", "도착지 호텔·미슐랭 식당 지도"),
    ("/card/picking/", "내 소비 피킹률 계산기", "연회비 빼고 실제 혜택 순위"),
    ("/blog/", "공항·호텔 여행 가이드", "스마트패스·다자녀 주차·기내 반입 규정"),
)

AIR_LINKS: tuple[tuple[str, str], ...] = (
    ("/air/", "보너스 좌석 검색"),
    ("/air/calendar/", "달력·노선 지도"),
    ("/air/route/", "노선 상세·전체 노선"),
    ("/air/new/", "신규 좌석"),
    ("/air/first/", "일등석"),
    ("/air/mileage/", "공제표"),
    ("/air/guide/", "이용안내"),
    ("/air/award-seat-opening/", "좌석 오픈일"),
    ("/cal/miles/", "마일 가치 계산기"),
    ("/blog/", "여행 가이드"),
)

SITE_LINKS: tuple[tuple[str, str], ...] = (
    ("/about/", "사이트 소개"),
    ("/editorial-policy/", "콘텐츠 작성 원칙"),
    ("/contact/", "문의·오류 제보"),
    ("/privacy/", "개인정보처리방침"),
)

# 앱 스크립트가 없는 노선 페이지에서도 보이도록 면책 문구는 이 정적 푸터에만 둔다
# (app.js 의 어두운 푸터에는 같은 문장을 다시 쓰지 않는다).
DISCLAIMER = (
    "표시되는 보너스 좌석은 수집 시점 기준이며 실제 예약 가능 여부를 보장하지 않습니다. "
    "마일리지·좌석 최종 확인과 예약은 대한항공 공식 사이트에서 하세요."
)


def _links(items: tuple[tuple[str, str], ...]) -> str:
    return " · ".join(f'<a href="{href}">{label}</a>' for href, label in items)


def _card(href: str, title: str, desc: str) -> str:
    return f'<a href="{href}">{title}<small>{desc}</small></a>'


CROSS_LINKS = (
    '<section class="air-cross" aria-labelledby="air-cross-tools">\n'
    '  <h2 id="air-cross-tools">좌석을 찾았다면, 다음에 볼 것</h2>\n'
    '  <p>마일지도를 쓰는 사람이 함께 보는 도구입니다. 모두 회원가입·로그인 없이 무료로 씁니다.</p>\n'
    '  <div class="air-cross__grid">\n'
    + "".join(f"    {_card(*c)}\n" for c in CROSS_CARDS)
    + '  </div>\n'
    '  <div class="dff-share" data-dff-share="이 노선·달력 결과, 같이 갈 사람에게 보내세요" '
    'data-dff-share-note="링크를 복사해 보내면 같은 조건의 화면이 그대로 열립니다. 좌석은 수집 시점 기준이라 예약 전 재확인이 필요합니다." '
    'style="--dff-share-accent:#0f766e"></div>\n'
    '  <script src="/assets/dff-share.js" defer></script>\n'
    '</section>'
)

SITE_FOOTER = (
    '<footer class="air-sitefoot">\n'
    f'  <p>마일지도: {_links(AIR_LINKS)}</p>\n'
    f'  <p><strong>Everyday.zip</strong> · {_links(SITE_LINKS)}</p>\n'
    f'  <p>{DISCLAIMER}</p>\n'
    '</footer>'
)

FOOTER = CROSS_LINKS + SITE_FOOTER

# 예전 인라인 스타일 판(2026-12-04)과 지금 판을 모두 찾는다 — 교차 카드 섹션부터 정적 푸터 끝까지.
_SHARED_RE = re.compile(
    r'<section (?:class="air-cross" )?aria-labelledby="air-cross-tools".*?</section>\s*'
    r'<footer (?:class="air-sitefoot"|style="max-width:1120px)[^>]*>.*?</footer>',
    re.S,
)


def replace_shared_parts(page: str) -> tuple[str, int]:
    """페이지 안의 교차 카드 + 정적 푸터를 지금 판으로 바꾼다. (새 페이지, 바꾼 개수)."""
    return _SHARED_RE.subn(lambda _m: FOOTER, page, count=1)
