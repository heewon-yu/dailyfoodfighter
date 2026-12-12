#!/usr/bin/env python3
"""마일지도 노선별 정적 SEO 페이지 생성 (/air/route/{slug}/).

데이터 출처(저장소 안 파일만 사용)
  air/data/award-chart.json          대한항공 공식 공제표 + 직항 노선표
  air/data/airports.json             공항 사전(한글·영문 이름)
  air/data/peak-season.json          2026~2027 성수기 기간
  air/data/preview/index.json        최신 스냅샷 포인터·수집 시각·13개월 목록
  index.json의 files 목록            공개 달력 실측 좌석(프레스티지 P·일등석 F)

하는 일
  1) 운영 제외 공항(CNX·MEL)을 뺀 노선 각각에 air/route/{o}-{d}/index.html 생성
     - 노선 고유 제목·설명·H1·공제표·13개월 월별 잔여석 표·성수기 기간·노선 팁·접이식 FAQ 4문항
     - WebPage + BreadcrumbList + FAQPage JSON-LD (본문 문구와 동일)
  2) air/route/index.html 안의 <!-- ROUTE-INDEX-START/END --> 블록에 전체 노선 목차 재생성

재실행해도 결과가 같도록(멱등) 만들었고, 스냅샷이 갱신되면 다시 돌리면 된다.
"""
from __future__ import annotations

import html
import json
import re
import argparse
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from air_route_notes import NOTES  # noqa: E402  노선별 해설(공항·도시 성격)

ROOT = Path(__file__).resolve().parent.parent
AIR = ROOT / "air"
DATA = AIR / "data"
ORIGIN = "https://dailyfoodfighter.com"
KST = timezone(timedelta(hours=9))

KOREA_AIRPORTS = {"ICN": "인천", "GMP": "김포"}
AMERICAS = {"ATL", "BOS", "DFW", "HNL", "IAD", "JFK", "LAS", "LAX", "ORD", "SEA", "SFO", "YVR", "YYZ"}
EXCLUDED_AIRPORTS = {"CNX", "MEL"}

CABIN_LABEL = {"business": "프레스티지(P)", "first": "일등석(F)"}
CABIN_SHORT = {"business": "프레스티지", "first": "일등석"}
STATUS_LABEL = {"available": "좌석 있음", "unavailable": "좌석 없음", "unknown": "미조회"}


def load_json(path: Path):
    with path.open(encoding="utf-8") as handle:
        return json.load(handle)


def preview_index() -> dict:
    """Build with the candidate manifest in this isolated worktree, never HEAD."""
    return load_json(DATA / "preview" / "index.json")


def parse_instant(value: str) -> datetime:
    instant = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if instant.tzinfo is None:
        raise ValueError("snapshot timestamps must include an offset")
    return instant


def collected_instant(index: dict) -> datetime:
    return parse_instant(index["_latest_collected_at"]).astimezone(KST)


def data_modified_date(index: dict) -> str:
    return collected_instant(index).date().isoformat()


def esc(value) -> str:
    return html.escape(str(value), quote=True)


def won(value: int) -> str:
    return f"{value:,}"


def disp(code: str, airports: dict) -> str:
    """표시용 공항 이름: ICN → 인천, NRT → 도쿄(나리타)."""
    if code in KOREA_AIRPORTS:
        return KOREA_AIRPORTS[code]
    name = airports[code]["name"]
    if "/" in name:
        city, terminal = name.split("/", 1)
        terminal = terminal.strip()
        if terminal and terminal not in city:
            return f"{city}({terminal})"
        return city
    return name


def city_of(code: str, airports: dict) -> str:
    return airports[code].get("city") or disp(code, airports)


def slug_of(origin: str, destination: str) -> str:
    return f"{origin.lower()}-{destination.lower()}"


# --------------------------------------------------------------------- 스냅샷

def collect_availability(index: dict, active_legs: set[tuple[str, str]]):
    """Count only files declared by this manifest. Missing evidence stays unknown.

    A deliberately referenced older snapshot is valid; an unreferenced directory
    must never supply fallback data. Validate all inputs before rendering.
    """
    base = (DATA / "preview").resolve()
    months = index["collection"]["months"]
    if (not months or len(set(months)) != len(months) or
            any(not re.fullmatch(r"[0-9]{4}-(0[1-9]|1[0-2])", month) for month in months)):
        raise ValueError("invalid collection months")
    primary = index["snapshot"]
    if not re.fullmatch(r"[0-9a-f]{16}", primary):
        raise ValueError("invalid snapshot id")
    files = index["files"]
    if not isinstance(files, list) or not files:
        raise ValueError("snapshot has no files")
    data: dict = defaultdict(lambda: defaultdict(lambda: defaultdict(Counter)))
    used: dict = defaultdict(dict)
    checked: dict = defaultdict(dict)
    newest: dict[str, datetime] = {}
    keys, file_pairs, file_snapshots = set(), set(), set()
    row_count = 0
    observed_legs = set()
    for entry in files:
        region, month = entry["region"], entry["month"]
        match = re.fullmatch(r"snapshots/([0-9a-f]{16})/([a-z-]+)/([0-9]{4}-[0-9]{2})[.]json", entry["path"])
        if not match or match.groups()[1:] != (region, month) or month not in months:
            raise ValueError(f"invalid manifest file declaration: {entry!r}")
        if (region, month) in file_pairs:
            raise ValueError(f"duplicate manifest file for {region}/{month}")
        file_pairs.add((region, month))
        snapshot = match[1]
        file_snapshots.add(snapshot)
        path = base / entry["path"]
        if not path.resolve().is_relative_to(base):
            raise ValueError(f"manifest file escapes its base: {entry['path']}")
        payload = load_json(path)
        items = payload["items"]
        if (payload["region"], payload["month"], payload["total"], len(items)) != (
                region, month, entry["total"], entry["total"]):
            raise ValueError(f"manifest metadata mismatch: {path}")
        row_count += len(items)
        for item in items:
            leg = (item["origin"], item["destination"])
            cabin, status = item["cabin"], item["status"]
            date = datetime.fromisoformat(item["departure_date"]).date().isoformat()
            if (leg not in active_legs or cabin not in CABIN_LABEL or
                    status not in STATUS_LABEL or date != item["departure_date"] or date[:7] != month):
                raise ValueError(f"invalid route/cabin/status/date in {path}: {leg} {cabin} {status} {date}")
            key = (*leg, date, cabin)
            if key in keys:
                raise ValueError(f"duplicate route/date/cabin: {key}")
            keys.add(key)
            observed_legs.add(leg)
            acquired = parse_instant(item["collected_at"])
            if snapshot not in newest or acquired > newest[snapshot]:
                newest[snapshot] = acquired
            if month not in checked[leg] or acquired > checked[leg][month]:
                checked[leg][month] = acquired
            used[leg][month] = snapshot
            data[leg][month][cabin][status] += 1
    regions = {r for r, _ in file_pairs}
    if file_pairs != {(r, m) for r in regions for m in months}:
        raise ValueError("a region/month file is not declared")
    if (primary not in file_snapshots or observed_legs != active_legs or
            row_count != index["total"] or not newest):
        raise ValueError("manifest snapshot/route/record coverage mismatch")
    index["_latest_collected_at"] = max(newest.values()).isoformat()
    return data, used, checked, {snap: dt.astimezone(KST).date().isoformat() for snap, dt in newest.items()}


def days_in_month(month: str) -> int:
    year, mon = (int(x) for x in month.split("-"))
    if mon == 12:
        return 31
    return (datetime(year, mon + 1, 1) - datetime(year, mon, 1)).days


# ------------------------------------------------------------------- 성수기

def peak_periods(peak: dict, key: str, month: str) -> list[tuple[datetime, datetime]]:
    year, mon = month.split("-")
    raw = peak.get("periods", {}).get(key, {}).get(year, {}).get(str(int(mon)), [])
    out = []
    for span in raw:
        start_text, end_text = span.split("~")
        start_mon, start_day = (int(x) for x in start_text.split("-"))
        end_mon, end_day = (int(x) for x in end_text.split("-"))
        start = datetime(int(year), start_mon, start_day).date()
        end = datetime(int(year), end_mon, end_day).date()
        out.append((start, end))
    return out


