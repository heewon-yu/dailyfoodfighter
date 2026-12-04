#!/usr/bin/env python3
"""마일지도(/air/) 페이지에 쓸모있는 모음.zip 교차 유입 카드 + 공유 바를 넣는다 (2026-12-04).

- 대상: air/index.html, air/calendar/, air/route/(목록), air/route/*/55개, air/mileage/, air/first/, air/new/
- 삽입 위치: 공통 푸터 바로 위. 이미 들어 있으면 건너뛴다(여러 번 실행해도 안전).
- 노선 페이지는 scripts/generate_air_route_pages.py가 다시 만들 때도 유지되도록
  같은 스크립트의 FOOTER 상수에도 같은 블록을 넣어 둔다.
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

FOOTER_ANCHOR = '<footer style="max-width:1120px;margin:36px auto 0;padding:20px 20px 32px;border-top:1px solid #e2e8f0'

CARD_STYLE = (
    "display:block;background:#fff;border:1px solid #e2e8f0;border-radius:12px;"
    "padding:12px 14px;text-decoration:none;color:#0f2340;font-size:14px;"
    "font-weight:700;line-height:1.45"
)
SMALL_STYLE = "display:block;margin-top:3px;font-size:11.5px;font-weight:400;color:#64748b;line-height:1.5"


def card(href: str, title: str, desc: str) -> str:
    return f'<a href="{href}" style="{CARD_STYLE}">{title}<small style="{SMALL_STYLE}">{desc}</small></a>'


BLOCK = """
<section aria-labelledby="air-cross-tools" style="max-width:1120px;margin:34px auto 0;padding:0 20px">
  <h2 id="air-cross-tools" style="margin:0 0 4px;font-size:17px;color:#0f2340">좌석을 찾았다면, 다음에 볼 것</h2>
  <p style="margin:0 0 14px;font-size:13px;line-height:1.65;color:#64748b">마일지도를 쓰는 사람이 함께 보는 도구입니다. 모두 회원가입·로그인 없이 무료로 씁니다.</p>
  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:10px">
    {cards}
  </div>
  <div class="dff-share" data-dff-share="이 노선·달력 결과, 같이 갈 사람에게 보내세요" data-dff-share-note="링크를 복사해 보내면 같은 조건의 화면이 그대로 열립니다. 좌석은 수집 시점 기준이라 예약 전 재확인이 필요합니다." style="--dff-share-accent:#0f766e"></div>
  <script src="/assets/dff-share.js" defer></script>
</section>
""".format(
    cards="\n    ".join(
        [
            card("/card/mileage/", "대한항공 마일리지 카드", "적립률·연회비·전월실적 비교 TOP 5"),
            card("/card/lounge/", "공항라운지 무료 카드", "이용 횟수·동반자·실적 조건"),
            card("/cal/miles/", "마일리지 가치 계산기", "1마일이 현금 얼마인지 계산"),
            card("/hotel/", "힐튼포숙지도", "포인트 숙박 vs 세금 포함 현금가"),
            card("/map/overseas/", "해외지도", "도착지 호텔·미슐랭 식당 지도"),
            card("/card/picking/", "내 소비 피킹률 계산기", "연회비 빼고 실제 혜택 순위"),
        ]
    )
)


def insert(path: Path) -> bool:
    page = path.read_text(encoding="utf-8")
    if "air-cross-tools" in page:
        return False
    index = page.find(FOOTER_ANCHOR)
    if index == -1:
        print(f"skip (footer not found): {path}", file=sys.stderr)
        return False
    page = page[:index] + BLOCK + "\n" + page[index:]
    path.write_text(page, encoding="utf-8")
    return True


def main() -> None:
    targets = [
        ROOT / "air/index.html",
        ROOT / "air/calendar/index.html",
        ROOT / "air/route/index.html",
        ROOT / "air/mileage/index.html",
        ROOT / "air/first/index.html",
        ROOT / "air/new/index.html",
        ROOT / "air/guide/index.html",
    ]
    targets.extend(sorted((ROOT / "air/route").glob("*/index.html")))
    changed = [p for p in targets if insert(p)]
    print(f"updated {len(changed)} of {len(targets)} pages")


if __name__ == "__main__":
    main()
