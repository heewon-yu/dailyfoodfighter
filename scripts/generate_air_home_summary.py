#!/usr/bin/env python3
"""마일지도(/air/) 메인 페이지 — 초기 HTML(비JS) 인기 노선 보너스 좌석 요약 생성.

왜 필요한가
  검색 로봇과 자바스크립트를 실행하지 않는 브라우저는 /air/ 의 초기 HTML만 읽는다.
  기존 메인은 `데이터 확인 일자 불러오는 중…` / `검색 결과: 데이터 불러오는 중` 이라
  '대한항공 보너스좌석 조회' 로 들어온 방문자에게 아무 좌석 정보도 보이지 않았다.
  이 스크립트는 저장소에 이미 커밋된 스냅숏(air/data/preview/*)만 읽어서 대표 노선의
  프레스티지·일등석 보너스 좌석 요약 표와 기준 정보를 정적 HTML 로 심는다.

지켜야 하는 것
  · D1 을 읽지 않는다. 공개 스냅숏 JSON 과 air/index.html 만 만진다(읽기 부하 0).
  · JS 로딩 뒤의 검색 UI·필터·동적 조회는 건드리지 않는다. 이 블록은
    <!-- AIR-BONUS-SUMMARY-START --> … <!-- AIR-BONUS-SUMMARY-END --> 사이만 교체한다.
  · 좌석 수는 항공사가 공개하지 않으므로 절대 만들지 않는다. '좌석 표식이 확인된 날짜 수'만 센다.
  · 멱등: 같은 스냅숏이면 몇 번을 돌려도 결과가 같다.

사용법
  python3 scripts/generate_air_home_summary.py            # air/index.html 갱신
  python3 scripts/generate_air_home_summary.py --check    # 파일이 최신인지만 확인(다르면 exit 1)

스냅숏이 갱신되면(air/data/preview/index.json 의 snapshot 변경) 다시 돌린다.
노선 상세 페이지(scripts/generate_air_route_pages.py)와 같은 스냅숏을 쓰므로 두 스크립트를
함께 돌리면 메인 요약과 노선 페이지의 기준 시각이 일치한다.
"""
from __future__ import annotations

import argparse
import html
import json
import re
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from generate_air_route_pages import (  # noqa: E402  노선 페이지 생성기와 같은 판독 규칙 공유
    DATA,
    EXCLUDED_AIRPORTS,
    KST,
    ROOT,
    collect_availability,
    collected_instant,
    days_in_month,
    disp,
    load_json,
    month_label,
    slug_of,
)

AIR = ROOT / "air"
HOME = AIR / "index.html"
START = "<!-- AIR-BONUS-SUMMARY-START -->"
END = "<!-- AIR-BONUS-SUMMARY-END -->"
NOTE_START = "<!-- AIR-DATA-NOTE-START -->"
NOTE_END = "<!-- AIR-DATA-NOTE-END -->"
MONTH_COLUMNS = 3  # 최근 3개월만 표에 세운다(먼 달은 대부분 미조회라 의미가 없다)

# 대표 노선 — 검색 수요가 큰 순서대로. award-chart.json 에 없으면 건너뛴다.
POPULAR = [
    ("일본", ["ICN-NRT", "ICN-KIX", "ICN-CTS", "GMP-HND", "ICN-OKA"]),
    ("중국·동북아시아", ["ICN-HKG", "ICN-TPE", "GMP-SHA", "ICN-PEK"]),
    ("동남아시아·괌", ["ICN-BKK", "ICN-SIN", "ICN-DAD", "ICN-SGN", "ICN-MNL", "ICN-CEB", "ICN-DPS", "ICN-GUM"]),
    ("북미", ["ICN-LAX", "ICN-JFK", "ICN-SFO", "ICN-SEA", "ICN-HNL"]),
    ("유럽·중동", ["ICN-CDG", "ICN-LHR", "ICN-FRA", "ICN-FCO", "ICN-BCN", "ICN-IST"]),
    ("대양주", ["ICN-SYD", "ICN-AKL"]),
]