def peak_day_count(peak: dict, key: str, month: str) -> int:
    total = 0
    first = datetime(int(month[:4]), int(month[5:7]), 1).date()
    last = first + timedelta(days=days_in_month(month) - 1)
    for start, end in peak_periods(peak, key, month):
        lo = max(start, first)
        hi = min(end, last)
        if lo <= hi:
            total += (hi - lo).days + 1
    return total


def peak_text(peak: dict, key: str, month: str) -> str:
    """'12월 25~27일' 형태로 표기."""
    parts = []
    for start, end in peak_periods(peak, key, month):
        if start.month == end.month:
            if start.day == end.day:
                parts.append(f"{start.month}월 {start.day}일")
            else:
                parts.append(f"{start.month}월 {start.day}~{end.day}일")
        else:
            parts.append(f"{start.month}월 {start.day}일~{end.month}월 {end.day}일")
    return ", ".join(parts)


def peak_sentence(peak: dict, key: str, months: list[str]) -> str:
    chunks = []
    for month in months:
        text = peak_text(peak, key, month)
        if text:
            chunks.append(f"{month[:4]}년 {text}")
    return ", ".join(chunks)


# --------------------------------------------------------------- 페이지 조각

ANALYTICS = """<!-- ANALYTICS-START: 네이버 애널리틱스 + GA4 (실서버 도메인에서만 로드·전송) -->
<script src="/assets/analytics.js?v=1"></script>
<!-- ANALYTICS-END -->"""

CROSS_LINKS = """<section aria-labelledby="air-cross-tools" style="max-width:1120px;margin:34px auto 0;padding:0 20px">
  <h2 id="air-cross-tools" style="margin:0 0 4px;font-size:17px;color:#0f2340">좌석을 찾았다면, 다음에 볼 것</h2>
  <p style="margin:0 0 14px;font-size:13px;line-height:1.65;color:#64748b">마일지도를 쓰는 사람이 함께 보는 도구입니다. 모두 회원가입·로그인 없이 무료로 씁니다.</p>
  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:10px">
    <a href="/card/mileage/" style="display:block;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;text-decoration:none;color:#0f2340;font-size:14px;font-weight:700;line-height:1.45">대한항공 마일리지 카드<small style="display:block;margin-top:3px;font-size:11.5px;font-weight:400;color:#64748b;line-height:1.5">적립률·연회비·전월실적 비교 TOP 5</small></a>
    <a href="/card/lounge/" style="display:block;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;text-decoration:none;color:#0f2340;font-size:14px;font-weight:700;line-height:1.45">공항라운지 무료 카드<small style="display:block;margin-top:3px;font-size:11.5px;font-weight:400;color:#64748b;line-height:1.5">이용 횟수·동반자·실적 조건</small></a>
    <a href="/cal/miles/" style="display:block;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;text-decoration:none;color:#0f2340;font-size:14px;font-weight:700;line-height:1.45">마일리지 가치 계산기<small style="display:block;margin-top:3px;font-size:11.5px;font-weight:400;color:#64748b;line-height:1.5">1마일이 현금 얼마인지 계산</small></a>
    <a href="/hotel/" style="display:block;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;text-decoration:none;color:#0f2340;font-size:14px;font-weight:700;line-height:1.45">힐튼포숙지도<small style="display:block;margin-top:3px;font-size:11.5px;font-weight:400;color:#64748b;line-height:1.5">포인트 숙박 vs 세금 포함 현금가</small></a>
    <a href="/map/overseas/" style="display:block;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;text-decoration:none;color:#0f2340;font-size:14px;font-weight:700;line-height:1.45">해외지도<small style="display:block;margin-top:3px;font-size:11.5px;font-weight:400;color:#64748b;line-height:1.5">도착지 호텔·미슐랭 식당 지도</small></a>
    <a href="/card/picking/" style="display:block;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;text-decoration:none;color:#0f2340;font-size:14px;font-weight:700;line-height:1.45">내 소비 피킹률 계산기<small style="display:block;margin-top:3px;font-size:11.5px;font-weight:400;color:#64748b;line-height:1.5">연회비 빼고 실제 혜택 순위</small></a>
  </div>
  <div class="dff-share" data-dff-share="이 노선·달력 결과, 같이 갈 사람에게 보내세요" data-dff-share-note="링크를 복사해 보내면 같은 조건의 화면이 그대로 열립니다. 좌석은 수집 시점 기준이라 예약 전 재확인이 필요합니다." style="--dff-share-accent:#0f766e"></div>
  <script src="/assets/dff-share.js" defer></script>
</section>"""

FOOTER = CROSS_LINKS + """<footer style="max-width:1120px;margin:36px auto 0;padding:20px 20px 32px;border-top:1px solid #e2e8f0;font-size:12.5px;color:#64748b;line-height:1.85">
  <p style="margin:0 0 6px">마일지도: <a href="/air/">보너스 좌석 검색</a> · <a href="/air/calendar/">달력·노선 지도</a> · <a href="/air/route/">노선 상세·전체 노선</a> · <a href="/air/new/">신규 좌석</a> · <a href="/air/first/">일등석</a> · <a href="/air/mileage/">공제표</a> · <a href="/air/guide/">이용안내</a> · <a href="/air/award-seat-opening/">좌석 오픈일</a> · <a href="/cal/miles/">마일 가치 계산기</a></p>
  <p style="margin:0 0 4px"><strong style="color:#0f2340">쓸모있는 모음.zip</strong> · <a href="/about/">사이트 소개</a> · <a href="/editorial-policy/">콘텐츠 작성 원칙</a> · <a href="/contact/">문의·오류 제보</a> · <a href="/privacy/">개인정보처리방침</a></p>
  <p style="margin:0">표시되는 보너스 좌석은 수집 시점 기준이며 실제 예약 가능 여부를 보장하지 않습니다. 마일리지·좌석 최종 확인과 예약은 대한항공 공식 사이트에서 하세요.</p>
</footer>"""

ROUTE_CSS = """<style>
.route-facts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:0}
@media(max-width:900px){.route-facts{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:560px){.route-facts{grid-template-columns:1fr}}
.route-fact{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:13px 15px}
.route-fact b{display:block;font-size:11.5px;letter-spacing:.04em;text-transform:uppercase;color:#64748b;margin-bottom:4px}
.route-fact span{font-size:15px;font-weight:700;color:#0f2340}
.route-fact small{display:block;margin-top:3px;font-size:12px;color:#64748b;line-height:1.55}
.air-table td.cell-ok{font-weight:700;color:#0f5132}
.air-table td.cell-zero{color:#94a3b8}
.cell-sub{display:block;font-size:11.5px;font-weight:400;color:#94a3b8}
.route-breadcrumb{font-size:12.5px;color:#64748b;margin:0 0 10px}
.route-breadcrumb a{color:#2563eb;text-decoration:none}
.route-note{font-size:13px;color:#475569;line-height:1.75;margin:10px 0 0}
.route-links{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.route-links a{display:inline-block;border:1px solid #cdd9ea;border-radius:999px;padding:7px 13px;font-size:13px;font-weight:700;color:#1d4ed8;text-decoration:none;background:#f7fafe}
.route-links a:hover{background:#eef4ff}
.route-prose{font-size:15px;line-height:1.85;color:#1e293b}
.route-prose h2{font-size:19px;margin:30px 0 10px;color:#0f2340}
.route-prose h3{font-size:16px;margin:20px 0 6px;color:#1e293b}
.route-prose ul{margin:6px 0 12px;padding-left:20px}
.route-prose li{margin:4px 0}
.route-faq summary{font-size:15.5px;font-weight:700;cursor:pointer;margin:12px 0 6px;color:#0f2340;overflow-wrap:anywhere}
.route-faq p{margin:0 0 10px;font-size:14.5px;line-height:1.8;color:#334155}
.route-siblings{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px;margin-top:10px}
.route-siblings a{display:block;background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:11px 13px;font-size:13.5px;font-weight:700;color:#0f2340;text-decoration:none}
.route-siblings a small{display:block;font-weight:400;color:#64748b;font-size:11.5px;margin-top:2px}
@media(max-width:600px){.air-table{font-size:12px}.route-prose{font-size:14.5px}
.route-seat-table th:nth-child(2),.route-seat-table td:nth-child(2){display:none}}
</style>"""


