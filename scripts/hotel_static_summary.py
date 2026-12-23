#!/usr/bin/env python3
"""힐튼포숙지도(/hotel/) 초기 HTML 요약 블록·폴백 날짜 생성기.

`hotel/data/hotels.json`(매일 06:00 갱신 스냅샷)을 읽어 hotel/index.html 안의
아래 두 블록과, JS가 로드되기 전 초기 HTML에 보이는 폴백 날짜를 다시 쓴다.
JS가 없는 크롤러·초기 렌더에서도 영업 중인 전체 호텔의 최저 포인트·세금 포함
현금가·1포인트 가치와 기준 시각이 바로 읽히게 한다.

  <!-- HOTEL-STATIC-SUMMARY:START --> ... <!-- HOTEL-STATIC-SUMMARY:END -->
  <!-- HOTEL-CITY-GUIDE:START --> ... <!-- HOTEL-CITY-GUIDE:END -->
  <span data-obs-range> · <span data-obs-window> · <span data-observed-at> · #data-status

호출 위치: 매일 스냅숏을 커밋하는 `hotel/scripts/hotel_locations_publish.py`
(같은 커밋에서 hotel/index.html 도 갱신)와 일일 백업 워크플로
`.github/workflows/sitemap-lastmod.yml`.

사용:
    python3 scripts/hotel_static_summary.py            # 파일 갱신
    python3 scripts/hotel_static_summary.py --check    # 갱신이 필요한지만 확인(exit 1)
"""
from __future__ import annotations

import json
import re
import sys
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "hotel" / "data" / "hotels.json"
PAGE = ROOT / "hotel" / "index.html"

SUMMARY_START = "<!-- HOTEL-STATIC-SUMMARY:START"
SUMMARY_END = "<!-- HOTEL-STATIC-SUMMARY:END -->"
CITY_START = "<!-- HOTEL-CITY-GUIDE:START"
CITY_END = "<!-- HOTEL-CITY-GUIDE:END -->"

LABELS = {
    "SELCICI": "콘래드 서울",
    "TYOCICI": "콘래드 도쿄",
    "OSAWAWA": "월도프 아스토리아 오사카",
    "OSACICI": "콘래드 오사카",
    "BKKCICI": "콘래드 방콕",
    "BKKRECI": "콘래드 방콕 레지던스",
    "SINCICI": "콘래드 싱가포르 마리나베이",
    "SINODCI": "콘래드 싱가포르 오차드",
    "HKGHCCI": "콘래드 홍콩",
    "DXBWAWA": "월도프 아스토리아 두바이 DIFC",
    "DXBCDCI": "콘래드 두바이",
    "PARETOL": "사우 파리 (LXR)",
    "NYCCICI": "콘래드 뉴욕 다운타운",
    "DPSOLOL": "우마나 발리 (LXR)",
    "JHMGWWA": "그랜드 와일레아 (월도프 아스토리아)",
    "DOHQKOL": "카타라 힐즈 도하 (LXR)",
    "DOHTPOL": "더 플라자 도하 (LXR)",
    "DOHQTWA": "월도프 아스토리아 도하 루사일",
    "DOHNZWA": "월도프 아스토리아 도하 웨스트베이",
    "DXBPDWA": "월도프 아스토리아 두바이 팜 주메이라",
    "LONCOCI": "콘래드 런던 세인트제임스",
    "SHAWSCI": "콘래드 상하이",
    "BKKWAWA": "월도프 아스토리아 방콕",
    "BPNCICI": "콘래드 발리",
}

CITY_ORDER = [
    ("Seoul", "서울"),
    ("Tokyo", "도쿄"),
    ("Osaka", "오사카"),
    ("Bangkok", "방콕"),
    ("Singapore", "싱가포르"),
    ("Dubai", "두바이"),
    ("Doha", "도하"),
]


def won(n) -> str:
    return f"{int(n):,}원"


def pts(n) -> str:
    return f"{int(n):,}P"


def vpp(n) -> str:
    return f"{float(n):.2f}원/P"


def esc(s: str) -> str:
    return (s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))


def label(h: dict) -> str:
    return LABELS.get(h["code"], h.get("name") or h["code"])