REGION_LEAD = {
    "일본": "가장 짧은 구간입니다. 주말 출발과 평일 출발의 표식 차이가 커서 날짜를 하루만 옮겨도 결과가 달라집니다.",
    "중국·동북아시아": "홍콩·타이베이·상하이는 출장 수요가 꾸준해 성수기와 무관하게 좌석이 일찍 닫히는 편입니다.",
    "동남아시아·괌": "연휴와 겹치면 17,500마일이 더 들기 때문에 날짜를 먼저 확정하지 않는 편이 좋습니다.",
    "북미": "귀국편에는 '미주 출발' 성수기가 따로 적용되어 가는 편과 오는 편의 시즌이 다를 수 있습니다.",
    "유럽·중동": "장거리라 성수기·평수기 차이가 30,000마일로 커서 출발일 조정 여지가 가장 큰 구간입니다.",
    "대양주": "남반구 현지 휴가철과 대한민국 출발 성수기가 겹치는 달이 있어 같은 달 안에서도 날짜별 차이를 봐야 합니다.",
}


def esc(value) -> str:
    return html.escape(str(value), quote=True)


def comma(value: int) -> str:
    return f"{value:,}"


def route_name(o: str, d: str, airports: dict) -> str:
    return f"{disp(o, airports)}–{disp(d, airports)}"


def month_head(month: str) -> str:
    return f"{month[:4]}년 {int(month[5:7])}월"


def seat_cell(available: int, unavailable: int, unknown: int) -> str:
    """노선 상세 페이지와 같은 읽기 규칙 — 표식이 확인된 날짜만 말한다."""
    observed = available + unavailable
    if observed == 0 and unknown == 0:
        return '<td class="cell-muted">자료 없음</td>'
    if observed == 0:
        return f'<td class="cell-muted">미조회<small>{unknown}일 달력 미열림</small></td>'
    if available == 0:
        return f'<td class="cell-zero">표식 없음<small>조회 {observed}일</small></td>'
    return f'<td class="cell-ok">{available}일<small>조회 {observed}일</small></td>'


def first_class_cell(available: int, observed: int) -> str:
    if observed == 0:
        return '<td class="cell-muted">미조회</td>'
    if available == 0:
        return f'<td class="cell-zero">표식 없음<small>조회 {observed}일</small></td>'
    return f'<td class="cell-ok">{available}일<small>조회 {observed}일</small></td>'


def build_note() -> str:
    """검색 결과 위 데이터 기준 문구 — JS 가 로드되면 renderHeaderUpdated() 가 대체한다.

    build_block() 이 같은 스냅숏을 읽으며 채운 _NOTE_BODY 를 그대로 감싼다(스냅숏을 다시 읽지 않는다).
    """
    if not _NOTE_BODY:
        raise SystemExit("build_block() 을 먼저 실행해야 합니다.")
    return f"{NOTE_START}{_NOTE_BODY}{NOTE_END}"


_NOTE_BODY = ""