def jsonld(payload) -> str:
    return (
        '<script type="application/ld+json">\n'
        + json.dumps(payload, ensure_ascii=False, indent=2)
        + "\n</script>"
    )


def snapshot_meta(index: dict) -> str:
    return f'<meta name="milemap-snapshot" content="{esc(index["snapshot"])}">'


def route_head(*, title, description, url, jsonld_payload, index) -> str:
    blocks = jsonld_payload if isinstance(jsonld_payload, list) else [jsonld_payload]
    jsonld_html = "\n".join(jsonld(block) for block in blocks)
    return f"""<head>
<meta charset="UTF-8">
{snapshot_meta(index)}
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="index, follow, max-image-preview:large">
<title>{esc(title)}</title>
<meta name="description" content="{esc(description)}">
<meta name="theme-color" content="#0f2340">
<link rel="canonical" href="{esc(url)}">
<meta property="og:type" content="website">
<meta property="og:locale" content="ko_KR">
<meta property="og:site_name" content="마일지도">
<meta property="og:url" content="{esc(url)}">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(description)}">
<meta property="og:image" content="{ORIGIN}/air/og-air-illustrated.jpg">
<meta property="og:image:secure_url" content="{ORIGIN}/air/og-air-illustrated.jpg">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="남색 배경에 비행기와 접힌 세계지도, 금색 좌석 표식으로 노선을 표시한 마일지도 일러스트">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{esc(title)}">
<meta name="twitter:description" content="{esc(description)}">
<meta name="twitter:image" content="{ORIGIN}/air/og-air-illustrated.jpg">
<link rel="stylesheet" href="/air/assets/air-app.css?v=23">
{ROUTE_CSS}
{jsonld_html}
{ANALYTICS}
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="apple-touch-icon" sizes="180x180" href="/assets/icons/apple-touch-icon.png">
</head>"""


# --------------------------------------------------------------- 노선 데이터

def haversine_km(a: dict, b: dict) -> float:
    from math import asin, cos, radians, sin, sqrt

    lat1, lon1, lat2, lon2 = map(radians, (a["lat"], a["lon"], b["lat"], b["lon"]))
    dlat, dlon = lat2 - lat1, lon2 - lon1
    h = sin(dlat / 2) ** 2 + cos(lat1) * cos(lat2) * sin(dlon / 2) ** 2
    return 2 * 6371.0 * asin(sqrt(h))


def build_route_record(route, airports, chart_regions, data, used, checked, peak, months, index, snap_dates):
    o, d = route["o"], route["d"]
    region_key = route["region"]
    region = chart_regions[region_key]
    miles = route["miles"]
    legs = [(o, d), (d, o)]

    leg_stats = {}
    for leg in legs:
        per_month = []
        for month in months:
            counts = data.get(leg, {}).get(month, {})
            p = counts.get("business", Counter())
            f = counts.get("first", Counter())
            per_month.append(
                {
                    "month": month,
                    "days": days_in_month(month),
                    "p_available": p.get("available", 0),
                    "p_unavailable": p.get("unavailable", 0),
                    "p_unknown": p.get("unknown", 0),
                    "f_available": f.get("available", 0),
                    "f_unavailable": f.get("unavailable", 0),
                    "f_unknown": f.get("unknown", 0),
                    "snapshot": used.get(leg, {}).get(month),
                    "checked_at": checked.get(leg, {}).get(month),
                }
            )
        leg_stats[leg] = per_month

    def totals(leg, cabin):
        available = sum(row[f"{cabin}_available"] for row in leg_stats[leg])
        observed = sum(row[f"{cabin}_available"] + row[f"{cabin}_unavailable"] for row in leg_stats[leg])
        return available, observed

    p_out_avail, p_out_obs = totals((o, d), "p")
    p_back_avail, p_back_obs = totals((d, o), "p")
    f_out_avail, f_out_obs = totals((o, d), "f")
    f_back_avail, f_back_obs = totals((d, o), "f")

    months_with_p = [row["month"] for row in leg_stats[(o, d)] if row["p_available"] > 0]
    months_months = [row["month"] for row in leg_stats[(o, d)] if row["p_available"] == row["days"]]
    months_with_data = [row["month"] for row in leg_stats[(o, d)] if row["p_available"] + row["p_unavailable"] > 0]

    peak_key_out = "국제선_미주출발" if o in AMERICAS else "국제선_미주출발외"
    peak_key_back = "국제선_미주출발" if d in AMERICAS else "국제선_미주출발외"

    snapshots_used = sorted({row["snapshot"] for leg in legs for row in leg_stats[leg] if row["snapshot"]})
    fallback = [
        (snap, snap_dates.get(snap, "")) for snap in snapshots_used if snap != index.get("snapshot")
    ]
    return {
        "o": o,
        "d": d,
        "region_key": region_key,
        "region_label": region["label"],
        "official_region": route.get("official_region", ""),
        "miles": miles,
        "legs": legs,
        "leg_stats": leg_stats,
        "months": months,
        "p_out_avail": p_out_avail,
        "p_out_obs": p_out_obs,
        "p_back_avail": p_back_avail,
        "p_back_obs": p_back_obs,
        "distance_km": round(haversine_km(airports[o], airports[d])),
        "f_out_avail": f_out_avail,
        "f_out_obs": f_out_obs,
        "f_back_avail": f_back_avail,
        "f_back_obs": f_back_obs,
        "months_with_p": months_with_p,
        "months_full_p": months_months,
        "months_with_data": months_with_data,
        "peak_key_out": peak_key_out,
        "peak_key_back": peak_key_back,
        "snapshots": snapshots_used,
        "fallback": fallback,
        "index": index,
    }


def month_label(month: str) -> str:
    return f"{month[:4]}년 {int(month[5:7])}월"


def month_list_text(months: list[str]) -> str:
    """['2027-03','2027-07'] → '2027년 3월·7월', 연도가 섞이면 각각 표기."""
    if not months:
        return ""
    years = {m[:4] for m in months}
    if len(years) == 1:
        return f"{months[0][:4]}년 " + "·".join(f"{int(m[5:7])}월" for m in months)
    return "·".join(month_label(m) for m in months)


def checked_text(checked_at: datetime | None) -> str:
    if not checked_at:
        return ""
    local = checked_at.astimezone(KST)
    return f"확인 {local.year}.{local.month}.{local.day}"


def availability_cell(available: int, unavailable: int, unknown: int, days: int,
                      checked_at: datetime | None = None) -> str:
    observed = available + unavailable
    checked_label = checked_text(checked_at)
    checked_suffix = f" · {checked_label}" if checked_label else ""
    if observed == 0 and unknown == 0:
        return '<span class="cell-muted">자료 없음</span>'
    if observed == 0:
        checked_line = f'<span class="cell-sub">{checked_label}</span>' if checked_label else ''
        return f'<span class="cell-muted">미조회 {unknown}일</span>{checked_line}'
    if available == 0:
        return f'<span class="cell-zero">좌석 없음</span><span class="cell-sub">조회 {observed}일{checked_suffix}</span>'
    return (
        f'<span class="cell-ok">{available}일</span>'
        f'<span class="cell-sub">조회 {observed}일·없음 {unavailable}일{checked_suffix}</span>'
    )


