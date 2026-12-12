#!/usr/bin/env python3
"""마일지도(/air/) 페이지의 교차 도구 카드 + 사이트 링크 푸터를 공통 판으로 맞춘다.

- 조각 정의: scripts/air_page_parts.py (노선 페이지 생성기도 같은 정의를 쓴다)
- 대상: 메인·달력·노선 목록·공제표·일등석·신규 좌석·이용안내, 그리고 air/route/*/ 노선 페이지
- 이미 들어 있는 조각(예전 인라인 스타일 판 포함)은 지금 판으로 바꾸고, 같으면 건드리지 않는다.
  여러 번 실행해도 안전하다.
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from air_page_parts import replace_shared_parts  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent

STATIC_PAGES = (
    "air/index.html",
    "air/calendar/index.html",
    "air/route/index.html",
    "air/mileage/index.html",
    "air/first/index.html",
    "air/new/index.html",
    "air/guide/index.html",
)


def refresh(path: Path) -> bool:
    page = path.read_text(encoding="utf-8")
    updated, count = replace_shared_parts(page)
    if not count:
        print(f"skip (shared footer not found): {path}", file=sys.stderr)
        return False
    if updated == page:
        return False
    path.write_text(updated, encoding="utf-8")
    return True


def main() -> None:
    targets = [ROOT / p for p in STATIC_PAGES]
    targets.extend(sorted((ROOT / "air/route").glob("*/index.html")))
    changed = [p for p in targets if refresh(p)]
    print(f"updated {len(changed)} of {len(targets)} pages")


if __name__ == "__main__":
    main()