def build_block() -> str:
    global _NOTE_BODY
    chart = load_json(DATA / "award-chart.json")
    airports = {a["code"]: a for a in load_json(DATA / "airports.json")["airports"]}
    index = load_json(DATA / "preview" / "index.json")
    # award-chart.json 의 regions 는 배열, routes 는 [{o,d,region,miles}]
    routes_by_slug = {f"{r['o']}-{r['d']}": r for r in chart["routes"]}
    excluded = set(EXCLUDED_AIRPORTS)
    expected = {
        (r["o"], r["d"])
        for r in chart["routes"]
        if r["o"] not in excluded and r["d"] not in excluded
    }
    active_legs = expected | {(d, o) for o, d in expected}
    data, used, checked, _snap_dates = collect_availability(index, active_legs)
    months = index["collection"]["months"]
    shown_months = months[:MONTH_COLUMNS]
    collected = collected_instant(index)
    collected_text = f"{collected.year}년 {collected.month}월 {collected.day}일 {collected:%H:%M}"
    _NOTE_BODY = (
        f"데이터 기준 <strong>{esc(collected_text)} KST</strong> 수집 스냅숏"
        f" · {esc(month_label(months[0]))}~{esc(month_label(months[-1]))} {len(months)}개월"
        f" · 아래 표는 인기 노선 요약입니다"
    )

    destinations = {r["d"] if r["o"] in {"ICN", "GMP"} else r["o"] for r in chart["routes"]}
    destinations -= excluded

    parts: list[str] = []
    parts.append(START)
    parts.append(
        '<section class="air-section air-summary" id="air-bonus-summary" aria-labelledby="air-summary-title">\n'
        '  <div class="air-summary__head">\n'
        '    <h2 id="air-summary-title">대한항공 보너스좌석 조회 — 인기 노선 좌석 현황</h2>\n'
        f'    <p class="air-summary__meta">기준 {esc(collected_text)} KST 수집 스냅숏 · 노선 {len(expected)}개·목적지 {len(destinations)}곳'
        f' · {esc(month_label(months[0]))}~{esc(month_label(months[-1]))} {len(months)}개월 · 대한항공 공개 보너스 좌석 달력</p>\n'
        '  </div>\n'
        '  <p class="air-summary__lead">인천(ICN)·김포(GMP)에서 출발하는 대한항공 국제선 직항의 마일리지 좌석 현황입니다. '
        '아래 표는 대표 노선의 프레스티지(P)·일등석(F) <strong>보너스 좌석 표식이 확인된 날짜 수</strong>를 월별로 센 값입니다. '
        '항공사가 마일리지 좌석의 정확한 수량을 공개하지 않아 좌석 수는 표시하지 않고, 표식이 없던 날과 아직 달력에 열리지 않은 날(미조회)을 구분합니다.</p>\n'
        '  <div class="air-summary__facts">\n'
        f'    <div><b>수집 노선</b><span>{len(expected)}개 노선</span><small>인천·김포 출발 국제선 직항</small></div>\n'
        f'    <div><b>대상 기간</b><span>{esc(month_label(months[0]))}~{esc(month_label(months[-1]))}</span><small>{len(months)}개월 · 출발 360일 전까지</small></div>\n'
        '    <div class="air-summary__opening"><b>예약 오픈</b><div class="air-summary__opening-line"><span id="air-booking-open-departure" hidden></span><small>출발 360일 전 09:00 KST</small></div></div>\n'
        '  </div>\n'
    )

    for region_label, slugs in POPULAR:
        rows: list[dict] = []
        for slug in slugs:
            route = routes_by_slug.get(slug)
            if not route:
                continue
            o, d = route["o"], route["d"]
            if o in excluded or d in excluded:
                continue
            p_miles = route["miles"]["P"]
            month_cells = []
            for month in shown_months:
                counts = data.get((o, d), {}).get(month, {})
                p = counts.get("business", Counter())
                month_cells.append(seat_cell(p.get("available", 0), p.get("unavailable", 0), p.get("unknown", 0)))
            f_avail = f_obs = 0
            for month in months:
                f = data.get((o, d), {}).get(month, {}).get("first", Counter())
                f_avail += f.get("available", 0)
                f_obs += f.get("available", 0) + f.get("unavailable", 0)
            rows.append({
                "slug": slug_of(o, d),
                "o": o,
                "d": d,
                "name": route_name(o, d, airports),
                "miles": p_miles,
                "month_cells": month_cells,
                "f_cell": first_class_cell(f_avail, f_obs),
            })
        if not rows:
            continue
        head = "".join(f'<th scope="col">{esc(month_head(m))}</th>' for m in shown_months)
        parts.append(f'  <h3>{esc(region_label)} 노선 {len(rows)}개</h3>\n')
        lead = REGION_LEAD.get(region_label)
        if lead:
            parts.append(f'  <p class="air-summary__region-lead">{esc(lead)}</p>\n')
        parts.append(
            '  <div class="air-summary__tablewrap">\n'
            '    <table class="air-summary__table">\n'
            f'      <caption>대한항공 {esc(region_label)} 대표 노선의 프레스티지·일등석 보너스 좌석 표식 확인일수 (가는 편 기준, {esc(collected_text)} KST 스냅숏)</caption>\n'
            '      <thead><tr>'
            '<th scope="col">노선</th>'
            '<th scope="col">프레스티지 편도<br><span>평수기 / 성수기</span></th>'
            f'{head}'
            '<th scope="col">일등석<br><span>' + esc(f"{len(months)}개월") + '</span></th>'
            '</tr></thead>\n'
            '      <tbody>\n'
        )
        for row in rows:
            parts.append(
                '        <tr>'
                f'<th scope="row"><a href="/air/route/{row["slug"]}/">{esc(row["name"])}</a></th>'
                f'<td class="cell-miles">{comma(row["miles"][0])} / {comma(row["miles"][1])}<small>마일</small></td>'
                + "".join(row["month_cells"])
                + row["f_cell"]
                + '</tr>\n'
            )
        parts.append('      </tbody>\n    </table>\n  </div>\n')

    # 휴대폰 안내는 표마다 반복하지 않고 한 번만 둔다.
    parts.append(
        '  <p class="air-summary__mobile-note">휴대폰 화면에서는 최근 2개월만 보입니다. 세 번째 달과 일등석은 노선 상세에서 확인하세요.</p>\n'
    )
    parts.append(
        '  <p class="air-summary__note">표 읽는 법 — <b>11일</b>은 그 달 가운데 프레스티지 보너스 좌석 표식이 확인된 날짜 수이고, <b>조회 N일</b>은 달력이 응답한 날짜 수입니다. '
        '<b>표식 없음</b>은 조회했지만 해당 등급 표식이 없었다는 뜻이며 <b>미조회</b>는 아직 달력에 열리지 않았다는 뜻입니다. '
        '어느 쪽도 실제 매진이나 예약 불가를 확정하지 않으므로, 예약 전에는 대한항공 공식 사이트에서 다시 확인하세요.</p>\n'
        '  <p class="air-summary__more">노선별 13개월 표와 공제표·FAQ는 '
        '<a href="/air/route/">대한항공 보너스좌석 조회 노선 목록</a>, '
        '<a href="/air/first/">일등석 보너스 좌석</a>, '
        '<a href="/air/mileage/">대한항공 마일리지 공제표</a>, '
        '<a href="/air/calendar/">노선 지도·달력</a>, '
        '<a href="/air/award-seat-opening/">보너스 좌석 오픈일</a>에서 확인할 수 있습니다.</p>\n'
        '</section>'
    )
    parts.append("<script>\n(() => {\n  const dateLabel = document.getElementById(\"air-booking-open-departure\");\n  if (!dateLabel) return;\n  const kstDate = new Intl.DateTimeFormat(\"en-CA\", {\n    timeZone: \"Asia/Seoul\", year: \"numeric\", month: \"2-digit\", day: \"2-digit\"\n  });\n  function update() {\n    const parts = kstDate.formatToParts(new Date());\n    const read = type => Number(parts.find(part => part.type === type).value);\n    const date = new Date(Date.UTC(read(\"year\"), read(\"month\") - 1, read(\"day\") + 360));\n    dateLabel.textContent = date.toISOString().slice(0, 10).replaceAll(\"-\", \".\") + \" 출발편\";\n    dateLabel.hidden = false;\n  }\n  update();\n  window.setInterval(update, 60000);\n  document.addEventListener(\"visibilitychange\", () => {\n    if (!document.hidden) update();\n  });\n})();\n</script>")
    parts.append(END)
    return "\n".join(parts)