def build_summary(meta: dict, by_code: dict) -> str:
    rows = []

    def order(h):
        value = h.get("valuePerPoint")
        # Same ordering as the live list; use code as the stable tie-breaker.
        return (-(value if isinstance(value, (int, float)) and value > 0 else 0), h["code"])

    for h in sorted((h for h in by_code.values() if h.get("status") == "open"), key=order):
        voucher = ("대상 제외" if h.get("excluded") else "가능"
                   if h.get("standardAvailable") else "확인 필요")
        point_label = pts(h["points"]) if h.get("points") else "—"
        if h.get("points") and h.get("standardAvailable"):
            point_label += " · 스탠다드"
        elif h.get("points") and h.get("premiumOnly"):
            point_label += " · 프리미엄"
        rows.append(
            '      <tr role="row" data-hotel="%s">'
            '<th scope="row" role="rowheader">%s</th>'
            '<td role="cell" data-label="도시">%s</td>'
            '<td role="cell" data-label="최저 포인트" data-cell="points">%s</td>'
            '<td role="cell" data-label="세금 포함 현금가" data-cell="cash">%s</td>'
            '<td role="cell" data-label="1포인트 가치" data-cell="vpp">%s</td>'
            '<td role="cell" data-label="주말숙박권" data-cell="voucher">%s</td>'
            "</tr>"
            % (
                h["code"],
                esc(label(h)),
                esc(h.get("cityKo") or h.get("city") or ""),
                point_label,
                won(h["cashKrw"]) if h.get("cashKrw") else "—",
                vpp(h["valuePerPoint"]) if h.get("valuePerPoint") else "—",
                voucher,
            )
        )
    counts = meta.get("counts", {})
    stamp = meta.get("observedAt") or ""
    return (
        f'  {SUMMARY_START} (scripts/hotel_static_summary.py 로 갱신) -->\n'
        '  <div class="hero-summary">\n'
        '  <details class="hero-summary__details">\n'
        f'    <summary>전체 호텔 <span data-summary-count>{len(rows)}</span>곳 요약</summary>\n'
        f'    <p class="hero-summary__stamp">데이터 기준 <b data-summary-stamp>{esc(stamp)}</b> · '
        f'Standard 보상 <span data-summary-standard>{counts.get("standard", 0)}</span>곳 · 향후 30일 최저가 · 1포인트 가치 높은 순 (미확인 맨 아래)</p>\n'
        '    <div class="hero-summary__scroll" role="region" aria-label="전체 호텔 요약 목록, 스크롤하여 더 보기" tabindex="0">\n'
        '      <table class="hero-summary__table" role="table">\n'
        "        <caption>영업 중인 콘래드·월도프 아스토리아·LXR 호텔 전체의 최저 포인트와 세금 포함 현금가 요약. 두 최저값이 같은 숙박일이라는 뜻은 아닙니다.</caption>\n"
        '        <thead role="rowgroup"><tr role="row">'
        '<th scope="col" role="columnheader">호텔</th><th scope="col" role="columnheader">도시</th>'
        '<th scope="col" role="columnheader">최저 포인트</th><th scope="col" role="columnheader">세금 포함 현금가</th>'
        '<th scope="col" role="columnheader">1포인트 가치</th><th scope="col" role="columnheader">주말숙박권</th>'
        "</tr></thead>\n"
        '        <tbody role="rowgroup">\n'
        + "\n".join(rows)
        + "\n        </tbody>\n"
        "      </table>\n"
        "    </div>\n"
        '    <p class="hero-summary__note">같은 1박이라도 필요 포인트는 호텔·시즌에 따라 달라집니다. 아래 '
        '<b>포인트 숙박 조회</b> 탭에서 도시·체크인 날짜를 고르면 그 날짜의 값으로 다시 비교하고, '
        "<b>주말숙박권 조회</b> 탭에서는 금·토·일 사용 가능 호텔만 골라 볼 수 있습니다.</p>\n"
        "  </details>\n"
        "  </div>\n"
        f"  {SUMMARY_END}"
    )