REGION_TIPS = {
    "일본": "일본 노선은 대한항공 공제표에서 가장 낮은 구간입니다. 편도 프레스티지 22,500마일, 성수기 32,500마일로 단거리 여행에 마일을 쓰기 좋고, 같은 마일로 갈 수 있는 다른 일본 노선과 좌석 상황을 비교해 보는 편이 낫습니다.",
    "중국/동북아시아": "중국·동북아시아 노선은 일본과 같은 15,000마일 구간입니다. 홍콩·타이베이·상하이처럼 출장 수요가 꾸준한 도시가 포함되어 있어, 주중 출발과 주말 출발의 좌석 차이를 함께 보는 편이 좋습니다.",
    "동남아시아/괌": "동남아시아·괌 노선은 편도 프레스티지 35,000마일, 성수기 52,500마일 구간입니다. 연휴 성수기와 겹치면 17,500마일이 더 들기 때문에, 날짜를 하루라도 옮길 수 있다면 성수기 기간을 먼저 확인하는 편이 좋습니다.",
    "유럽/중동": "유럽·중동 노선은 편도 프레스티지 62,500마일, 성수기 92,500마일 구간입니다. 장거리라 성수기와 평수기 차이가 30,000마일로 커서, 출발일을 조정할 여지가 있다면 성수기 날짜를 먼저 피하는 것이 유리합니다.",
    "북미": "북미 노선은 편도 프레스티지 62,500마일, 성수기 92,500마일 구간입니다. 대한항공 성수기 기준은 출발 지역에 따라 달라서, 미국·캐나다에서 출발하는 귀국편에는 '미주 출발' 성수기가 따로 적용됩니다.",
    "대양주": "대양주 노선은 편도 프레스티지 62,500마일, 성수기 92,500마일 구간입니다. 남반구 노선이라 대한민국 출발 기준 성수기와 현지 휴가철이 겹치는 달이 있어, 같은 달 안에서도 날짜별 좌석 차이를 함께 확인하는 편이 좋습니다.",
}