STYLE = """<style>
/* 마일지도 메인 — 초기 HTML 인기 노선 요약 (scripts/generate_air_home_summary.py) */
.air-summary__head{margin-bottom:10px}
.air-summary__meta{margin:4px 0 0;font-size:12.5px;color:#64748b;line-height:1.6}
.air-summary__lead{margin:0 0 14px;font-size:14px;line-height:1.75;color:#334155}
.air-summary__facts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:0 0 20px}
.air-summary__facts>div{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:11px 13px}
.air-summary__facts b{display:block;font-size:11px;letter-spacing:.04em;color:#64748b;margin-bottom:3px}
.air-summary__facts span{display:block;font-size:14px;font-weight:800;color:#0f2340}
.air-summary__facts small{display:block;margin-top:2px;font-size:11.5px;color:#94a3b8;line-height:1.45}
.air-summary h3{font-size:16px;margin:22px 0 6px;color:#0f2340}
.air-summary__region-lead{margin:0 0 8px;font-size:13px;line-height:1.7;color:#475569}
.air-summary__tablewrap{overflow-x:auto;-webkit-overflow-scrolling:touch;border:1px solid #e2e8f0;border-radius:12px;background:#fff}
.air-summary__table{width:100%;border-collapse:collapse;font-size:13px;min-width:560px;table-layout:fixed}
.air-summary__table thead th:first-child{width:24%}
.air-summary__table thead th:nth-child(2){width:18%}
.air-summary__table caption{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.air-summary__table th,.air-summary__table td{padding:9px 11px;text-align:left;border-bottom:1px solid #edf2f7;vertical-align:top}
.air-summary__table thead th{background:#f7fafc;font-size:12px;color:#475569;font-weight:700;white-space:nowrap}
.air-summary__table thead th span{font-weight:400;color:#94a3b8;font-size:11px}
.air-summary__table tbody tr:last-child th,.air-summary__table tbody tr:last-child td{border-bottom:0}
.air-summary__table tbody th{font-weight:700;white-space:nowrap}
.air-summary__table tbody th a{color:#0f2340;text-decoration:none;border-bottom:1px solid #cdd9ea}
.air-summary__table td small{display:block;font-size:11px;color:#94a3b8;font-weight:400;margin-top:2px}
.air-summary__table td.cell-ok{color:#0f5132;font-weight:700}
.air-summary__table td.cell-muted,.air-summary__table td.cell-zero{color:#94a3b8}
.air-summary__table td.cell-miles{font-weight:700;color:#0f2340;white-space:nowrap}
.air-summary__note{font-size:12.5px;line-height:1.75;color:#475569;margin:14px 0 0}
.air-summary__more{font-size:13px;line-height:1.8;margin:8px 0 0}
.air-summary__more a{color:#1d4ed8;font-weight:700;text-decoration:underline;text-underline-offset:2px}
.air-summary__mobile-note{display:none;font-size:12px;color:#64748b;margin:12px 0 0}
.air-summary__opening-line{display:flex;flex-wrap:wrap;align-items:baseline;column-gap:7px}.air-summary__opening-line span[hidden]{display:none}.air-summary__opening-line small{color:#64748b}
@media(max-width:760px){.air-summary__facts{grid-template-columns:repeat(2,minmax(0,1fr))}.air-summary__opening{grid-column:1/-1}}
@media(max-width:640px){.air-summary__table{min-width:0;font-size:12px}.air-summary__table th,.air-summary__table td{padding:8px 7px}.air-summary__table thead th{white-space:normal;font-size:11px;line-height:1.35}.air-summary__table tbody th{white-space:normal;font-size:12px}.air-summary__table thead th:first-child{width:30%}.air-summary__table thead th:nth-child(2){width:26%}.air-summary__table tbody th a{border-bottom:0}.air-summary__table td small{font-size:10.5px}.air-summary__table td.cell-miles{font-size:11.5px;white-space:normal}.air-summary__table thead th:nth-child(5),.air-summary__table tbody td:nth-child(5),.air-summary__table thead th:nth-child(6),.air-summary__table tbody td:nth-child(6){display:none}.air-summary__mobile-note{display:block}}
</style>"""


