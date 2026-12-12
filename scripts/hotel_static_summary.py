#!/usr/bin/env python3
"""힐튼포숙지도(/hotel/) 초기 HTML 요약 블록 생성기.

`hotel/data/hotels.json`(매일 06:00 갱신 스냅샷)을 읽어 hotel/index.html 안의
아래 두 블록을 다시 쓴다. JS가 없는 크롤러·초기 렌더에서도 대표 호텔의
Standard 포인트·세금 포함 현금가·1포인트 가치와 기준 시각이 바로 읽히게 한다.

  <!-- HOTEL-STATIC-SUMMARY:START --> ... <!-- HOTEL-STATIC-SUMMARY:END -->
  <!-- HOTEL-CITY-GUIDE:START --> ... <!-- HOTEL-CITY-GUIDE:END -->

사용:
    python3 scripts/hotel_static_summary.py            # 파일 갱신
    python3 scripts/hotel_static_summary.py --check    # 갱신이 필요한지만 확인(exit 1)
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "hotel" / "data" / "hotels.json"
PAGE = ROOT / "hotel" / "index.html"

SUMMARY_START = "<!-- HOTEL-STATIC-SUMMARY:START"
SUMMARY_END = "<!-- HOTEL-STATIC-SUMMARY:END -->"
CITY_START = "<!-- HOTEL-CITY-GUIDE:START"
CITY_END = "<!-- HOTEL-CITY-GUIDE:END -->"

# 대표 호텔: 한국 사용자가 실제로 찾는 도시 + 1포인트 가치가 높은 곳을 섞는다.
REPRESENTATIVE = [
    "SELCICI",   # 콘래드 서울
    "TYOCICI",   # 콘래드 도쿄
    "OSAWAWA",   # 월도프 아스토리아 오사카
    "OSACICI",   # 콘래드 오사카
    "BKKCICI",   # 콘래드 방콕
    "SINCICI",   # 콘래드 싱가포르 마리나베이
    "HKGHCCI",   # 콘래드 홍콩
    "DXBWAWA",   # 월도프 아스토리아 두바이 DIFC
    "PARETOL",   # 사우 파리 LXR
    "NYCCICI",   # 콘래드 뉴욕 다운타운
    "DPSOLOL",   # 우마나 발리 LXR
    "JHMGWWA",   # 그랜드 와일레아
]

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
    for code in REPRESENTATIVE:
        h = by_code.get(code)
        if not h or h.get("status") != "open" or not h.get("points"):
            continue
        voucher = "가능" if (h.get("standardAvailable") and not h.get("excluded")) else "확인 필요"
        rows.append(
            '      <tr data-hotel="%s">'
            '<th scope="row">%s</th>'
            "<td>%s</td>"
            '<td data-cell="points">%s</td>'
            '<td data-cell="cash">%s</td>'
            '<td data-cell="vpp">%s</td>'
            '<td data-cell="voucher">%s</td>'
            "</tr>"
            % (
                h["code"],
                esc(label(h)),
                esc(h.get("cityKo") or h.get("city") or ""),
                pts(h["points"]),
                won(h["cashKrw"] or 0),
                vpp(h["valuePerPoint"] or 0),
                voucher,
            )
        )
    counts = meta.get("counts", {})
    stamp = meta.get("observedAt") or ""
    return (
        f'  {SUMMARY_START} (scripts/hotel_static_summary.py 로 갱신) -->\n'
        '  <section class="hero-summary" aria-labelledby="hero-summary-title">\n'
        '    <div class="hero-summary__head">\n'
        '      <h2 id="hero-summary-title">힐튼 포인트 숙박 조회 — 대표 호텔 요약</h2>\n'
        f'      <p class="hero-summary__stamp">데이터 기준 <b data-summary-stamp>{esc(stamp)}</b> · '
        f'영업 중 {counts.get("open", 0)}곳 중 Standard 보상 {counts.get("standard", 0)}곳 · 향후 30일 최저가 스냅샷</p>\n'
        "    </div>\n"
        '    <div class="hero-summary__scroll">\n'
        '      <table class="hero-summary__table">\n'
        "        <caption>콘래드·월도프 아스토리아·LXR 대표 호텔의 Standard 필요 포인트, 세금 포함 현금가, 1포인트 가치(원/P). 주말숙박권(금·토·일) 사용 가능 여부는 Standard Room Reward가 열려 있는지로 판단합니다.</caption>\n"
        "        <thead><tr>"
        '<th scope="col">호텔</th><th scope="col">도시</th>'
        '<th scope="col">Standard 포인트</th><th scope="col">세금 포함 현금가</th>'
        '<th scope="col">1포인트 가치</th><th scope="col">주말숙박권</th>'
        "</tr></thead>\n"
        "        <tbody>\n"
        + "\n".join(rows)
        + "\n        </tbody>\n"
        "      </table>\n"
        "    </div>\n"
        '    <p class="hero-summary__note">같은 1박이라도 필요 포인트는 호텔·시즌에 따라 달라집니다. 아래 '
        '<b>포인트 숙박 조회</b> 탭에서 도시·체크인 날짜를 고르면 그 날짜의 값으로 다시 비교하고, '
        "<b>주말숙박권 조회</b> 탭에서는 금·토·일 사용 가능 호텔만 골라 볼 수 있습니다.</p>\n"
        "  </section>\n"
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


def main() -> int:
    data = json.loads(DATA.read_text(encoding="utf-8"))
    meta = data["meta"]
    hotels = data["hotels"]
    by_code = {h["code"]: h for h in hotels}

    page = PAGE.read_text(encoding="utf-8")
    updated = replace_block(page, SUMMARY_START, SUMMARY_END, build_summary(meta, by_code))
    updated = replace_block(updated, CITY_START, CITY_END, build_city(meta, hotels))

    if "--check" in sys.argv:
        if updated != page:
            print("stale: hotel/index.html 요약 블록이 hotels.json 과 다릅니다")
            return 1
        print("ok: 요약 블록이 최신 스냅샷과 일치합니다")
        return 0

    if updated == page:
        print("변경 없음 (이미 최신)")
        return 0
    PAGE.write_text(updated, encoding="utf-8")
    print(f"갱신 완료 — 기준 {meta.get('observedAt')} · hotel/index.html")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