def render_page(rec: dict, airports: dict, peak: dict, siblings: list[tuple[str, str]]) -> str:
    o, d = rec["o"], rec["d"]
    o_name, d_name = disp(o, airports), disp(d, airports)
    route_name = f"{o_name}–{d_name}"
    url = f"{ORIGIN}/air/route/{slug_of(o, d)}/"
    miles = rec["miles"]
    months = rec["months"]
    index = rec["index"]

    collected = collected_instant(index)
    collected_text = f"{collected.year}년 {collected.month}월 {collected.day}일 {collected:%H:%M} KST"
    first_month, last_month = months[0], months[-1]
    window_text = f"{month_label(first_month)}~{month_label(last_month)}"

    # --- 제목/설명 ---------------------------------------------------------
    title = f"대한항공 {route_name} 마일리지 좌석·마일리지 예매 | 공제표·잔여석"
    if rec["p_out_obs"] == 0:
        description = (
            f"{route_name} 대한항공 직항 노선의 마일리지 공제표(비즈니스 편도 {won(miles['P'][0])}마일)와 "
            f"성수기 기준을 정리했습니다. 공개 달력 스냅샷에 좌석 기록이 없어 실시간 조회 링크로 확인하세요."
        )
    elif rec["p_out_avail"] == 0:
        description = (
            f"{route_name} 대한항공 마일리지 좌석(보너스 항공권·비즈니스·퍼스트 보너스 좌석)을 {window_text} 13개월 스냅샷으로 확인했습니다. "
            f"조회된 날짜에는 비즈니스(프레스티지) 좌석 표식이 없었고, 공제 마일은 편도 {won(miles['P'][0])}마일(성수기 {won(miles['P'][1])}마일)입니다."
        )
    else:
        p_months = len(rec["months_with_p"])
        description = (
            f"{route_name} 대한항공 마일리지 좌석(보너스 항공권·비즈니스·퍼스트 보너스 좌석)을 {window_text} 13개월 스냅샷으로 정리했습니다. "
            f"비즈니스(프레스티지) 편도 {won(miles['P'][0])}마일부터, 좌석이 확인된 달 {p_months}개월과 월별 확인일수·성수기 공제표를 표로 비교하세요."
        )

    h1 = f"대한항공 {route_name} 마일리지 좌석 조회"
    lead = (
        f"마일리지 예매 전 비즈니스·퍼스트 예약 가능 날짜 확인 · "
        f"공제표와 {window_text} 13개월 잔여석 · {rec['region_label']} 노선"
    )

    # --- 사실 카드 ---------------------------------------------------------
    fact_miles = (
        f"<span>프레스티지 편도 {won(miles['P'][0])}마일</span>"
        f"<small>성수기 {won(miles['P'][1])}마일 · 일반석 {won(miles['E'][0])}마일</small>"
    )
    if rec["p_out_obs"] == 0:
        seat_fact = "<span>좌석 기록 없음</span><small>공개 달력 스냅샷에 이 노선 기록이 없습니다.</small>"
    elif rec["p_out_avail"] == 0:
        seat_fact = (
            f"<span>조회 {rec['p_out_obs']}일 모두 좌석 없음</span>"
            "<small>프레스티지 좌석 표식이 확인된 날이 없습니다. 없는 좌석이 아니라 조회 시점 기록입니다.</small>"
        )
    else:
        seat_fact = (
            f"<span>{len(rec['months_with_p'])}개월 / 13개월</span>"
            f"<small>프레스티지 좌석이 하루 이상 확인된 달 · 확인일 {rec['p_out_avail']}일</small>"
        )
    facts = f"""<div class="route-facts">
      <div class="route-fact"><b>출발</b><span>{esc(o_name)} ({o})</span><small>{esc(airports[o]['name'])}</small></div>
      <div class="route-fact"><b>도착</b><span>{esc(d_name)} ({d})</span><small>{esc(airports[d]['name'])}</small></div>
      <div class="route-fact"><b>운항 방향</b><span>{esc(o_name)}↔{esc(d_name)}</span><small>양방향 직항 · 권역 {esc(rec['region_label'])}</small></div>
      <div class="route-fact"><b>직선거리</b><span>약 {rec['distance_km']:,} km</span><small>{esc(rec['region_label'])} {rec['region_route_count']}개 노선 중 {rec['rank_in_region']}번째</small></div>
      <div class="route-fact"><b>공제 마일</b>{fact_miles}</div>
      <div class="route-fact"><b>좌석 확인</b>{seat_fact}</div>
    </div>"""

    # --- 공제표 -----------------------------------------------------------
    reg = rec["region_key"]
    award_rows = []
    for letter, label in (("E", "일반석 (E)"), ("P", "프레스티지 (P)"), ("F", "일등석 (F)")):
        low, high = miles[letter]
        award_rows.append(
            "<tr>"
            f"<th scope=\"row\">{label}</th>"
            f"<td class=\"num\">{won(low)}</td>"
            f"<td class=\"num\">{won(high)}</td>"
            f"<td class=\"num\">{won(low * 2)}</td>"
            f"<td class=\"num\">{won(high * 2)}</td>"
            "</tr>"
        )
    award_table = f"""<div class="air-table-wrap">
      <table class="air-table">
        <caption class="cell-muted" style="caption-side:top;text-align:left;font-size:12.5px;padding-bottom:6px">{esc(rec['region_label'])} 노선 공제 마일 · 단위 마일</caption>
        <thead>
          <tr><th scope="col">등급</th><th scope="col" class="num">편도 평수기</th><th scope="col" class="num">편도 성수기</th><th scope="col" class="num">왕복 평수기</th><th scope="col" class="num">왕복 성수기</th></tr>
        </thead>
        <tbody>
          {''.join(award_rows)}
        </tbody>
      </table>
    </div>
    <p class="route-note">대한항공 공식 공제표의 {esc(rec['region_label'])} 구간 값을 그대로 옮겼습니다. 왕복은 가는 편·오는 편의 탑승일을 각각 기준으로 성수기 여부를 적용해 합산한 값이며, 세금과 유류할증료는 공제 마일에 포함되지 않습니다. 일반석(E)은 공제표 값만 안내하고, 잔여 좌석은 마일지도가 수집하지 않습니다.</p>"""

    # --- 13개월 표 --------------------------------------------------------
    has_first = rec["f_out_avail"] > 0 or rec["f_back_avail"] > 0
    head_cols = [
        '<th scope="col">월</th>',
        '<th scope="col">성수기</th>',
        f'<th scope="col">{esc(o_name)}→{esc(d_name)}<br>프레스티지</th>',
        f'<th scope="col">{esc(d_name)}→{esc(o_name)}<br>프레스티지</th>',
    ]
    if has_first:
        head_cols.append(f'<th scope="col">{esc(o_name)}→{esc(d_name)}<br>일등석</th>')
        head_cols.append(f'<th scope="col">{esc(d_name)}→{esc(o_name)}<br>일등석</th>')

    rows = []
    for out_row, back_row in zip(*[rec["leg_stats"][leg] for leg in rec["legs"]]):
        month = out_row["month"]
        peak_days = peak_day_count(peak, rec["peak_key_out"], month)
        peak_cell = f"{peak_days}일" if peak_days else '<span class="cell-muted">—</span>'
        cells = [
            f'<th scope="row">{month_label(month)}</th>',
            f'<td class="num">{peak_cell}</td>',
            f'<td class="num">{availability_cell(out_row["p_available"], out_row["p_unavailable"], out_row["p_unknown"], out_row["days"], out_row["checked_at"])}</td>',
            f'<td class="num">{availability_cell(back_row["p_available"], back_row["p_unavailable"], back_row["p_unknown"], back_row["days"], back_row["checked_at"])}</td>',
        ]
        if has_first:
            cells.append(
                f'<td class="num">{availability_cell(out_row["f_available"], out_row["f_unavailable"], out_row["f_unknown"], out_row["days"], out_row["checked_at"])}</td>'
            )
            cells.append(
                f'<td class="num">{availability_cell(back_row["f_available"], back_row["f_unavailable"], back_row["f_unknown"], back_row["days"], back_row["checked_at"])}</td>'
            )
        rows.append("<tr>" + "".join(cells) + "</tr>")

    fallback_note = ""
    if rec["fallback"]:
        chunks = []
        for snap, date in rec["fallback"]:
            when = f"{date[:4]}년 {int(date[5:7])}월 {int(date[8:10])}일" if date else "이전"
            chunks.append(f"{when} 수집분(스냅샷 {snap})")
        fallback_note = (
            '<p class="route-note">이 노선은 최신 수집 스냅샷에 포함되지 않아 '
            + ", ".join(chunks)
            + "으로 표를 채웠습니다. 해당 월의 좌석 표식은 그 수집 시점 기준입니다.</p>"
        )
    first_partial = ""
    first_out = rec["leg_stats"][(o, d)][0]
    if 0 < first_out["p_available"] + first_out["p_unavailable"] < first_out["days"]:
        first_partial = (
            f'<p class="route-note">{month_label(first_out["month"])}은 수집이 시작된 달로 조회일수가 적습니다. '
            "좌석 표식이 없는 날짜와 미조회 날짜를 구분해서 보세요.</p>"
        )

    if rec["p_out_obs"] == 0:
        seats_table = (
            '<div class="air-notice air-notice--info" role="note"><span class="air-notice__icon" aria-hidden="true">i</span>'
            f"<div>대한항공 공개 보너스 좌석 달력에 이 노선이 나타나지 않아 {window_text} 스냅샷에 좌석 기록이 없습니다. "
            "좌석이 없다는 뜻이 아니므로, 아래 실시간 조회에서 노선과 날짜를 지정해 확인해 주세요.</div></div>"
        )
    else:
        seats_table = f"""<div class="air-table-wrap">
      <table class="air-table route-seat-table">
        <caption class="cell-muted" style="caption-side:top;text-align:left;font-size:12.5px;padding-bottom:6px">{window_text} 월별 좌석 표식 확인일수</caption>
        <thead><tr>{''.join(head_cols)}</tr></thead>
        <tbody>{''.join(rows)}</tbody>
      </table>
    </div>
    <p class="route-note"><strong>13일 / 조회 31일</strong>처럼 읽습니다. 앞 숫자는 그 달 가운데 프레스티지 좌석 표식이 확인된 날 수, '조회'는 달력이 응답한 날 수입니다. <strong>미조회</strong>는 좌석이 없다는 뜻이 아니라 아직 그 날짜가 달력에 열리지 않았다는 뜻이고, <strong>자료 없음</strong>은 해당 노선·월의 스냅샷이 없다는 뜻입니다. 좌석 수는 항공사가 공개하지 않아 표시하지 않습니다.</p>{first_partial}{fallback_note}"""

    # --- 성수기 ----------------------------------------------------------
    peak_out_text = peak_sentence(peak, rec["peak_key_out"], months)
    peak_note = (
        f"<p><strong>대한민국 출발 기준 성수기</strong>({window_text}): {esc(peak_out_text) if peak_out_text else '해당 기간 없음'}</p>"
    )
    if rec["peak_key_back"] != rec["peak_key_out"]:
        peak_back_text = peak_sentence(peak, rec["peak_key_back"], months)
        peak_note += (
            f"<p><strong>미주 출발 기준 성수기</strong>(귀국편에 적용): {esc(peak_back_text) if peak_back_text else '해당 기간 없음'}</p>"
        )
    else:
        peak_note += (
            "<p>성수기는 대한민국 출발·도착 여정 모두 <strong>각 구간 탑승일</strong>을 기준으로 적용합니다. "
            "표의 성수기 일수는 대한항공이 공지한 기간을 월별로 센 값입니다.</p>"
        )

    # --- 노선 팁 (데이터 기반) -------------------------------------------
    bullets = []
    dist_km = rec["distance_km"]
    nearest = rec["region_closest"]
    farthest = rec["region_farthest"]
    distance_bullet = f"{esc(o_name)}–{esc(d_name)} 직선거리는 약 {dist_km:,}km입니다. "
    count, rank = rec["region_route_count"], rec["rank_in_region"]
    if count == 1:
        distance_bullet += f"{esc(rec['region_label'])} 구간의 유일한 직항 노선입니다."
    elif rank == count:
        distance_bullet += (
            f"같은 {esc(rec['region_label'])} 구간 {count}개 노선 가운데 가장 먼 노선입니다. "
            f"공제표는 거리가 아니라 권역 단위라, 이 노선은 같은 프레스티지 {won(miles['P'][0])}마일 구간에서 가장 먼 거리를 갑니다."
        )
    elif rank == 1:
        distance_bullet += (
            f"같은 {esc(rec['region_label'])} 구간 {count}개 노선 가운데 가장 짧습니다. "
            f"같은 프레스티지 {won(miles['P'][0])}마일로 이보다 먼 곳을 가는 노선도 구간 안에 있습니다."
        )
    else:
        distance_bullet += (
            f"같은 {esc(rec['region_label'])} 구간 {count}개 노선 가운데 {rank}번째로 멉니다. "
            f"공제표는 거리가 아니라 권역 단위로 정해져서, 같은 프레스티지 {won(miles['P'][0])}마일로 이보다 먼 곳을 가는 노선도 구간 안에 있습니다."
        )
    if nearest is not rec and nearest["distance_km"] != dist_km:
        distance_bullet += (
            f" 이 구간에서 가장 짧은 노선은 {esc(disp(nearest['o'], airports))}–{esc(disp(nearest['d'], airports))}(약 {nearest['distance_km']:,}km)입니다."
        )
    elif farthest is not rec and farthest["distance_km"] != dist_km:
        distance_bullet += (
            f" 이 구간에서 가장 긴 노선은 {esc(disp(farthest['o'], airports))}–{esc(disp(farthest['d'], airports))}(약 {farthest['distance_km']:,}km)입니다."
        )
    bullets.append(distance_bullet)

    if rec["p_out_obs"] > 0 or rec["p_back_obs"] > 0:
        bullets.append(
            f"같은 13개월 동안 가는 편({esc(o_name)}→{esc(d_name)})은 조회 {rec['p_out_obs']}일 중 좌석 표식 {rec['p_out_avail']}일, "
            f"오는 편({esc(d_name)}→{esc(o_name)})은 조회 {rec['p_back_obs']}일 중 {rec['p_back_avail']}일이었습니다. "
            "표의 두 방향을 함께 보고, 왕복은 가는 편·오는 편을 각각 확인해야 합니다."
        )

    peak_counts = [(month, peak_day_count(peak, rec["peak_key_out"], month)) for month in months]
    peak_top = max(peak_counts, key=lambda item: item[1])
    if peak_top[1] > 0:
        bullets.append(
            f"대한민국 출발 기준 성수기 일수가 가장 많은 달은 {month_label(peak_top[0])}({peak_top[1]}일)입니다. "
            f"이 달에 타면 프레스티지 편도 공제가 {won(miles['P'][1])}마일로 평수기보다 {won(miles['P'][1] - miles['P'][0])}마일 더 듭니다."
        )
    if rec["p_out_obs"] > 0:
        if rec["p_out_avail"] == 0:
            bullets.append(
                f"{window_text} 스냅샷에서 {esc(o_name)}→{esc(d_name)} 프레스티지 좌석 표식은 조회된 날짜에 한 번도 나타나지 않았습니다(조회 {rec['p_out_obs']}일). "
                "좌석이 없다는 뜻은 아니며, 날짜가 열리면 다시 조회됩니다. 실시간 조회로 날짜를 좁혀 확인하는 편이 좋습니다."
            )
        else:
            top = max(row["p_available"] for row in rec["leg_stats"][(o, d)])
            top_months = [row["month"] for row in rec["leg_stats"][(o, d)] if row["p_available"] == top]
            bullets.append(
                f"{esc(o_name)}→{esc(d_name)} 프레스티지 좌석은 "
                + ("13개월 모두에서" if len(rec["months_with_p"]) == len(months) else f"13개월 중 {len(rec['months_with_p'])}개월에서")
                + f" 하루 이상 확인됐고, 확인일은 모두 {rec['p_out_avail']}일입니다. "
                f"좌석 표식이 확인된 날이 가장 많았던 달은 {month_list_text(top_months)}로, 달마다 {top}일이었습니다."
            )
            if rec["months_full_p"]:
                bullets.append(
                    f"{month_list_text(rec['months_full_p'])}에는 조회된 날짜에 프레스티지 좌석 표식이 모두 있었습니다. "
                    "먼 달일수록 아직 조회되지 않은 날짜가 남아 있어, 표의 '미조회'가 줄어드는지 함께 보면 좋습니다."
                )
            zero_months = [
                row["month"]
                for row in rec["leg_stats"][(o, d)]
                if row["p_available"] + row["p_unavailable"] > 0 and row["p_available"] == 0
            ]
            if zero_months:
                bullets.append(
                    f"{month_list_text(zero_months)}에는 조회된 날짜에 프레스티지 좌석 표식이 없었습니다. "
                    "조회일수가 적은 달은 표식이 적을 수도 있으니, '미조회'와 구분해서 보세요."
                )
    else:
        bullets.append(
            "이 노선은 대한항공 공개 달력에 나타나지 않아 마일지도 스냅샷에 좌석 기록이 없습니다. "
            "직항 운항 여부와 좌석은 대한항공 예약 화면에서 확인해야 하며, 아래 실시간 조회로도 바로 이동할 수 있습니다."
        )
    if has_first:
        bullets.append(
            f"일등석은 13개월 스냅샷에서 {esc(o_name)}→{esc(d_name)} {rec['f_out_avail']}일, "
            f"{esc(d_name)}→{esc(o_name)} {rec['f_back_avail']}일에 표식이 확인됐습니다. 일등석은 좌석 수가 적어 한 번에 사라지는 경우가 많습니다."
        )
    else:
        bullets.append(
            "일등석 좌석 표식은 13개월 스냅샷에서 한 번도 조회되지 않았습니다. 일등석이 없는 기재이거나 공개 달력에 열리지 않은 경우이며, 실제 기재는 대한항공에서 확인해야 합니다."
        )
    bullets.append(
        "공개 보너스 좌석 달력은 360일 앞까지 열리므로, 13개월 중 먼 달의 날짜는 매일 새로 채워집니다. 오늘 조회되지 않은 날짜가 다음 주에 열릴 수 있습니다."
    )
    tips_html = "".join(f"<li>{b}</li>" for b in bullets if b)

    if rec["p_out_obs"] == 0 and rec["p_back_obs"] == 0:
        intro = (
            f"대한항공 {route_name} 노선은 출발지 {o_name}, 도착지 {d_name}인 {rec['region_label']} 직항 구간으로, 직선거리는 약 {dist_km:,}km입니다. "
            f"공제표상 편도 비즈니스(프레스티지) {won(miles['P'][0])}마일·퍼스트(일등석) {won(miles['F'][0])}마일이며, 마일지도 스냅샷에는 이 노선의 좌석 기록이 아직 없습니다. 마일리지 예매 전에는 실시간 조회로 날짜를 확인하세요."
        )
    else:
        intro = (
            f"대한항공 {route_name} 노선은 출발지 {o_name}, 도착지 {d_name}인 {rec['region_label']} 직항 구간으로, 직선거리는 약 {dist_km:,}km입니다. "
            f"공제표상 편도 비즈니스(프레스티지) {won(miles['P'][0])}마일·퍼스트(일등석) {won(miles['F'][0])}마일이며, "
            f"13개월 스냅샷에서 비즈니스 좌석 표식은 가는 편 {rec['p_out_avail']}일, 오는 편 {rec['p_back_avail']}일에 확인됐습니다. "
            f"마일리지 예매(보너스 항공권)와 비즈니스·퍼스트 예약은 대한항공 공식 사이트·앱에서 진행합니다."
        )
    note = NOTES[slug_of(o, d)]

    # --- FAQ ------------------------------------------------------------
    faqs = []
    if rec["p_out_obs"] == 0:
        faq1_a = (
            f"이 노선은 대한항공 공개 보너스 좌석 달력에 나타나지 않아 {window_text} 마일지도 스냅샷에 좌석 기록이 없습니다. "
            "좌석이 없다는 뜻은 아니므로, 실시간 조회에서 노선과 날짜를 지정해 확인해야 합니다."
        )
    elif rec["p_out_avail"] == 0:
        faq1_a = (
            f"{window_text} 스냅샷에서 {esc(o_name)}→{esc(d_name)} 프레스티지 좌석 표식은 조회된 날짜에 한 번도 나타나지 않았습니다(조회 {rec['p_out_obs']}일). "
            "좌석이 없었다는 뜻이지 앞으로도 없다는 뜻은 아니므로, 실시간 조회로 다시 확인해야 합니다."
        )
    else:
        top = max(row["p_available"] for row in rec["leg_stats"][(o, d)])
        top_months = [row["month"] for row in rec["leg_stats"][(o, d)] if row["p_available"] == top]
        also = [m for m in rec["months_full_p"] if m not in top_months]
        faq1_a = (
            f"{window_text} 마일지도 스냅샷에서 {esc(o_name)}→{esc(d_name)} 프레스티지 좌석 표식이 가장 많이 확인된 달은 {month_list_text(top_months)}이고, "
            f"달마다 좌석 표식이 확인된 날짜가 {top}일이었습니다."
        )
        if also:
            faq1_a += f" {month_list_text(also)}도 조회된 날짜에 모두 좌석 표식이 있었습니다."
        faq1_a += " 좌석은 조회 시점에 따라 달라지므로 날짜를 지정해 다시 확인하는 편이 좋습니다."
    faqs.append((f"{o_name}–{d_name} 프레스티지 보너스 좌석은 13개월 중 언제 가장 많았나요?", faq1_a))

    faq2_a = (
        f"대한항공 공제표 기준 {esc(rec['region_label'])} 노선 프레스티지석은 편도 평수기 {won(miles['P'][0])}마일, 성수기 {won(miles['P'][1])}마일입니다. "
        f"일반석은 편도 {won(miles['E'][0])}마일·{won(miles['E'][1])}마일, 일등석은 편도 {won(miles['F'][0])}마일·{won(miles['F'][1])}마일입니다. "
        "왕복은 가는 편과 오는 편의 탑승일을 각각 기준으로 성수기 여부를 적용해 합산하며, 세금과 유류할증료는 공제 마일에 포함되지 않습니다."
    )
    faqs.append((f"{o_name}–{d_name} 편도 공제 마일은 얼마인가요?", faq2_a))

    if has_first:
        faq3_a = (
            f"{window_text} 스냅샷에서 일등석 좌석 표식은 {esc(o_name)}→{esc(d_name)} {rec['f_out_avail']}일, "
            f"{esc(d_name)}→{esc(o_name)} {rec['f_back_avail']}일 확인됐습니다. 일등석은 편도 평수기 {won(miles['F'][0])}마일, "
            f"성수기 {won(miles['F'][1])}마일이며, 좌석 수가 적어 표식이 있어도 바로 소진될 수 있습니다."
        )
    else:
        faq3_a = (
            f"{window_text} 스냅샷에서 이 노선의 일등석 좌석 표식은 한 번도 조회되지 않았습니다. "
            "대한항공 공개 달력에 일등석이 열리지 않는 노선일 수 있으며, 실제 일등석 기재와 운항 여부는 대한항공 예약 화면에서 확인해야 합니다."
        )
    faqs.append((f"{o_name}–{d_name} 노선에 일등석 보너스 좌석도 있나요?", faq3_a))

    faq4_a = (
        f"마일지도에서는 마일리지 좌석만 조회합니다. 마일리지 예매(보너스 항공권 예매·발권)와 비즈니스 예약·퍼스트 예약은 "
        f"대한항공 공식 사이트나 앱에서 SKYPASS 계정으로 진행하고, 필요 마일은 이 페이지 공제표의 "
        f"비즈니스 편도 {won(miles['P'][0])}마일(성수기 {won(miles['P'][1])}마일)을 기준으로 예상할 수 있습니다."
    )
    faqs.append((f"대한항공 {o_name}–{d_name} 마일리지 예매·비즈니스 예약은 어떻게 하나요?", faq4_a))

    faq_html = "".join(
        f"<details><summary>{esc(q)}</summary><p>{esc(a)}</p></details>" for q, a in faqs
    )

    # --- 같은 권역 노선 ----------------------------------------------------
    sibling_html = "".join(
        f'<a href="/air/route/{slug_of(s[0], s[1])}/">{esc(disp(s[0], airports))}–{esc(disp(s[1], airports))}'
        f'<small>{esc(s[2])}</small></a>'
        for s in siblings
    )

    # --- JSON-LD ---------------------------------------------------------
    breadcrumb = {
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "쓸모있는 모음.zip", "item": f"{ORIGIN}/"},
            {"@type": "ListItem", "position": 2, "name": "마일지도", "item": f"{ORIGIN}/air/"},
            {"@type": "ListItem", "position": 3, "name": "노선별 보너스 좌석", "item": f"{ORIGIN}/air/route/"},
            {"@type": "ListItem", "position": 4, "name": f"{route_name} 보너스 좌석", "item": url},
        ],
    }
    webpage = {
        "@type": "WebPage",
        "@id": f"{url}#webpage",
        "url": url,
        "name": h1,
        "alternateName": [
            f"대한항공 {route_name} 마일리지 좌석",
            f"대한항공 {route_name} 마일리지 예매",
            f"대한항공 {route_name} 비즈니스 예약",
            f"대한항공 {route_name} 퍼스트 예약",
        ],
        "description": description,
        "inLanguage": "ko",
        "datePublished": "2026-12-01",
        "dateModified": data_modified_date(index),
        "isPartOf": {
            "@type": "WebApplication",
            "@id": f"{ORIGIN}/air/#app",
            "name": "마일지도",
            "url": f"{ORIGIN}/air/",
        },
        "publisher": {
            "@type": "Organization",
            "@id": f"{ORIGIN}/#organization",
            "name": "쓸모있는 모음.zip",
            "url": f"{ORIGIN}/",
        },
        "about": {
            "@type": "Place",
            "name": f"{d_name} ({d})",
            "address": {"@type": "PostalAddress", "addressCountry": airports[d].get("country")},
        },
    }
    faq_ld = {
        "@type": "FAQPage",
        "@id": f"{url}#faq",
        "mainEntity": [
            {
                "@type": "Question",
                "name": q,
                "acceptedAnswer": {"@type": "Answer", "text": a},
            }
            for q, a in faqs
        ],
    }
    ld = [
        {"@context": "https://schema.org", **webpage},
        {"@context": "https://schema.org", **breadcrumb},
        {"@context": "https://schema.org", **faq_ld},
    ]

    # --- 조회 링크 --------------------------------------------------------
    live_route = f"/air/route/?origin={o}&destination={d}&month={last_month}"
    live_search = f"/air/?origin={o}&destination={d}"
    live_calendar = f"/air/calendar/?origin={o}&destination={d}&month={last_month}"

    body = f"""<body data-air-page="route-detail">
<main id="air-main" class="air-main">
  <a class="dff-home-back" href="/">← 쓸모있는 모음.zip</a>
  <nav class="route-breadcrumb" aria-label="현재 위치"><a href="/">홈</a> › <a href="/air/">마일지도</a> › <a href="/air/route/">노선별 보너스 좌석</a> › <span aria-current="page">{esc(route_name)}</span></nav>

  <div class="air-page-head">
    <p class="air-hero__eyebrow" style="color:#2563eb">Route · {esc(rec['region_label'])}</p>
    <h1>{esc(h1)}</h1>
    <p>{esc(lead)}</p>
  </div>

  <p class="air-data-note"><span class="air-dot air-dot--fresh" aria-hidden="true"></span>데이터 기준 {collected_text} 수집 스냅샷 · 대한항공 공개 보너스 좌석 달력 {window_text} 13개월</p>

  <div class="air-notice" role="note">
    <span class="air-notice__icon" aria-hidden="true">⚠</span>
    <div>좌석 수는 항공사가 공개하지 않아 표시하지 않습니다. 표에 나오는 것은 '좌석 표식이 있었는지'뿐이며, 예약 가능 인원이나 잔여 좌석 수가 아닙니다.</div>
  </div>

  <section class="air-section" aria-labelledby="route-facts">
    <h2 id="route-facts">노선 한눈에</h2>
    {facts}
  </section>

  <section class="air-section" aria-labelledby="award-chart">
    <h2 id="award-chart">대한항공 마일리지 공제표 — {esc(rec['region_label'])}</h2>
    {award_table}
  </section>

  <section class="air-section" aria-labelledby="seats">
    <h2 id="seats">13개월 월별 잔여 보너스 좌석</h2>
    {seats_table}
  </section>

  <section class="air-section" aria-labelledby="peak">
    <h2 id="peak">성수기 기간과 공제 마일 차이</h2>
    <div class="air-card">
      {peak_note}
      <p class="route-note">성수기에는 프레스티지 편도 공제가 {won(miles['P'][0])}마일에서 {won(miles['P'][1])}마일로 {won(miles['P'][1] - miles['P'][0])}마일 늘어납니다. 대한항공 공제표와 성수기 공지를 기준으로 했으며, 공지가 바뀌면 이 값도 달라집니다.</p>
    </div>
  </section>

  <section class="air-section route-prose" aria-labelledby="tips">
    <h2 id="tips">{esc(route_name)} 노선을 볼 때 확인할 점</h2>
    <p>{esc(intro)}</p>
    <p>{esc(note)}</p>
    <p>{esc(REGION_TIPS[rec['region_key']])}</p>
    <ul>{tips_html}</ul>
  </section>

  <section class="air-section route-prose route-faq" aria-labelledby="faq">
    <h2 id="faq">자주 묻는 질문</h2>
    {faq_html}
  </section>

  <section class="air-section" aria-labelledby="live">
    <h2 id="live">이 노선 실시간으로 조회하기</h2>
    <p class="route-note">표의 숫자는 수집 시점 기록입니다. 실제 예약 가능 여부는 아래 화면에서 노선과 날짜를 지정해 다시 확인하세요.</p>
    <div class="route-links">
      <a href="{esc(live_route)}">노선 상세에서 보기</a>
      <a href="{esc(live_search)}">보너스 좌석 검색</a>
      <a href="{esc(live_calendar)}">달력으로 보기</a>
      <a href="/air/mileage/">공제표 전체</a>
      <a href="/air/route/">전체 노선 목록</a>
    </div>
  </section>

  <section class="air-section" aria-labelledby="siblings">
    <h2 id="siblings">같은 권역 다른 노선</h2>
    <div class="route-siblings">{sibling_html}</div>
  </section>

  {FOOTER}
</main>
<script>if('serviceWorker' in navigator){{window.addEventListener('load',function(){{navigator.serviceWorker.register('/sw.js').catch(function(){{}});}});}}</script>
</body>"""

    head = route_head(title=title, description=description, url=url, jsonld_payload=ld, index=index)
    return f"<!DOCTYPE html>\n<html lang=\"ko\">\n{head}\n{body}\n</html>\n"