def apply_block(block: str, home_text: str) -> str:
    if START not in home_text or END not in home_text:
        raise SystemExit(f"air/index.html 에 {START} / {END} 마커가 없습니다.")
    pattern = re.compile(re.escape(START) + r".*?" + re.escape(END), re.S)
    if not pattern.search(home_text):
        raise SystemExit("요약 블록 마커 순서가 깨졌습니다.")
    out = pattern.sub(lambda _m: block, home_text, count=1)

    if NOTE_START in out or NOTE_END in out:
        if not (NOTE_START in out and NOTE_END in out):
            raise SystemExit("데이터 기준 문구 마커가 반만 남았습니다.")
        note = build_note()
        note_pattern = re.compile(re.escape(NOTE_START) + r".*?" + re.escape(NOTE_END), re.S)
        out = note_pattern.sub(lambda _m: note, out, count=1)
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="파일을 쓰지 않고 최신 여부만 확인")
    args = parser.parse_args()

    block = build_block()
    original = HOME.read_text(encoding="utf-8")
    updated = apply_block(block, original)

    if STYLE not in updated:
        raise SystemExit("air/index.html 에 요약 블록 스타일(<style>)이 없습니다. 먼저 스타일을 넣으세요.")

    if args.check:
        if updated != original:
            print("air/index.html 의 요약 블록이 스냅숏과 다릅니다. 스크립트를 다시 실행하세요.")
            raise SystemExit(1)
        print("air/index.html 요약 블록 최신 상태")
        return
    if updated == original:
        print("변경 없음 — air/index.html 요약 블록이 이미 최신입니다.")
        return
    HOME.write_text(updated, encoding="utf-8")
    size = len(block.encode("utf-8"))
    print(f"air/index.html 요약 블록 갱신 완료 ({size:,} bytes)")


if __name__ == "__main__":
    main()
