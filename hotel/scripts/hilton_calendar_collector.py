#!/usr/bin/env python3
"""힐튼포숙지도 — 월별 달력 수집기 (실제 Chrome · 웹큐 1건 단위)

`/hotel/` 의 '월별 달력 조회'가 요청한 **호텔 1곳 · 한 달 · 성인 N명** 을 힐튼 공식
`Price Calendar`(Find the Best Price)에서 읽어 `/api/hotel/ingest` 로 D1 에 올린다.
마일지도(대한항공) 수집기와는 사이트·세션·쿨다운 파일이 모두 분리되어 있다.

■ 읽는 화면 (2026-12-02 실측 · 비로그인)
    https://www.hilton.com/en/hotels/{code}/                       ← 쿠키·Akamai 세션 확보
    https://www.hilton.com/en/book/reservation/flexibledates/?      ← 월 달력(포인트/현금 토글)
        ctyhocn=SELCICI&arrivalDate=YYYY-MM-DD&departureDate=YYYY-MM-DD
        &redeemPts=true&room1NumAdults=2

  · 월 탭: `role=tab` 의 접근성 이름이 `January 2027` 형식이고, 25개월치가 스크롤 탭으로 있다.
  · 날짜 버튼의 `aria-label` 이 판독의 정답이다(화면 텍스트보다 정확하고 안정적).
      포인트: "Best price, December 2 through December 3, 80,000 Points per night for 1 night.
              Standard Room Reward. Choose room."
      현금  : "December 2 through December 3, ₩574,200 average per night for 1 night.
              Honors Discount. Choose room."
      매진  : "Hotel sold out for December 8." (disabled)
  · `Use Points & Money` 체크를 **켜면 포인트**, **끄면 세금 포함 KRW 현금가**가 같은 달력에 그려진다.
    (현금 모드에는 "Prices include all taxes and fees in South Korean Won." 문구가 함께 나온다)
  · `Select currency` 는 native select — 호텔 기본 통화가 KRW 가 아니면 KRW 로 바꾼 뒤 읽는다.

■ 안전 규칙 (마일지도와 분리)
  · 403/429/Access Denied/캡차 → `Halt` → 워커가 **힐튼 전용 30분 쿨다운 파일**을 남기고 즉시 중단한다.
    마일지도의 쿨다운·잠금 파일은 절대 건드리지 않는다.
  · 달력 탭이 없거나(월 미개설) 제목이 대상 월과 다르거나 대기 초과면 수집하지 않는다(CALENDAR_* 실패).
  · 달을 바꾸면 힐튼 달력은 10초 넘게 전부 'Sold out' 자리표시자를 그린다(2026-12-02 실측).
    그래서 탭을 누른 뒤 그 달 가격이 그려지거나(진짜 매진으로 확정될 때)까지 기다려 판독한다.
  · 오늘(KST) 이전 날짜는 저장하지 않는다.

■ 사용
    python3 hotel/scripts/hilton_calendar_collector.py --self-test        # 오프라인 판독 규칙 검증
    python3 hotel/scripts/hilton_calendar_collector.py --once \
        --hotel-code SELCICI --month 2027-01 --adults 2 --attach http://127.0.0.1:9223 --dry-run
    # 실제 수집·업로드(토큰: HILTON_INGEST_TOKEN 또는 기존 AIR_INGEST_TOKEN 파일)
    python3 hotel/scripts/hilton_calendar_collector.py --once \
        --hotel-code SELCICI --month 2027-01 --adults 2 --attach http://127.0.0.1:9223

  웹큐는 `hilton_queue_worker.py` 가 1건씩 꺼내 이 모듈을 호출한다.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

KST = timezone(timedelta(hours=9))
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]                      # 저장소 루트(dailyfoodfighter)
OUT_DIR = HERE / "data" / "calendar"

API_BASE = os.environ.get("HILTON_API_BASE", "https://dailyfoodfighter.com/api/hotel")
HOTEL_URL = "https://www.hilton.com/en/hotels/{code}/"
CALENDAR_URL = ("https://www.hilton.com/en/book/reservation/flexibledates/?"
                "ctyhocn={code}&arrivalDate={arrival}&departureDate={departure}"
                "&redeemPts=true&room1NumAdults={adults}")
BROWSER_UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")

MONTH_NAMES = ("January", "February", "March", "April", "May", "June",
               "July", "August", "September", "October", "November", "December")
MONTH_BY_PREFIX = {name[:3].lower(): index + 1 for index, name in enumerate(MONTH_NAMES)}
MONTH_RE = re.compile(r"^(\d{4})-(0[1-9]|1[0-2])$")
HOTEL_CODE_RE = re.compile(r"^[A-Z0-9]{5,8}$")

# 화면이 차단 페이지로 바뀌었을 때의 문구 (collect_locations.py 와 같은 목록)
HALT_TEXT = ("Something went wrong", "Reference No.", "Access Denied",
             "Pardon Our Interruption", "Verify you are human", "captcha",
             "Access to this page has been denied")
POINTS_LABEL = re.compile(r"([\d,]+)\s+Points per night", re.I)
CASH_LABEL = re.compile(r"(?:₩|KRW\s*)([\d,]+)", re.I)
DAY_LABEL = re.compile(
    r"^(?:Best price,\s*)?([A-Za-z]+)\s+(\d{1,2})(?:\s+through\s+([A-Za-z]+)\s+(\d{1,2}))?")
SOLD_OUT_LABEL = re.compile(r"^(?:Best price,\s*)?Hotel sold out for\s+([A-Za-z]+)\s+(\d{1,2})", re.I)

# 날짜 버튼의 aria-label 만 모은다(탭·상단 버튼과 섞이지 않게).
READ_JS = """
() => {
  const tabs = [...document.querySelectorAll('[role="tab"]')].map((t) => ({
    label: (t.getAttribute('aria-label') || t.innerText || '').replace(/\\s+/g, ' ').trim(),
    selected: t.getAttribute('aria-selected') === 'true'
  }));
  const headings = [...document.querySelectorAll('h2')]
    .map((h) => (h.innerText || '').replace(/\\s+/g, ' ').trim())
    .filter((t) => /^[A-Z][a-z]+ \\d{4}$/.test(t));
  const days = [];
  for (const b of document.querySelectorAll('button[aria-label]')) {
    const label = (b.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
    if (!/(through|sold out for)/i.test(label)) continue;
    days.push({ label, disabled: !!b.disabled, text: (b.innerText || '').replace(/\\s+/g, ' ').trim() });
  }
  const body = (document.body && document.body.innerText || '');
  const taxLine = /Prices include all taxes and fees in ([^.\\n]+)\\./.exec(body);
  return {
    tabs, headings, days,
    loading: /Loading Prices/i.test(body),
    taxIncluded: !!taxLine,
    taxCurrency: taxLine ? taxLine[1].trim() : null,
    bodySample: body.slice(0, 3000)
  };
}
"""

CURRENCY_JS = """
() => {
  const out = [];
  for (const s of document.querySelectorAll('select')) {
    const label = (s.getAttribute('aria-label') || s.name || s.id || '').trim();
    const options = [...s.options].map((o) => ({ value: o.value, label: (o.textContent || '').trim() }));
    out.push({ label, value: s.value, options });
  }
  return out;
}
"""


class Halt(Exception):
    """차단·화면 구조 변경 — 더 진행하지 않고 워커가 쿨다운/실패로 처리한다."""

    def __init__(self, kind: str, detail: str = ""):
        super().__init__(f"{kind}: {detail}")
        self.kind = kind
        self.detail = detail


# ──────────────────────────────────────────────────────────── 순수 함수(판독)
def now_kst() -> datetime:
    return datetime.now(KST).replace(microsecond=0)


def iso_now() -> str:
    return now_kst().isoformat()


def month_from_str(value: str) -> str:
    text = str(value or "").strip()
    if not MONTH_RE.match(text):
        raise ValueError("INVALID_MONTH")
    return text


def month_label(month: str, short: bool = False) -> str:
    """'2027-01' → 'January 2027' (short=True → 'Jan 2027')."""
    year, number = int(month[:4]), int(month[5:7])
    name = MONTH_NAMES[number - 1]
    return f"{name[:3] if short else name} {year}"


def month_tab_names(month: str) -> tuple[str, ...]:
    """탭 접근성 이름 후보 — 전체 이름이 정답이지만 화면 버전에 따라 약어도 온다."""
    return (month_label(month), month_label(month, short=True))


def month_days(month: str) -> int:
    year, number = int(month[:4]), int(month[5:7])
    if number == 12:
        return 31
    return (date(year, number + 1, 1) - date(year, number, 1)).days


def to_int(text: str | None):
    if text is None:
        return None
    digits = re.sub(r"[^\d]", "", str(text))
    return int(digits) if digits else None


def resolve_date(month: str, month_name: str, day: int) -> str | None:
    """'December 2' + 대상 월('2026-12') → '2026-12-02'. 달 경계를 넘는 표기도 보정한다."""
    number = MONTH_BY_PREFIX.get(str(month_name or "")[:3].lower())
    if number is None or not 1 <= int(day) <= 31:
        return None
    year = int(month[:4])
    target = int(month[5:7])
    if number == 12 and target == 1:
        year -= 1
    elif number == 1 and target == 12:
        year += 1
    try:
        return date(year, number, int(day)).isoformat()
    except ValueError:
        return None


def parse_day_label(label: str, month: str) -> dict | None:
    """날짜 버튼 aria-label 1건 → { date, points, cashKrw, rewardType, disabled }.

    판독 규칙(2026-12-02 실측 문구 그대로)
      · 'Hotel sold out for December 8.'                     → sold_out
      · '…, 80,000 Points per night … Standard Room Reward.'  → standard
      · '…, 274,000 Points per night … Premium Room Rewards.' → premium
      · '…, ₩574,200 average per night …'                     → cashKrw(통화 ₩/KRW 만 인정)
    라벨이 우리 형식이 아니면 None(추정하지 않는다).
    """
    text = " ".join(str(label or "").split())
    if not text:
        return None

    # 매진은 'Hotel sold out for December 8.' 형식 — 날짜가 문장 끝에 온다.
    sold = SOLD_OUT_LABEL.match(text)
    if sold:
        stay_date = resolve_date(month, sold.group(1), int(sold.group(2)))
        if stay_date is None:
            return None
        return {"date": stay_date, "points": None, "cashKrw": None,
                "rewardType": "sold_out"}

    match = DAY_LABEL.match(text)
    if not match:
        return None
    # 날짜 셀은 '… through …' 또는 'December 1.' 뿐이다 — 월 탭('January 2027') 같은 문구를 배제.
    if " through " not in text.lower() and not re.search(r"\d{1,2}\s*\.$", text):
        return None
    stay_date = resolve_date(month, match.group(1), int(match.group(2)))
    if stay_date is None:
        return None

    points_match = POINTS_LABEL.search(text)
    points = to_int(points_match.group(1)) if points_match else None
    cash_match = CASH_LABEL.search(text)
    cash = to_int(cash_match.group(1)) if cash_match else None

    if re.search(r"sold out", text, re.I):
        reward = "sold_out"
    elif points is not None:
        if re.search(r"Standard Room Reward", text, re.I):
            reward = "standard"
        elif re.search(r"Premium Room Rewards", text, re.I):
            reward = "premium"
        else:
            reward = "unknown"
    else:
        reward = "unknown"

    return {"date": stay_date, "points": points, "cashKrw": cash,
            "rewardType": reward}


def merge_month(month: str, points_rows: list[dict], cash_rows: list[dict],
                today: str | None = None, tax_included: bool = True) -> list[dict]:
    """포인트 판독 + 현금 판독 → 날짜별 1행. 오늘 이전·다른 달 날짜는 버린다."""
    today = today or now_kst().date().isoformat()
    cash_by_date = {row["date"]: row.get("cashKrw") for row in cash_rows if row.get("cashKrw")}
    merged: dict[str, dict] = {}
    for row in points_rows:
        if not row["date"].startswith(month) or row["date"] < today:
            continue
        item = {
            "date": row["date"],
            "points": row.get("points"),
            "cashKrw": cash_by_date.get(row["date"]),
            "rewardType": row.get("rewardType") or "unknown",
            "currency": "KRW",
            "taxIncluded": bool(tax_included),
        }
        if item["points"] and item["cashKrw"]:
            item["valuePerPoint"] = round(item["cashKrw"] / item["points"], 2)
        else:
            item["valuePerPoint"] = None
        merged[row["date"]] = item
    # 포인트 판독이 비었더라도 현금만 있는 날짜를 잃지 않는다(전부 매진/포인트 미제공 호텔).
    for row in cash_rows:
        if not row["date"].startswith(month) or row["date"] < today:
            continue
        if row["date"] in merged:
            continue
        merged[row["date"]] = {"date": row["date"], "points": None,
                               "cashKrw": row.get("cashKrw"), "rewardType": "unknown",
                               "currency": "KRW", "taxIncluded": bool(tax_included),
                               "valuePerPoint": None}
    return [merged[key] for key in sorted(merged)]


def all_sold_out(days: list[dict]) -> bool:
    """한 달 전 날짜가 매진으로만 채워졌는지 — 화면이 덜 그려진 경우가 많다."""
    if len(days) < 20:
        return False
    return all(day.get("rewardType") == "sold_out" for day in days)


def build_month_url(hotel: str, month: str, adults: int, arrival: str | None = None) -> str:
    """달력 주소 — arrival 은 '오늘+1'(세션 stay 문맥). 대상 월 탭은 클릭으로 고른다."""
    code = hotel.upper()
    arrival = arrival or (now_kst().date() + timedelta(days=1)).isoformat()
    departure = (date.fromisoformat(arrival) + timedelta(days=1)).isoformat()
    return CALENDAR_URL.format(code=code, arrival=arrival, departure=departure, adults=int(adults))


# ──────────────────────────────────────────────────────── 토큰·업로드(네트워크)
def read_token(explicit: str | None = None) -> str | None:
    """업로드 토큰 — 환경변수 → 지정 파일 → 기존 마일지도 토큰 파일 순서."""
    for name in ("HILTON_INGEST_TOKEN", "AIR_INGEST_TOKEN"):
        value = (os.environ.get(name) or "").strip()
        if value:
            return value
    candidates = [explicit] if explicit else []
    candidates += [str(Path.home() / ".config/hilton/ingest-token"),
                  str(Path.home() / ".config/milemap/air-ingest-token")]
    for path in candidates:
        if not path:
            continue
        try:
            value = Path(path).expanduser().read_text(encoding="utf-8").strip()
        except OSError:
            continue
        if value:
            return value
    return None


def http_json(url: str, body: dict | None = None, token: str | None = None,
              timeout: int = 45, retries: int = 2) -> tuple[int, dict]:
    """GET/POST JSON. 5xx·전송 오류만 재시도하고 4xx 는 그대로 돌려준다."""
    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    headers = {"User-Agent": BROWSER_UA, "Accept": "application/json"}
    if body is not None:
        headers["Content-Type"] = "application/json; charset=utf-8"
    if token:
        headers["Authorization"] = f"Bearer {token}"

    status, payload = 0, {"error": "network_error"}
    for attempt in range(retries + 1):
        request = urllib.request.Request(url, data=data, method="POST" if data else "GET",
                                         headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                status, raw = response.status, response.read()
        except urllib.error.HTTPError as exc:
            status, raw = exc.code, exc.read()
        except (urllib.error.URLError, OSError, TimeoutError):
            status, raw = 0, b""
        try:
            payload = json.loads(raw.decode("utf-8")) if raw else {"error": "empty_body"}
        except (ValueError, UnicodeError):
            payload = {"error": "invalid_json"}
        if status and not 500 <= status <= 599:
            return status, payload
        if attempt < retries:
            import time as _time
            _time.sleep((2, 4)[min(attempt, 1)])
    return status, payload


def post_ingest(hotel: str, month: str, adults: int, days: list[dict],
                token: str | None, api_base: str | None = None) -> tuple[int, dict]:
    """수집한 날짜 배열을 D1 로 올린다. 서버가 과거 날짜·범위를 다시 검사한다."""
    body = {"hotelCode": hotel.upper(), "month": month, "adults": int(adults),
            "days": days, "source": "HILTON_CDP", "observedAt": iso_now()}
    return http_json((api_base or API_BASE).rstrip("/") + "/ingest", body, token)


# ───────────────────────────────────────────────────────────── 브라우저 수집
def check_blocked(page, status: int | None, where: str) -> None:
    """401/403/429 또는 차단 문구 — 즉시 멈춘다(재시도하지 않는다)."""
    if status in (401, 403, 429):
        raise Halt(f"HTTP_{status}", where)
    try:
        sample = page.evaluate("() => (document.body && document.body.innerText || '').slice(0, 3000)")
    except Exception:
        sample = ""
    lowered = str(sample).lower()
    for token in HALT_TEXT:
        if token.lower() in lowered:
            raise Halt("BLOCKED_PAGE", f"{where} · '{token}'")


def accept_cookies(page) -> None:
    for label in ("Reject All Cookies", "Accept All Cookies"):
        try:
            button = page.get_by_role("button", name=re.compile(label, re.I)).first
            if button.is_visible(timeout=1200):
                button.click(timeout=2500)
                page.wait_for_timeout(400)
                for confirm in ("Confirm My Choices", "Save Settings", "Confirm"):
                    try:
                        inner = page.get_by_role("button", name=re.compile(confirm, re.I)).first
                        if inner.is_visible(timeout=800):
                            inner.click(timeout=2000)
                            break
                    except Exception:
                        continue
                return
        except Exception:
            continue


def set_currency_krw(page) -> bool:
    """현금 판독 전 KRW 로 맞춘다(호텔 기본 통화가 JPY·USD 인 경우 대비)."""
    try:
        selects = page.evaluate(CURRENCY_JS)
    except Exception:
        selects = []
    for item in selects or []:
        values = {str(option.get("value")): str(option.get("label")) for option in item.get("options") or []}
        if "KRW" not in values and not any("South Korean Won" in label for label in values.values()):
            continue
        target = "KRW" if "KRW" in values else next(
            value for value, label in values.items() if "South Korean Won" in label)
        try:
            page.evaluate(
                """(args) => {
                    const [label, value] = args;
                    for (const s of document.querySelectorAll('select')) {
                      const name = (s.getAttribute('aria-label') || s.name || s.id || '').trim();
                      if (name !== label) continue;
                      s.value = value;
                      s.dispatchEvent(new Event('change', { bubbles: true }));
                      return true;
                    }
                    return false;
                }""",
                [item.get("label") or "", target],
            )
            page.wait_for_timeout(1200)
            return True
        except Exception:
            continue
    return False


def read_calendar(page) -> dict:
    return page.evaluate(READ_JS)


def select_month_tab(page, month: str, timeout_ms: int = 20000) -> bool:
    """대상 월 탭을 클릭하고 제목이 그 달로 바뀌는지 확인한다."""
    for name in month_tab_names(month):
        try:
            tab = page.get_by_role("tab", name=name, exact=True).first
            if tab.count() == 0:
                continue
            tab.scroll_into_view_if_needed(timeout=3000)
            tab.click(timeout=5000)
            page.wait_for_function(
                """(want) => [...document.querySelectorAll('h2')]
                     .some((h) => (h.innerText || '').replace(/\\s+/g, ' ').trim() === want)""",
                arg=name, timeout=timeout_ms)
            return True
        except Exception:
            continue
    return False


def month_cell_labels(data: dict, month: str) -> list[str]:
    """판독 결과에서 **대상 월 셀**만 고른다.

    달 탭을 누르면 화면이 새 달을 불러오는 동안 예전 달 셀이 잠시 남는다.
    그 값(예전 달 가격)을 새 달로 착각하지 않도록 월 이름으로 걸러 낸다.
    """
    name = month_label(month).split(" ")[0]
    pattern = re.compile(
        r"^(?:Best price,\s*)?(?:Hotel sold out for\s+)?" + re.escape(name) + r"\s+\d", re.I)
    return [str(day.get("label") or "") for day in data.get("days") or []
            if pattern.match(str(day.get("label") or ""))]


def month_ready_state(data: dict, month: str, want_cash: bool) -> str:
    """대상 월이 실제로 그려졌는지 — 'priced' | 'soldout' | 'loading'.

    힐튼 달력은 달을 바꾸면 **10초 넘게** 'Hotel sold out for …' 자리표시자를 먼저 그린다.
    (2026-12-02 실측: January 2027 탭을 누르고 약 12초 뒤에 실제 포인트가 채워졌다)
    그래서 '매진'을 진짜 매진으로 읽으려면 로딩이 끝났는지까지 봐야 한다.
    """
    labels = month_cell_labels(data, month)
    wanted = "average per night" if want_cash else "points per night"
    if any(wanted in label.lower() for label in labels):
        return "priced"
    if data.get("loading"):
        return "loading"
    if labels and all(re.search(r"sold out for", label, re.I) for label in labels):
        return "soldout"
    return "loading"


def wait_month_ready(page, month: str, want_cash: bool, timeout_ms: int = 45000) -> str:
    """대상 월 가격이 그려지거나(정말 전부 매진으로 확정될 때)까지 기다린다."""
    wanted = "average per night" if want_cash else "points per night"
    try:
        page.wait_for_function(
            """(args) => {
                 const [name, want] = args;
                 const re = new RegExp('^(?:Best price,\\\\s*)?(?:Hotel sold out for\\\\s+)?' + name + '\\\\s+\\\\d', 'i');
                 const labels = [...document.querySelectorAll('button[aria-label]')]
                   .map((b) => b.getAttribute('aria-label') || '')
                   .filter((l) => re.test(l));
                 const body = (document.body && document.body.innerText || '');
                 const loading = /Loading Prices/i.test(body);
                 if (labels.some((l) => l.toLowerCase().includes(want))) return true;
                 return !loading && labels.length > 0 &&
                   labels.every((l) => /sold out for/i.test(l));
               }""",
            arg=[month_label(month).split(" ")[0], wanted], timeout=timeout_ms)
    except Exception:
        pass
    return month_ready_state(read_calendar(page), month, want_cash)


def read_mode(page, month: str, want_cash: bool, timeout_ms: int = 45000) -> dict:
    """포인트/현금 모드 판독. 체크박스 상태를 맞추고 그 달의 가격이 그려질 때까지 기다린다."""
    checkbox = page.get_by_role("checkbox", name=re.compile("Use Points", re.I)).first
    try:
        checked = checkbox.is_checked()
    except Exception:
        checked = None
    if checked is not None and checked != (not want_cash):
        checkbox.click(timeout=5000)
        page.wait_for_timeout(800)
    if want_cash:
        set_currency_krw(page)
        page.wait_for_timeout(600)
    wait_month_ready(page, month, want_cash, timeout_ms=timeout_ms)
    return read_calendar(page)


def open_month(page, month: str, where: str, timeout_ms: int = 45000) -> dict:
    """대상 월 탭을 열고 **가격이 실제로 그려질 때까지** 기다린다."""
    data = read_calendar(page)
    tabs = data.get("tabs") or []
    if len(tabs) < 2:
        raise Halt("CALENDAR_TABS_MISSING", f"{where} 월 탭 {len(tabs)}개 — 달력 미로딩(차단·구조 변경 의심)")
    if not select_month_tab(page, month):
        names = [tab.get("label") for tab in tabs][:4]
        raise Halt("MONTH_TAB_NOT_FOUND", f"{where} '{month_label(month)}' 탭 없음(탭 예: {names})")
    state = wait_month_ready(page, month, want_cash=False, timeout_ms=timeout_ms)
    after = read_calendar(page)
    headings = after.get("headings") or []
    if month_label(month) not in headings and month_label(month, short=True) not in headings:
        raise Halt("MONTH_HEADING_MISMATCH", f"{where} 제목 {headings[:3]} ≠ {month_label(month)}")
    if state == "loading":
        raise Halt("CALENDAR_NOT_LOADED", f"{where} {month_label(month)} 가격이 그려지지 않음(대기 초과)")
    return after


def collect_month(hotel: str, month: str, adults: int, cdp: str,
                  timeout_ms: int = 60000, log=None) -> dict:
    """실제 Chrome 으로 한 달을 읽는다. 반환: { days, taxIncluded, currency, observedAt, meta }."""
    from playwright.sync_api import sync_playwright  # 실행 시점에만 필요

    log = log or (lambda message: None)
    code = hotel.upper()
    if not HOTEL_CODE_RE.match(code):
        raise ValueError("INVALID_HOTEL_CODE")
    month = month_from_str(month)

    with sync_playwright() as playwright:
        browser = playwright.chromium.connect_over_cdp(cdp)
        context = browser.contexts[0] if browser.contexts else browser.new_context(
            locale="ko-KR", timezone_id="Asia/Seoul")
        page = context.new_page()
        page.set_default_timeout(timeout_ms)
        try:
            # 1) 호텔 페이지 — 쿠키·Akamai 세션 확보(직행 403 회피, 가이드 2절)
            response = page.goto(HOTEL_URL.format(code=code.lower()), wait_until="domcontentloaded",
                                 timeout=timeout_ms)
            check_blocked(page, response.status if response else None, f"{code} hotel")
            page.wait_for_timeout(1200)
            accept_cookies(page)

            # 2) 월 달력 — stay 문맥이 있는 '오늘+1' 로 연다
            url = build_month_url(code, month, adults)
            response = page.goto(url, wait_until="domcontentloaded", timeout=timeout_ms)
            check_blocked(page, response.status if response else None, f"{code} calendar")
            page.wait_for_selector("[role='tab']", timeout=timeout_ms)
            page.wait_for_timeout(1000)
            open_month(page, month, f"{code} calendar")

            # 3) 포인트 모드 → 현금 모드 (같은 달력에서 토글 2회, 재로드 없음)
            points_data = read_mode(page, month, want_cash=False, timeout_ms=timeout_ms)
            points_rows = [row for row in (parse_day_label(day.get("label"), month)
                                           for day in points_data.get("days") or []) if row]
            cash_data = read_mode(page, month, want_cash=True, timeout_ms=timeout_ms)
            cash_rows = [row for row in (parse_day_label(day.get("label"), month)
                                         for day in cash_data.get("days") or []) if row]

            days = merge_month(month, points_rows, cash_rows,
                               tax_included=bool(cash_data.get("taxIncluded")))

            # 4) 달 전체가 매진이면 경고만 남긴다 — 탭 전환의 자리표시자는 wait_month_ready 가 걸러 낸다.
            if all_sold_out(days):
                log(f"  ALL-SOLD-OUT {code} {month} — 달 전체가 매진으로 판독됨(로딩 종료 확인)")

            if not days:
                raise Halt("CALENDAR_EMPTY", f"{code} {month} 판독된 날짜 0건")

            return {
                "hotelCode": code,
                "month": month,
                "adults": int(adults),
                "days": days,
                "currency": "KRW",
                "taxIncluded": bool(cash_data.get("taxIncluded")),
                "observedAt": iso_now(),
                "meta": {
                    "taxCurrency": cash_data.get("taxCurrency"),
                    "tabs": len(points_data.get("tabs") or []),
                    "pointCells": len(points_data.get("days") or []),
                    "cashCells": len(cash_data.get("days") or []),
                    "standard": sum(1 for day in days if day["rewardType"] == "standard"),
                    "premium": sum(1 for day in days if day["rewardType"] == "premium"),
                    "soldOut": sum(1 for day in days if day["rewardType"] == "sold_out"),
                    "unknown": sum(1 for day in days if day["rewardType"] == "unknown"),
                },
            }
        finally:
            try:
                page.close()
            except Exception:
                pass


# ───────────────────────────────────────────────────────── 오프라인 자기검증
FIXTURES = [
    ("Best price, December 2 through December 3, 80,000 Points per night for 1 night. "
     "Standard Room Reward. Choose room.", {"date": "2026-12-02", "points": 80000,
                                            "rewardType": "standard", "cashKrw": None}),
    ("December 5 through December 6, 274,000 Points per night for 1 night. "
     "Premium Room Rewards. Choose room.", {"date": "2026-12-05", "points": 274000,
                                            "rewardType": "premium", "cashKrw": None}),
    ("Hotel sold out for December 8.", {"date": "2026-12-08", "points": None,
                                        "rewardType": "sold_out", "cashKrw": None}),
    ("December 2 through December 3, ₩574,200 average per night for 1 night. "
     "Honors Discount. Choose room.", {"date": "2026-12-02", "points": None,
                                       "rewardType": "unknown", "cashKrw": 574200}),
    ("Best price, December 13 through December 14, ₩479,864 average per night for 1 night. "
     "Honors Discount Advance Purchase. Choose room.", {"date": "2026-12-13", "points": None,
                                                        "rewardType": "unknown",
                                                        "cashKrw": 479864}),
    # 통화가 KRW 가 아니면 현금가로 저장하지 않는다(오독 방지)
    ("December 9 through December 10, ¥96,991 average per night for 1 night. "
     "Honors Discount. Choose room.", {"date": "2026-12-09", "points": None,
                                       "rewardType": "unknown", "cashKrw": None}),
]


def self_test() -> int:
    fails: list[tuple[str, object, object]] = []
    checks = 0

    def check(name, got, want):
        nonlocal checks
        checks += 1
        if got != want:
            fails.append((name, got, want))
            print(f"  FAIL {name}: got={got!r} want={want!r}")
        else:
            print(f"  ok   {name}")

    for index, (label, want) in enumerate(FIXTURES):
        row = parse_day_label(label, "2026-12") or {}
        for key, value in want.items():
            check(f"fixture{index}.{key}", row.get(key), value)

    # 'December 1.' 은 지난 날짜(disabled) 라벨 — 날짜로는 읽되 병합에서 오늘 이전이 제외된다.
    check("지난 날짜 라벨은 날짜만 읽힌다",
          (parse_day_label("December 1.", "2026-12") or {}).get("date"), "2026-12-01")
    check("지난 날짜는 병합에서 제외",
          merge_month("2026-12", [parse_day_label("December 1.", "2026-12")], [],
                      today="2026-12-02"), [])
    check("빈 라벨은 None", parse_day_label("", "2026-12"), None)
    check("월 이름 약어", parse_day_label("Best price, Jan 2 through Jan 3, 80,000 Points per night "
                                          "for 1 night. Standard Room Reward. Choose room.", "2027-01"),
          {"date": "2027-01-02", "points": 80000, "cashKrw": None,
           "rewardType": "standard"})
    check("해 넘김(12월→1월)", parse_day_label("December 31 through January 1, 298,000 Points per night "
                                              "for 1 night. Premium Room Rewards. Choose room.", "2026-12")
          ["date"], "2026-12-31")
    check("12월 달력의 1월 1일", resolve_date("2026-12", "January", 1), "2027-01-01")
    check("1월 달력의 12월 31일", resolve_date("2027-01", "December", 31), "2026-12-31")

    points_rows = [parse_day_label(FIXTURES[0][0], "2026-12"),
                   parse_day_label(FIXTURES[1][0], "2026-12"),
                   parse_day_label(FIXTURES[2][0], "2026-12")]
    cash_rows = [parse_day_label(FIXTURES[3][0], "2026-12")]
    merged = merge_month("2026-12", points_rows, cash_rows, today="2026-12-01")
    check("병합 건수", len(merged), 3)
    first = merged[0]
    check("병합 포인트", first["points"], 80000)
    check("병합 현금", first["cashKrw"], 574200)
    check("병합 원/P", first["valuePerPoint"], 7.18)
    check("매진 유지", merged[2]["rewardType"], "sold_out")
    check("과거 날짜 제외", merge_month("2026-12", points_rows, cash_rows, today="2026-12-03")[0]["date"],
          "2026-12-05")
    check("다른 달 날짜 제외",
          [row["date"] for row in merge_month("2027-01", points_rows, cash_rows, today="2026-12-01")], [])

    cash_only = merge_month("2026-12", [], cash_rows, today="2026-12-01")
    check("현금만 있는 날도 보존", (len(cash_only), cash_only[0]["points"]), (1, None))

    many_sold_out = [{"rewardType": "sold_out"} for _ in range(31)]
    check("전부 매진 감지", all_sold_out(many_sold_out), True)
    check("일부 매진은 정상", all_sold_out([{"rewardType": "sold_out"}, {"rewardType": "standard"}] + many_sold_out[2:]), False)
    check("짧은 목록은 판단 보류", all_sold_out([{"rewardType": "sold_out"}]), False)

    check("탭 이름", month_tab_names("2027-01"), ("January 2027", "Jan 2027"))
    check("월 일수", (month_days("2026-12"), month_days("2027-02"), month_days("2028-02")), (31, 28, 29))
    url = build_month_url("SELCICI", "2027-01", 2, arrival="2026-12-03")
    check("달력 주소 경로", "/en/book/reservation/flexibledates/" in url, True)
    check("달력 주소 쿼리",
          ("ctyhocn=SELCICI" in url and "arrivalDate=2026-12-03" in url
           and "departureDate=2026-12-04" in url and "room1NumAdults=2" in url
           and "redeemPts=true" in url), True)
    # 2026-12-02 이전 문서의 /flexible-dates/ 는 404 다(실측). 경로가 바뀌면 여기서 잡는다.
    check("flexible-dates(하이픈) 아님", "reservation/flexible-dates/" in url, False)

    if fails:
        print(f"SELFTEST FAILED — {len(fails)}/{checks}건")
        return 1
    print(f"SELFTEST PASSED — {checks}항목(오프라인)")
    return 0


# ───────────────────────────────────────────────────────────────────── CLI
def collect_and_ingest(hotel: str, month: str, adults: int, cdp: str | None,
                       token: str | None, api_base: str | None = None,
                       dry_run: bool = False, timeout_ms: int = 60000,
                       json_out: str | None = None, log=None) -> dict:
    """워커가 부르는 한 건 처리 — (status, reason, report) 형태로 돌려준다."""
    log = log or (lambda message: None)
    try:
        result = collect_month(hotel, month, adults, cdp or "http://127.0.0.1:9223",
                               timeout_ms=timeout_ms, log=log)
    except Halt as exc:
        return {"status": "failed", "reason": f"HALT_{exc.kind}", "detail": exc.detail,
                "blocked": exc.kind.startswith(("HTTP_403", "HTTP_429", "BLOCKED", "CAPTCHA"))}
    except ValueError as exc:
        return {"status": "failed", "reason": str(exc), "detail": None, "blocked": False}

    report = {"status": "ok", "reason": None, "hotelCode": hotel.upper(), "month": month,
              "adults": int(adults), "days": len(result["days"]), "meta": result["meta"],
              "observedAt": result["observedAt"]}
    if json_out:
        path = Path(json_out)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
        report["json_out"] = str(path)

    if dry_run:
        report["dry_run"] = True
        return report

    status, payload = post_ingest(hotel, month, adults, result["days"], token, api_base)
    report["ingest_http"] = status
    report["upserted"] = payload.get("upserted")
    if status != 200 or not payload.get("ok"):
        report.update({"status": "failed", "reason": f"INGEST_HTTP_{status}",
                       "detail": str(payload.get("error") or "")[:200],
                       "blocked": status in (401, 403)})
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="힐튼 월별 달력 수집기(실제 Chrome · 웹큐 1건)")
    parser.add_argument("--self-test", action="store_true", help="브라우저·네트워크 없이 판독 규칙 검증")
    parser.add_argument("--once", action="store_true", help="한 건만 수집")
    parser.add_argument("--hotel-code", default=None)
    parser.add_argument("--month", default=None, help="YYYY-MM")
    parser.add_argument("--adults", type=int, default=2)
    parser.add_argument("--attach", default="http://127.0.0.1:9223", help="Chrome CDP 주소")
    parser.add_argument("--timeout-ms", type=int, default=60000)
    parser.add_argument("--dry-run", action="store_true", help="수집만 하고 업로드하지 않는다")
    parser.add_argument("--json-out", default=None)
    parser.add_argument("--token-file", default=None)
    parser.add_argument("--api-base", default=None)
    args = parser.parse_args(argv)

    if args.self_test:
        return self_test()
    if not args.once or not args.hotel_code or not args.month:
        parser.error("--once --hotel-code SELCICI --month 2027-01 [--adults 2] 형식으로 실행한다")
    token = None if args.dry_run else read_token(args.token_file)
    if not args.dry_run and not token:
        print("STOP: HILTON_INGEST_TOKEN / AIR_INGEST_TOKEN 토큰 파일을 찾지 못했다", file=sys.stderr)
        return 3
    report = collect_and_ingest(args.hotel_code, args.month, args.adults, args.attach, token,
                                args.api_base, args.dry_run, args.timeout_ms, args.json_out,
                                log=lambda message: print(message, flush=True))
    print(json.dumps(report, ensure_ascii=False))
    return 0 if report.get("status") == "ok" else (3 if report.get("blocked") else 1)


if __name__ == "__main__":
    sys.exit(main())