# --------------------------------------------------------------- 허브 목차

ROUTE_INDEX_START = "<!-- ROUTE-INDEX-START -->"
ROUTE_INDEX_END = "<!-- ROUTE-INDEX-END -->"


def render_index_block(records: list[dict], airports: dict) -> str:
    by_region: dict[str, list[dict]] = defaultdict(list)
    for rec in records:
        by_region[rec["region_label"]].append(rec)

    region_order = ["일본", "중국·동북아시아", "동남아시아·괌", "유럽·중동", "북미", "대양주"]
    ordered = [r for r in region_order if r in by_region] + [r for r in by_region if r not in region_order]

    blocks = []
    for label in ordered:
        rows = sorted(by_region[label], key=lambda r: (r["o"], r["d"]))
        body_rows = []
        for rec in rows:
            route_name = f"{disp(rec['o'], airports)}–{disp(rec['d'], airports)}"
            slug = slug_of(rec["o"], rec["d"])
            if rec["p_out_obs"] == 0:
                seat = '<span class="cell-muted">좌석 기록 없음</span>'
            elif rec["p_out_avail"] == 0:
                seat = f'<span class="cell-muted">조회 {rec["p_out_obs"]}일 · 좌석 없음</span>'
            else:
                seat = f"{len(rec['months_with_p'])}개월 · {rec['p_out_avail']}일"
            body_rows.append(
                "<tr>"
                f'<th scope="row"><a href="/air/route/{slug}/">{esc(route_name)}</a>'
                f'<span class="cell-sub">{rec["o"]}–{rec["d"]} 직항</span></th>'
                f'<td class="num">{won(rec["miles"]["P"][0])}</td>'
                f'<td class="num">{seat}</td>'
                "</tr>"
            )
        blocks.append(
            f"""<h3 style="font-size:16px;margin:22px 0 8px;color:#0f2340">{esc(label)} <span class="air-count" style="font-weight:400;color:#64748b;font-size:13px">{len(rows)}개 노선</span></h3>
    <div class="air-table-wrap">
      <table class="air-table">
        <thead><tr><th scope="col">노선</th><th scope="col" class="num">프레스티지 편도(평수기, 마일)</th><th scope="col" class="num">13개월 중 좌석 확인</th></tr></thead>
        <tbody>
          {''.join(body_rows)}
        </tbody>
      </table>
    </div>"""
        )

    total = len(records)
    return f"""{ROUTE_INDEX_START}
<section class="air-section" id="air-route-list" aria-labelledby="air-route-list-title">
  <style>#air-route-list .cell-sub{{display:block;font-size:11.5px;font-weight:400;color:#94a3b8;margin-top:2px}}</style>
  <h2 id="air-route-list-title">대한항공 직항 노선 전체 {total}개 — 노선별 보너스 좌석</h2>
  <p style="font-size:14.5px;color:#475569;line-height:1.8;margin:0 0 6px">대한항공 직항 국제선 도시 노선 {total}곳을 한 목록에 모았습니다. 마일리지 예매·비즈니스 예약·퍼스트 예약 전에 노선을 눌러 그 노선의 공제표(일반석·프레스티지·일등석 편도/왕복), 성수기 기간, 13개월 월별 잔여석 표를 확인하세요. '13개월 중 좌석 확인'은 프레스티지 보너스 좌석 표식이 하루 이상 확인된 달과 날짜 수입니다.</p>
  {''.join(blocks)}
</section>
{ROUTE_INDEX_END}"""