def build_city(meta: dict, hotels: list) -> str:
    rows = []
    for city, ko in CITY_ORDER:
        group = [h for h in hotels if h.get("city") == city and h.get("status") == "open"]
        if not group:
            continue
        std = [h for h in group if h.get("points") and h.get("standardAvailable")]
        # 레지던스·특수 객실보다 일반 호텔을 먼저, 그다음 필요 포인트가 낮은 순
        pick = min(
            std or group,
            key=lambda h: ("Residences" in (h.get("name") or ""), h.get("points") or 10**9),
        )
        vpps = [h["valuePerPoint"] for h in std if h.get("valuePerPoint")]
        if len(vpps) > 1 and max(vpps) - min(vpps) >= 1.0:
            value = f"{min(vpps):.2f}~{max(vpps):.2f}원/P"
        elif pick.get("valuePerPoint"):
            value = vpp(pick["valuePerPoint"])
        elif vpps:
            value = vpp(vpps[0])
        else:
            value = "도시별 차이 큼"
        rows.append(
            "          <tr>"
            f"<td>{ko}</td><td>{len(group)}곳</td>"
            f"<td>{esc(label(pick))} {pts(pick['points'])} · {won(pick.get('cashKrw') or 0)}</td>"
            f"<td>{value}</td>"
            "</tr>"
        )
    stamp = meta.get("observedAt") or ""
    return (
        f"      {CITY_START} (scripts/hotel_static_summary.py 로 갱신) -->\n"
        "        <tbody>\n"
        + "\n".join(rows)
        + "\n        </tbody>\n"
        f"      {CITY_END}"
    )


def replace_block(text: str, start: str, end: str, new: str) -> str:
    i = text.find(start)
    j = text.find(end, i)
    if i < 0 or j < 0:
        raise SystemExit(f"marker not found: {start}")
    i = text.rfind("\n", 0, i) + 1  # 줄 머리부터 교체해 들여쓰기가 누적되지 않게
    j += len(end)
    while j < len(text) and text[j] in " \t":
        j += 1
    return text[:i] + new + text[j:]


def obs_window(meta: dict) -> dict:
    """관측일 기준 30일 창 — hotel-stay-v31.js 의 obsWindow() 와 같은 규칙.

    예) 2026-12-23 06:00 KST 관측 → 2026.12.23~2027.01.22
    """
    stamp = str(meta.get("observedAt") or "").strip()
    start = stamp[:10]
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", start):
        raise SystemExit(f"hotels.json meta.observedAt 날짜 형식 오류: {stamp!r}")
    end = (date.fromisoformat(start) + timedelta(days=30)).isoformat()
    return {
        "stamp": stamp,
        "range": f"{start.replace('-', '.')}~{end.replace('-', '.')}",
    }


def apply_dates(page: str, meta: dict) -> str:
    """JS 로딩 전 초기 HTML에 남는 폴백 날짜를 최신 스냅숏으로 맞춘다.

    브라우저에서는 hotel-stay-v31.js 의 fillObsWindow()·setAsOf() 가 같은 값을
    다시 쓰지만, 크롤러와 첫 렌더(초기 HTML)는 이 정적 값만 본다.
    """
    window = obs_window(meta)
    stamp, span = window["stamp"], window["range"]
    counts = (meta.get("counts") or {})
    open_count = int(counts.get("open") or 0)

    def swap(pattern: str, value: str, label: str) -> None:
        nonlocal page
        page, hits = re.subn(pattern, lambda m: m.group(1) + value + m.group(2), page, flags=re.S)
        if not hits:
            raise SystemExit(f"hotel/index.html 에서 {label} 자리를 찾지 못했습니다")

    swap(r"(<span data-obs-range>).*?(</span>)", span, "data-obs-range")
    swap(r"(<span data-obs-window>).*?(</span>)", f"향후 30일({span})", "data-obs-window")
    swap(r"(<span data-observed-at>).*?(</span>)", stamp, "data-observed-at")
    swap(
        r'(<span id="data-status"[^>]*>).*?(</span>)',
        f"{stamp} 기준 · 콘래드·월도프 아스토리아·LXR {open_count}곳",
        "#data-status",
    )
    return page


def main() -> int:
    data = json.loads(DATA.read_text(encoding="utf-8"))
    meta = data["meta"]
    hotels = data["hotels"]
    by_code = {h["code"]: h for h in hotels}

    page = PAGE.read_text(encoding="utf-8")
    updated = replace_block(page, SUMMARY_START, SUMMARY_END, build_summary(meta, by_code))
    updated = replace_block(updated, CITY_START, CITY_END, build_city(meta, hotels))
    updated = apply_dates(updated, meta)

    if "--check" in sys.argv:
        if updated != page:
            print("stale: hotel/index.html 요약 블록이 hotels.json 과 다릅니다")
            return 1
        print("ok: 요약 블록과 폴백 날짜가 최신 스냅샷과 일치합니다")
        return 0

    if updated == page:
        print("변경 없음 (이미 최신)")
        return 0
    PAGE.write_text(updated, encoding="utf-8")
    print(f"갱신 완료 — 기준 {meta.get('observedAt')} · hotel/index.html")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