def render_index_page(block: str, index: dict) -> tuple[Path, str]:
    path = AIR / "route" / "index.html"
    text = path.read_text(encoding="utf-8")
    if ROUTE_INDEX_START in text and ROUTE_INDEX_END in text:
        pattern = re.compile(
            re.escape(ROUTE_INDEX_START) + r".*?" + re.escape(ROUTE_INDEX_END), re.S
        )
        text = pattern.sub(lambda _: block, text, count=1)
    else:
        anchor = "</div>\n\n<section aria-labelledby=\"air-route-guide\""
        if anchor not in text:
            anchor = '<div id="air-route-view"></div>'
            insert = '<div id="air-route-view"></div>\n\n' + block
        else:
            insert = '</div>\n\n' + block + '\n\n<section aria-labelledby="air-route-guide"'
            anchor = anchor
        text = text.replace(anchor, insert, 1)
    pattern = re.compile(r'(?m)^\s*<meta name="milemap-snapshot" content="[^"]*">\n')
    text = pattern.sub("", text)
    text = text.replace("<head>\n", f"<head>\n  {snapshot_meta(index)}\n", 1)
    if text.count(snapshot_meta(index)) != 1 or ROUTE_INDEX_START not in text:
        raise ValueError("missing expected route index anchors")
    return path, text


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="verify all route HTML matches the manifest without writing")
    args = parser.parse_args()
    airports = {a["code"]: a for a in load_json(DATA / "airports.json")["airports"]}
    chart = load_json(DATA / "award-chart.json")
    regions = {r["key"]: r for r in chart["regions"]}
    peak = load_json(DATA / "peak-season.json")
    index = preview_index()
    months = index["collection"]["months"]

    active = [
        route for route in chart["routes"]
        if route["o"] not in EXCLUDED_AIRPORTS and route["d"] not in EXCLUDED_AIRPORTS
    ]
    expected = {(r["o"], r["d"]) for r in active}
    legs = expected | {(d, o) for o, d in expected}
    manifest_legs = index["collection"]["routes"]
    if (len(active) != 54 or len(expected) != 54 or len(legs) != 108 or
            len(manifest_legs) != 108 or set(manifest_legs) != {f"{o}-{d}" for o, d in legs}):
        raise ValueError("expected 54 active routes and 108 directional manifest routes")
    data, used, checked, snap_dates = collect_availability(index, legs)
    records = [
        build_route_record(route, airports, regions, data, used, checked, peak, months, index, snap_dates)
        for route in active
    ]

    # 같은 권역 이웃 노선 4개 (자기 자신 제외)
    by_region: dict[str, list[dict]] = defaultdict(list)
    for rec in records:
        by_region[rec["region_key"]].append(rec)

    # 권역 안 거리 순위 (공항 좌표 기반 직선거리)
    for group in by_region.values():
        ordered = sorted(group, key=lambda r: r["distance_km"])
        for rank, rec in enumerate(ordered, 1):
            rec["rank_in_region"] = rank
            rec["region_route_count"] = len(ordered)
            rec["region_closest"] = ordered[0]
            rec["region_farthest"] = ordered[-1]

    outputs = {}
    for rec in records:
        siblings = []
        pool = sorted(by_region[rec["region_key"]], key=lambda r: (r["o"], r["d"]))
        start = pool.index(rec)
        for step in range(1, len(pool)):
            other = pool[(start + step) % len(pool)]
            if other is rec:
                continue
            label = f"프레스티지 편도 {won(other['miles']['P'][0])}마일"
            if other["p_out_obs"]:
                label += f" · 좌석 {len(other['months_with_p'])}개월 확인"
            siblings.append((other["o"], other["d"], label))
            if len(siblings) == 4:
                break
        page = render_page(rec, airports, peak, siblings)
        out = AIR / "route" / slug_of(rec["o"], rec["d"]) / "index.html"
        outputs[out] = page

    path, content = render_index_page(render_index_block(records, airports), index)
    outputs[path] = content
    changed = [path for path, body in outputs.items()
               if not path.is_file() or path.read_text(encoding="utf-8") != body]
    if args.check and changed:
        print(f"ROUTE PAGES: {len(changed)}/{len(outputs)} stale for snapshot {index['snapshot']}", file=sys.stderr)
        raise SystemExit(1)
    for path in changed:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(outputs[path], encoding="utf-8")
    print(f"ROUTE PAGES: {len(records)} routes, {len(changed)} files changed "
          f"(snapshot {index['snapshot']}, latest collection {index['_latest_collected_at']})")
    no_seat = [slug_of(r['o'], r['d']) for r in records if r['p_out_obs'] == 0]
    print(f"좌석 기록 없는 노선: {', '.join(no_seat) if no_seat else '없음'}")


if __name__ == "__main__":
    main()
