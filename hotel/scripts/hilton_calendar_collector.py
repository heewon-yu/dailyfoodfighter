#!/usr/bin/env python3
"""힐튼포숙지도 — 월별 달력 수집기 (실제 Chrome · 웹큐 1건 단위)

`/hotel/` 의 '월별 달력 조회'가 요청한 **호텔 1곳 · 한 달 · 성인 N명** 을 힐튼 공식
`Price Calendar`(Find the Best Price)에서 읽어 `/api/hotel/ingest` 로 D1 에 올린다.
마일지도(대한항공) 수집기와는 사이트·세션·쿨다운 파일·Chrome 프로필이 모두 분리되어 있다.
(2026-12-02 — 웹큐 워커가 마일지도 상태와 무관하게 독립 실행되도록 전환. 이 문단 갱신으로
실행 중인 아이맥 워커도 다음 pull 에서 새 코드로 재시작된다.)

(2026-12-02 포트 분리 v2 — 마일지도 Chrome 이 `9223` 을 쓰므로 힐튼 CDP 기본 포트를
`9224` 로 올렸다. `HILTON_CDP` 환경변수나 `--attach` 를 주면 그 값이 우선한다. 이 문단도
함께 갱신했으므로 기존 아이맥 워커는 `git pull` 직후 mtime 변화를 보고 스스로 재시작한다.)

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
  · `Select currency` 는 native select — KRW 가 있으면 KRW 로 바꿔 읽는다(기존 동작).
    **KRW 가 없는 해외 호텔**은 USD → EUR → JPY → GBP → 페이지 기본 통화 순으로 현금가를 읽고
    실시간 환율(open.er-api.com → frankfurter 폴백, 6시간 파일 캐시)을 곱해 KRW 로 저장한다.
    환율을 받지 못하면 그 달 현금가는 비워 둔다 — 다른 통화 숫자를 원화로 보여 주는 사고 방지.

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
        --hotel-code SELCICI --month 2027-01 --adults 2 --attach http://127.0.0.1:9224 --dry-run
    # 실제 수집·업로드(토큰: HILTON_INGEST_TOKEN 또는 기존 AIR_INGEST_TOKEN 파일)
    python3 hotel/scripts/hilton_calendar_collector.py --once \
        --hotel-code SELCICI --month 2027-01 --adults 2 --attach http://127.0.0.1:9224

  웹큐는 `hilton_queue_worker.py` 가 1건씩 꺼내 이 모듈을 호출한다.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

KST = timezone(timedelta(hours=9))
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]                      # 저장소 루트(dailyfoodfighter)
OUT_DIR = HERE / "data" / "calendar"

API_BASE = os.environ.get("HILTON_API_BASE", "https://dailyfoodfighter.com/api/hotel")
# 힐튼 전용 CDP 포트 — 마일지도 워커/Chrome(9223)과 겹치지 않는 9224 가 기본값이다.
DEFAULT_CDP_PORT = 9224
DEFAULT_CDP = f"http://127.0.0.1:{DEFAULT_CDP_PORT}"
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

# ── 통화·환율 (KRW 미지원 호텔) ────────────────────────────────────────────
# 힐튼 `Select currency` 는 native select 다. 호텔이 KRW 를 지원하지 않으면(해외 호텔 대부분)
# USD → EUR → JPY → GBP → 페이지 기본 통화 순으로 현금가를 읽고 실시간 환율을 곱해 KRW 로 저장한다.
# 환율을 받지 못하면 현금가는 비운다 — 다른 통화 숫자를 원화로 보여 주는 사고(2026-11-28)를 막는다.
CURRENCY_CODES = ("KRW", "USD", "EUR", "JPY", "GBP", "SGD", "AUD", "THB", "AED", "CHF",
                  "CAD", "HKD", "MOP", "TWD", "CNY", "NZD", "MXN", "IDR", "MYR", "PHP", "VND",
                  "INR", "BRL", "SEK", "NOK", "DKK", "PLN", "TRY", "ZAR")
CURRENCY_PRIORITY = ("KRW", "USD", "EUR", "JPY", "GBP")
_CODE_ALTERNATION = "|".join((*CURRENCY_CODES, "KPW"))
CODE_BEFORE_RE = re.compile(r"\b(" + _CODE_ALTERNATION + r")\s*\$?\s*([\d][\d,]*(?:\.\d+)?)")
CODE_AFTER_RE = re.compile(r"([\d][\d,]*(?:\.\d+)?)\s*(" + _CODE_ALTERNATION + r")\b")
SYMBOL_AMOUNT_RE = re.compile(r"([₩$€£¥฿₹₫])\s*([\d][\d,]*(?:\.\d+)?)")
# 기호 하나가 여러 나라 화폐인 경우($·¥) — 확정 근거(선택된 통화 코드)가 있을 때만 정한다.
SYMBOL_CURRENCIES = {
    "$": ("USD", "CAD", "AUD", "HKD", "SGD", "NZD", "TWD", "MXN"),
    "€": ("EUR",), "£": ("GBP",), "¥": ("JPY", "CNY"), "₩": ("KRW",),
    "฿": ("THB",), "₹": ("INR",), "₫": ("VND",),
}
CURRENCY_NAMES = {
    "south korean won": "KRW", "korean won": "KRW", "won": "KRW",
    "us dollar": "USD", "us dollars": "USD", "united states dollar": "USD",
    "united states dollars": "USD", "american dollar": "USD",
    "euro": "EUR", "euros": "EUR",
    "japanese yen": "JPY", "yen": "JPY",
    "british pound": "GBP", "pound sterling": "GBP", "pounds": "GBP",
    "singapore dollar": "SGD", "singapore dollars": "SGD",
    "australian dollar": "AUD", "australian dollars": "AUD",
    "thai baht": "THB", "baht": "THB",
    "uae dirham": "AED", "uae dirhams": "AED", "dirham": "AED",
    "swiss franc": "CHF", "swiss francs": "CHF",
    "canadian dollar": "CAD", "canadian dollars": "CAD",
    "hong kong dollar": "HKD", "hong kong dollars": "HKD",
    "macau pataca": "MOP", "macao pataca": "MOP", "macanese pataca": "MOP",
    "new taiwan dollar": "TWD", "new taiwan dollars": "TWD", "taiwan dollar": "TWD",
    "chinese yuan": "CNY", "yuan": "CNY", "renminbi": "CNY",
    "new zealand dollar": "NZD", "new zealand dollars": "NZD",
    "mexican peso": "MXN", "mexican pesos": "MXN",
    "indonesian rupiah": "IDR", "rupiah": "IDR",
    "malaysian ringgit": "MYR", "ringgit": "MYR",
    "philippine peso": "PHP", "philippine pesos": "PHP",
    "vietnamese dong": "VND", "dong": "VND",
    "indian rupee": "INR", "indian rupees": "INR", "rupee": "INR",
    "brazilian real": "BRL",
}
FX_PRIMARY = "https://open.er-api.com/v6/latest/{code}"
FX_FALLBACK = "https://api.frankfurter.app/latest?from={code}&to=KRW"

# ── 단가 대역 가드(마지막 방어선) ────────────────────────────────────────────
# 2026-12-02 사고: 콘래드 서울(SELCICI) 한 달 현금가가 실제 원화가의 1/9.836 로 저장됐다
# (₩574,200 → 58,378원, 원/P 0.73). 라벨 기호가 ₩ 로 보였기 때문에 통화 대조만으로는 걸러지지
# 않았다. 그래서 **금액·1포인트 가치 대역**을 뒤에 둔다 — 어떤 경로로 단위가 틀어져도 여기서 멈춘다.
#   · 하이엔드 119곳 디렉터리 실측: 1박 최저 145,785원 · 원/P 2.19~13.67
#   · 대역은 그보다 넉넉히 넓게 잡아 정상 데이터를 자르지 않는다(최저가의 절반 · 원/P 1.5).
MIN_NIGHT_KRW = 80_000
MAX_NIGHT_KRW = 20_000_000
MIN_VALUE_PER_POINT = 1.5
MAX_VALUE_PER_POINT = 40.0


def _default_rate_cache() -> Path:
    override = (os.environ.get("HILTON_RATE_CACHE") or "").strip()
    if override:
        return Path(override).expanduser()
    try:
        home = Path.home()
    except (RuntimeError, KeyError):          # HOME 미설정(launchd 등) 대비
        home = Path("/tmp")
    return home / ".cache" / "hilton" / "currency-rates.json"


RATE_CACHE_FILE = _default_rate_cache()
RATE_CACHE_TTL = 6 * 3600                      # 6시간 — 한 달 수집 안에서 1회만 조회한다
_RATE_MEMORY: dict[str, tuple[float, float]] = {}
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


def to_amount(text: str | None):
    """'574,200' · '3,180.50' → float. 숫자가 없으면 None."""
    if text is None:
        return None
    cleaned = re.sub(r"[^\d.]", "", str(text))
    if not cleaned or cleaned.count(".") > 1:
        return None
    try:
        return float(cleaned)
    except ValueError:
        return None


def currency_from_name(text: str | None) -> str | None:
    """'South Korean Won' · 'US dollars' 같은 통화 이름 → 코드."""
    lowered = " ".join(str(text or "").split()).lower()
    if not lowered:
        return None
    # Recognise unsupported KPW explicitly before the broader Korean won alias.
    if re.search(r"\b(?:kpw|north korean won|dprk won)\b", lowered):
        return "KPW"
    if lowered in CURRENCY_NAMES:
        return CURRENCY_NAMES[lowered]
    for name, code in CURRENCY_NAMES.items():
        if len(name) >= 5 and name in lowered:
            return code
    return None


def symbol_currency(symbol: str, preferred: str | None = None) -> str | None:
    """통화 기호 → 코드. `$`·`¥` 처럼 여러 나라가 쓰는 기호는 근거가 있을 때만 정한다."""
    candidates = SYMBOL_CURRENCIES.get(str(symbol or ""), ())
    if not candidates:
        return None
    if len(candidates) == 1:
        return candidates[0]          # ₩ € £ ฿ … — 한 나라 전용 기호
    if preferred and preferred in candidates:
        return preferred             # 선택 통화와 같은 계열의 기호($·¥) → 그 통화
    return None


def label_currency_evidence(label: str) -> tuple[set[str], set[str]]:
    """현금 라벨 1건의 통화 근거 → (코드 집합, 기호 집합). 금액 앞부분만 본다."""
    body = " ".join(str(label or "").split())
    marker = re.search(r"average per night", body, re.I)
    head = body[:marker.start()] if marker else body
    codes: set[str] = set()
    for match in CODE_BEFORE_RE.finditer(head):
        codes.add(match.group(1).upper())
    for match in CODE_AFTER_RE.finditer(head):
        codes.add(match.group(2).upper())
    symbols: set[str] = set()
    for match in SYMBOL_AMOUNT_RE.finditer(head):
        symbols.add(match.group(1))
    return codes, symbols


def label_currency_ok(label: str, currency: str | None) -> bool:
    """라벨 금액이 `currency`(또는 저장 기준 통화 KRW)로 확정되는지.

    통화 근거가 **전혀 없는 숫자**, 그리고 `¥`·`$` 처럼 여러 나라가 쓰는 기호를 선택 통화로
    확정할 수 없는 라벨은 통과시키지 않는다. 이전 구현은 근거가 없으면 조용히 통과시켜
    "통화가 다른 화면을 KRW로 읽는" 문을 열어 두었다(2026-12-02 콘래드 서울 사고).
    """
    expected = str(currency or "").upper()
    if expected not in CURRENCY_CODES:
        return False
    codes, symbols = label_currency_evidence(label)
    if codes:
        return codes <= {expected, "KRW"}
    if not symbols:
        return False
    for symbol in symbols:
        candidates = SYMBOL_CURRENCIES.get(symbol, ())
        if len(candidates) == 1:
            if candidates[0] not in (expected, "KRW"):
                return False
        elif expected not in candidates:
            return False
    return True


def tax_currency_agrees(data: dict, currency: str | None) -> bool:
    """`Prices include all taxes and fees in …` 문구가 선택 통화와 같은지.

    문구가 없으면(현금 모드 화면이 덜 그려짐) 판단하지 않고 True — 라벨 근거가 최종 판정이다.
    """
    expected = str(currency or "").upper()
    if expected not in CURRENCY_CODES:
        return False
    code = currency_from_name(data.get("taxCurrency"))
    if not code:
        return True
    return code in (expected, "KRW")


def parse_cash_amount(text: str, currency: str | None = None):
    """현금 라벨 → (금액, 통화 코드). 통화를 확정할 수 없으면 (금액, None).

    `USD 450` · `450 USD` · `USD450` 코드 표기를 먼저 읽고, 없으면 기호(₩ $ € £ ¥ ฿ …)를 읽는다.
    `$`·`¥` 는 여러 나라 화폐라서 `currency`(화면 select 로 고른 통화)로 판별하고, 판별 근거가
    없으면 통화를 비워 둔다(원화처럼 저장되는 사고 방지).
    'average per night' 뒤 'for 1 night.' 의 숫자를 금액으로 오독하지 않도록 앞부분만 본다.
    """
    body = " ".join(str(text or "").split())
    if not body:
        return None, None
    marker = re.search(r"average per night", body, re.I)
    head = body[:marker.start()] if marker else body
    preferred = str(currency or "").upper() or None

    match = CODE_BEFORE_RE.search(head) or CODE_AFTER_RE.search(head)
    if match:
        first, second = match.group(1), match.group(2)
        code, number = (first, second) if first.isalpha() else (second, first)
        amount = to_amount(number)
        if amount is None:
            return None, None
        return amount, code.upper()

    match = SYMBOL_AMOUNT_RE.search(head)
    if match:
        amount = to_amount(match.group(2))
        if amount is None:
            return None, None
        return amount, symbol_currency(match.group(1), preferred)
    return None, None


def krw_amount(amount, code: str | None, rate: float | None,
               currency: str | None = None):
    """현금 금액 → KRW 정수. 통화·환율이 확정되지 않으면 None(원화로 오독하지 않는다)."""
    if amount is None:
        return None
    code = str(code or "").upper() or None
    if code not in CURRENCY_CODES:
        return None
    if code == "KRW":
        return int(round(float(amount)))
    if not code or not rate or float(rate) <= 0:
        return None
    if currency and code != str(currency).upper():
        return None                      # 화면 통화와 다른 표기 — 환율이 다르므로 버린다
    return int(round(float(amount) * float(rate)))


def parse_day_label(label: str, month: str, currency: str | None = None,
                    rate: float | None = None) -> dict | None:
    """날짜 버튼 aria-label 1건 → { date, points, cashKrw, rewardType }.

    판독 규칙(2026-12-02 실측 문구 그대로)
      · 'Hotel sold out for December 8.'                     → sold_out
      · '…, 80,000 Points per night … Standard Room Reward.'  → standard
      · '…, 274,000 Points per night … Premium Room Rewards.' → premium
      · '…, ₩574,200 average per night …'                     → cashKrw(원화 표기)
      · '…, $420 average per night …' + currency='USD', rate=1350.5
                                                             → cashKrw 567,210 (환산)
    `currency`·`rate` 없이 부르면(기존 동작) ₩/KRW 표기만 현금가로 인정한다.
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
    cash_outer, cash_code = parse_cash_amount(text, currency)
    cash = krw_amount(cash_outer, cash_code, rate, currency=currency)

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


def sanitize_cash(days: list[dict]) -> tuple[list[dict], dict]:
    """단위·통화 오류 방어 — 범위를 벗어난 현금가를 비운다(2026-12-02 콘래드 서울 사고).

    두 단계로 본다.
      1) 달 전체의 **원/P 중앙값**이 1.5 미만이거나 40 초과면 그 달 현금가를 전부 비운다.
         통화 배율 오류는 30일 전부를 같은 비율로 어긋나게 만든다(실측 0.63 원/P ⇒ 전부 폐기).
      2) 남은 날짜 중 1박 80,000원 미만·2,000만 원 초과는 그 날짜만 비운다.
    포인트·숙박권 라벨은 건드리지 않는다(단가만 의심스러운 경우가 많다).
    반환: (days, guard) — guard = {reason, dropped, cleared, medianValuePerPoint}
    """
    guard = {"reason": None, "dropped": 0, "cleared": False, "medianValuePerPoint": None}
    cash_days = [day for day in days if (day.get("cashKrw") or 0) > 0]
    if not cash_days:
        return days, guard

    ratios = sorted(day["cashKrw"] / day["points"] for day in cash_days
                    if (day.get("points") or 0) > 0)
    if ratios:
        middle = len(ratios) // 2
        median = ratios[middle] if len(ratios) % 2 else (ratios[middle - 1] + ratios[middle]) / 2
        guard["medianValuePerPoint"] = round(median, 2)
        if median < MIN_VALUE_PER_POINT or median > MAX_VALUE_PER_POINT:
            guard.update({"reason": "value_per_point_out_of_band", "dropped": len(cash_days),
                          "cleared": True})
            cleared = []
            for day in days:
                if day.get("cashKrw"):
                    day = dict(day, cashKrw=None, valuePerPoint=None)
                cleared.append(day)
            return cleared, guard

    out = []
    for day in days:
        cash = day.get("cashKrw") or 0
        if cash and (cash < MIN_NIGHT_KRW or cash > MAX_NIGHT_KRW):
            guard["dropped"] += 1
            guard["reason"] = guard["reason"] or "cash_out_of_band"
            day = dict(day, cashKrw=None, valuePerPoint=None)
        out.append(day)
    return out, guard


def all_sold_out(days: list[dict]) -> bool:
    """한 달 전 날짜가 매진으로만 채워졌는지 — 화면이 덜 그려진 경우가 많다."""
    if len(days) < 20:
        return False
    return all(day.get("rewardType") == "sold_out" for day in days)


def build_month_url(hotel: str, month: str, adults: int, arrival: str | None = None,
                    display_currency: str | None = None) -> str:
    """달력 주소 — arrival 은 대상 월의 첫 선택 가능일이다.

    `display_currency` 를 주면 `&displayCurrency=XXX` 를 붙인다 — 화면의 `Select currency`
    전환이 반영되지 않을 때 통화를 서버 state(URL)로 확정해 다시 여는 경로다(2026-12-02 실측).
    """
    code = hotel.upper()
    if arrival is None:
        month_start = date(int(month[:4]), int(month[5:7]), 1)
        arrival = max(now_kst().date() + timedelta(days=1), month_start).isoformat()
    departure = (date.fromisoformat(arrival) + timedelta(days=1)).isoformat()
    url = CALENDAR_URL.format(code=code, arrival=arrival, departure=departure, adults=int(adults))
    if display_currency:
        url += "&displayCurrency=" + str(display_currency).upper()
    return url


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
        quota_detail = " ".join(str(payload.get(k) or "") for k in ("error", "detail", "message")) if isinstance(payload,dict) else ""
        if re.search(r"d1_daily_(quota|read_limit|write_limit)|daily row (read|write) limit", quota_detail, re.I):
            return status, payload
        if attempt < retries:
            import time as _time
            _time.sleep((2, 4)[min(attempt, 1)])
    return status, payload


def post_ingest(hotel: str, month: str, adults: int, days: list[dict],
                token: str | None, api_base: str | None = None, observed_at: str | None = None) -> tuple[int, dict]:
    """수집한 날짜 배열을 D1 로 올린다. 서버가 과거 날짜·범위를 다시 검사한다."""
    body = {"hotelCode": hotel.upper(), "month": month, "adults": int(adults),
            "days": days, "source": "HILTON_CDP", "observedAt": observed_at or iso_now()}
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


def currency_selects(page) -> list[dict]:
    """화면의 통화 select 만 고른다(객실·인원 select 와 섞이지 않게)."""
    try:
        selects = page.evaluate(CURRENCY_JS)
    except Exception:
        selects = []
    return [item for item in selects or [] if is_currency_select(item)]


def is_currency_select(item: dict) -> bool:
    label = str(item.get("label") or "").lower()
    if "currency" in label or "통화" in label:
        return True
    codes = [option_currency_code(option.get("value"), option.get("label"))
             for option in item.get("options") or []]
    return sum(1 for code in codes if code) >= 3


def option_currency_code(value, label) -> str | None:
    """select option → 통화 코드. value 가 코드면 그대로, 아니면 label 에서 찾는다."""
    text = str(value or "").strip().upper()
    if text == "KPW" or currency_from_name(label) == "KPW":
        return None
    if text in CURRENCY_CODES:
        return text
    for token in re.findall(r"\b[A-Z]{3}\b", str(label or "").upper()):
        if token in CURRENCY_CODES:
            return token
    return currency_from_name(label)


def pick_currency(options, priority=CURRENCY_PRIORITY, default=None):
    """통화 목록에서 고를 코드 — KRW → USD → EUR → JPY → GBP → 페이지 기본 통화.

    반환: (코드, select option value). 맞는 것이 없으면 (None, None).
    """
    by_code: dict[str, object] = {}
    for option in options or []:
        code = option_currency_code(option.get("value"), option.get("label"))
        if code and code not in by_code:
            by_code[code] = option.get("value")
    for code in priority:
        if code in by_code:
            return code, by_code[code]
    current = option_currency_code(default, "")
    if current and current in by_code:
        return current, by_code[current]
    return None, None


def set_select_value(page, label: str, value) -> bool:
    try:
        return bool(page.evaluate(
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
            [label or "", value],
        ))
    except Exception:
        return False


def choose_cash_currency(page, log=None) -> str | None:
    """현금 판독 통화를 정하고 화면 `Select currency` 를 그 통화로 맞춘다.

    KRW 가 있으면 KRW(기존 동작), 없으면 USD → EUR → JPY → GBP → 페이지 기본 통화.
    반환: 맞춘 통화 코드. 고를 수 없으면 None(₩/KRW 표기만 저장하는 기존 규칙으로 돌아간다).
    """
    log = log or (lambda message: None)
    for item in currency_selects(page):
        code, value = pick_currency(item.get("options") or [], default=item.get("value"))
        if not code:
            continue
        if str(item.get("value")) == str(value):
            return code
        if not set_select_value(page, item.get("label") or "", value):
            continue
        page.wait_for_timeout(1200)
        log(f"  currency → {code}")
        return code
    return None


def detect_cash_currency(data: dict) -> str | None:
    """select 를 못 읽었을 때 화면 문구로 현금 통화를 추정한다 — 근거가 없으면 None.

    "Prices include all taxes and fees in US dollars." 의 통화 이름을 먼저 보고, 없으면
    현금 라벨의 명시적 코드(USD 450 · €380)를 본다. `$` 만 있는 화면은 확정하지 않는다.
    """
    from_name = currency_from_name(data.get("taxCurrency"))
    if from_name:
        return from_name if from_name in CURRENCY_CODES else None
    codes = set()
    for day in data.get("days") or []:
        label = str(day.get("label") or "")
        if "average per night" not in label.lower():
            continue
        amount, code = parse_cash_amount(label, None)
        if amount is not None and code:
            codes.add(code)
    return next(iter(codes)) if len(codes) == 1 and codes <= set(CURRENCY_CODES) else None


# ───────────────────────────────────────────────────────── 환율(네트워크·캐시)
def cached_rate(currency: str, path: Path | None = None,
                ttl: int = RATE_CACHE_TTL, now: float | None = None) -> float | None:
    """메모리 → 파일 순서로 최근 환율을 꺼낸다(ttl 초과면 버린다)."""
    code = str(currency or "").upper()
    now = time.time() if now is None else now
    entry = _RATE_MEMORY.get(code)
    if entry and 0 < now - entry[1] <= ttl and entry[0] > 0:
        return entry[0]
    target = Path(path or RATE_CACHE_FILE)
    try:
        payload = json.loads(target.read_text(encoding="utf-8"))
        item = (payload.get("rates") or {}).get(code) or {}
        rate = float(item.get("rate") or 0)
        fetched = float(item.get("fetchedAt") or 0)
    except (OSError, ValueError, TypeError):
        return None
    if rate > 0 and 0 < now - fetched <= ttl:
        _RATE_MEMORY[code] = (rate, fetched)
        return rate
    return None


def store_rate(currency: str, rate: float, path: Path | None = None,
               now: float | None = None) -> None:
    """환율 1건을 메모리·파일에 남긴다(파일 실패는 무시 — 수집을 막지 않는다)."""
    code = str(currency or "").upper()
    now = time.time() if now is None else now
    if not code or not rate or rate <= 0:
        return
    _RATE_MEMORY[code] = (float(rate), now)
    target = Path(path or RATE_CACHE_FILE)
    try:
        payload = json.loads(target.read_text(encoding="utf-8")) if target.is_file() else {}
    except (OSError, ValueError):
        payload = {}
    if not isinstance(payload, dict):
        payload = {}
    rates = payload.get("rates")
    if not isinstance(rates, dict):
        rates = {}
    rates[code] = {"rate": round(float(rate), 6), "fetchedAt": now}
    payload = {"updatedAt": iso_now(), "rates": rates}
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
    except OSError:
        pass


def _positive_rate(value) -> float | None:
    try:
        rate = float(value)
    except (TypeError, ValueError):
        return None
    return rate if 0 < rate < 1_000_000 else None


def fetch_krw_rate(currency: str, timeout: int = 15, log=None,
                   cache_path: Path | None = None,
                   ttl: int = RATE_CACHE_TTL) -> float | None:
    """1 {currency} = ? KRW 실시간 환율. 캐시(6시간) → open.er-api → frankfurter 순서.

    모두 실패하면 None — 그 달 현금가를 비워 원화 오독을 막는다.
    """
    code = str(currency or "").upper()
    log = log or (lambda message: None)
    if not code:
        return None
    if code == "KRW":
        return 1.0
    cached = cached_rate(code, cache_path, ttl=ttl)
    if cached:
        return cached

    rate = None
    status, payload = http_json(FX_PRIMARY.format(code=code), timeout=timeout, retries=0)
    if status == 200 and isinstance(payload, dict) \
            and str(payload.get("base_code") or code).upper() == code:
        rate = _positive_rate((payload.get("rates") or {}).get("KRW"))
    if rate is None:
        status, payload = http_json(FX_FALLBACK.format(code=code), timeout=timeout, retries=0)
        if status == 200 and isinstance(payload, dict):
            rate = _positive_rate((payload.get("rates") or {}).get("KRW"))
    if rate is None:
        log(f"  FX-FAIL {code}→KRW — 이번 달 현금가는 저장하지 않는다")
        return None
    store_rate(code, rate, cache_path)
    log(f"  FX {code}→KRW = {rate:.4f}")
    return rate


def read_calendar(page) -> dict:
    return page.evaluate(READ_JS)


def read_calendar_safe(page) -> dict:
    """`read_calendar` 의 방어판 — 페이지나 mock 이 dict 가 아닌 값을 주면 빈 dict."""
    try:
        data = read_calendar(page)
    except Exception:                             # noqa: BLE001 — 재판독 실패는 수집을 막지 않는다
        return {}
    return dict(data) if isinstance(data, dict) else {}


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


def read_mode(page, month: str, want_cash: bool, timeout_ms: int = 45000,
              log=None) -> dict:
    """포인트/현금 모드 판독. 체크박스 상태를 맞추고 그 달의 가격이 그려질 때까지 기다린다.

    현금 모드에서는 통화도 함께 맞춘다 — KRW → USD → EUR → JPY → GBP → 페이지 기본.
    통화를 바꾼 경우 **라벨이 새 통화로 다시 그려질 때까지** 기다린다(이전 통화 숫자 오독 방지).
    결과 dict 에 `cashCurrency`(맞춘 통화 코드)를 넣어 돌려준다.
    """
    checkbox = page.get_by_role("checkbox", name=re.compile("Use Points", re.I)).first
    try:
        checked = checkbox.is_checked()
    except Exception:
        checked = None
    if checked is not None and checked != (not want_cash):
        checkbox.click(timeout=5000)
        page.wait_for_timeout(800)
    currency = None
    if want_cash:
        currency = choose_cash_currency(page, log=log)
        page.wait_for_timeout(600)
    wait_month_ready(page, month, want_cash, timeout_ms=timeout_ms)
    if want_cash and currency:
        # 라벨이 그려진 뒤에도 이전 통화가 남아 있을 수 있다 — 새 통화 라벨을 기다린다.
        state = wait_cash_currency(page, month, currency)
        if state == "timeout":
            (log or (lambda message: None))(
                f"  CURRENCY-SLOW {currency} — 새 통화 라벨이 6초 안에 안 나와 그대로 판독")
    data = dict(read_calendar(page) or {})
    if want_cash:
        data["cashCurrency"] = currency
    return data


def cash_labels(data: dict, month: str) -> list[str]:
    """대상 월의 현금 라벨('average per night')만."""
    return [label for label in month_cell_labels(data, month)
            if "average per night" in label.lower()]


def labels_match_currency(labels: list[str], currency: str | None) -> bool:
    """현금 라벨이 모두 그 통화(또는 원화 표기)로 읽히는지 — 근거가 약한 라벨도 통과시키지 않는다.

    금액이 있는 라벨마다 `label_currency_ok` 를 적용한다(통화 코드·기호 중 하나는 있어야 한다).
    통화를 확정할 수 없는 라벨이 하나라도 섞이면 False.
    """
    if not labels:
        return False
    checked = 0
    for label in labels:
        amount, _code = parse_cash_amount(label, currency)
        if amount is None:
            continue
        if not label_currency_ok(label, currency):
            return False
        checked += 1
    return checked > 0


def wait_cash_currency(page, month: str, currency: str,
                       timeout_ms: int = 6000, step_ms: int = 600) -> str:
    """통화 전환 뒤 라벨이 새 통화로 다시 그려졌는지 확인한다.

    반환: 'match'(새 통화) · 'soldout'(대상 월 전부 매진) · 'timeout'
    전환 직후에는 이전 통화 라벨이 남아 있다 — 특히 `$` 를 쓰는 나라(CAD·SGD…) 사이에서는
    금액이 비슷해 환율만 틀리는 식으로 오독될 수 있어 새 라벨을 기다린다.
    """
    deadline = time.time() + max(timeout_ms, 0) / 1000
    while True:
        data = read_calendar(page) or {}
        labels = cash_labels(data, month)
        if labels and labels_match_currency(labels, currency):
            return "match"
        month_labels = month_cell_labels(data, month)
        if month_labels and all(re.search(r"sold out", label, re.I) for label in month_labels):
            return "soldout"
        if time.time() >= deadline:
            return "timeout"
        page.wait_for_timeout(step_ms)


def parse_cash_rows(data: dict, month: str, currency: str | None = None,
                    rate: float | None = None) -> list[dict]:
    """현금 판독 결과의 날짜 라벨들 → 행 목록(통화·환율이 확정된 것만 현금가가 생긴다)."""
    rows = []
    for day in data.get("days") or []:
        row = parse_day_label(day.get("label"), month, currency=currency, rate=rate)
        if row:
            rows.append(row)
    return rows


def reload_with_currency(page, hotel: str, month: str, adults: int, currency: str,
                         timeout_ms: int = 60000, log=None) -> dict | None:
    """통화 표기가 어긋났을 때 `displayCurrency` 로 달력을 한 번 다시 연다.

    `Select currency` 의 change 이벤트가 사이트 state 에 반영되지 않으면 선택값만 바뀐 채
    금액이 이전 통화로 남을 수 있다(2026-12-02 콘래드 서울 사고의 유력 경로). URL 파라미터는
    서버 state 라서 그 경우에도 통화가 확정된다. 실패하면 None(원래 판독을 그대로 쓴다).
    """
    log = log or (lambda message: None)
    code = hotel.upper()
    target = str(currency or "").upper()
    if not target:
        return None
    url = build_month_url(code, month, adults, display_currency=target)
    log(f"  CURRENCY-RELOAD {target} — displayCurrency 로 달력 재로드")
    try:
        page.goto(url, wait_until="domcontentloaded", timeout=timeout_ms)
        page.wait_for_selector("[role='tab']", timeout=timeout_ms)
        page.wait_for_timeout(900)
        open_month(page, month, f"{code} calendar(reload)", timeout_ms=timeout_ms)
        data = read_mode(page, month, want_cash=True, timeout_ms=timeout_ms, log=log)
        return dict(data or {})
    except Halt as exc:
        log(f"  CURRENCY-RELOAD 실패 — {exc.kind}")
        return None
    except Exception as exc:                     # noqa: BLE001 — 재로드 실패는 수집을 막지 않는다
        log(f"  CURRENCY-RELOAD 실패 — {type(exc).__name__}")
        return None


def cash_currency_verified(data: dict, month: str, currency: str | None) -> bool:
    """선택 통화·세금 문구·라벨 기호가 한 방향인지 — 셋 중 하나라도 어긋나면 False."""
    if not currency:
        return False
    labels = cash_labels(data, month)
    return labels_match_currency(labels, currency) and tax_currency_agrees(data, currency)


def read_cash_month(page, month: str, timeout_ms: int = 60000, log=None,
                    hotel: str | None = None, adults: int = 2, recover: bool = True) -> dict:
    """현금 모드 한 달 판독 — 통화 결정 → 검증 → (비KRW면) 환율 1회 → 라벨 파싱.

    검증(`cash_currency_verified`)은 ①`Select currency` 선택값 ②`Prices include … in …` 문구
    ③ 라벨의 통화 기호/코드 셋을 동시에 본다. 하나라도 어긋난 상태로 금액을 저장하면
    2026-12-02 처럼 다른 통화 금액이 원화로 들어간다 — 그래서 검증에 실패하면
    `displayCurrency` URL 로 **한 번 다시 열어** 보고, 그래도 어긋나면 그 달 현금가를 비운다.

    반환: { data, currency, rate, rows, guard, verified }.
    """
    log = log or (lambda message: None)
    data = read_mode(page, month, want_cash=True, timeout_ms=timeout_ms, log=log)
    currency = str(data.get("cashCurrency") or "").upper() or detect_cash_currency(data)
    verified = cash_currency_verified(data, month, currency)

    if not verified:
        # 통화 전환 반영이 늦은 경우가 대부분 — 2.5초 뒤 한 번만 다시 읽는다.
        page.wait_for_timeout(2500)
        retry = read_calendar_safe(page)
        if retry.get("days"):
            if currency:
                retry["cashCurrency"] = currency
            data = retry
            currency = str(data.get("cashCurrency") or "").upper() or detect_cash_currency(data)
            verified = cash_currency_verified(data, month, currency)

    if not verified and recover and hotel:
        reloaded = reload_with_currency(page, hotel, month, adults, currency or "KRW",
                                       timeout_ms=timeout_ms, log=log)
        if reloaded:
            data = reloaded
            currency = (str(data.get("cashCurrency") or "").upper()
                        or detect_cash_currency(data) or currency)
            verified = cash_currency_verified(data, month, currency)

    guard = None
    if not verified:
        guard = "cash_currency_unverified"
        log(f"  CURRENCY-GUARD {currency or '-'} — 선택 통화·세금 문구·라벨이 일치하지 않는다 · 현금가 비움")

    rate = None
    if verified:
        rate = 1.0 if currency == "KRW" else fetch_krw_rate(currency, log=log)
    rows = parse_cash_rows(data, month, currency=currency if verified else None,
                          rate=rate if verified else None)
    if not verified:
        rows = [dict(row, cashKrw=None) for row in rows]
    elif currency and rate and not any(row.get("cashKrw") for row in rows):
        # 라벨 통화는 맞는데 금액을 읽지 못한 경우 — 통화 전환 반영이 늦었을 수 있다.
        page.wait_for_timeout(2500)
        data = read_calendar_safe(page)
        data["cashCurrency"] = currency
        rows = parse_cash_rows(data, month, currency=currency, rate=rate)
        if not any(row.get("cashKrw") for row in rows):
            verified = False
            guard = "cash_labels_unreadable"
            log("  CASH-GUARD 라벨 금액을 읽지 못함 — 현금가 비움")
    if currency and currency != "KRW" and not rate and verified:
        guard = guard or "fx_unavailable"
        log(f"  cash {currency}: 환율 없음 — 현금가를 비운다")
    return {"data": data, "currency": currency, "rate": rate, "rows": rows,
            "guard": guard, "verified": verified}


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
            cash = read_cash_month(page, month, timeout_ms=timeout_ms, log=log,
                                  hotel=code, adults=adults)
            cash_data, cash_rows = cash["data"], cash["rows"]

            days = merge_month(month, points_rows, cash_rows,
                               tax_included=bool(cash_data.get("taxIncluded")))
            # 단위·통화 오류 마지막 방어선 — 범위를 벗어난 현금가는 저장하지 않는다.
            days, cash_guard = sanitize_cash(days)
            if cash_guard["dropped"]:
                log(f"  CASH-GUARD {cash_guard['reason']} — {cash_guard['dropped']}일 현금가 버림"
                    f" (원/P 중앙값 {cash_guard['medianValuePerPoint']})")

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
                    "cashCurrency": cash["currency"],
                    "fxRate": cash["rate"],
                    "cashVerified": bool(cash.get("verified")),
                    "cashGuard": cash.get("guard") or cash_guard["reason"],
                    "cashDropped": cash_guard["dropped"],
                    "medianValuePerPoint": cash_guard["medianValuePerPoint"],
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

    # ── 통화 선택·환산 (KRW 미지원 해외 호텔) ──
    usd_label = ("December 2 through December 3, $420 average per night for 1 night. "
                 "Honors Discount. Choose room.")
    eur_label = ("December 2 through December 3, €380 average per night for 1 night. "
                 "Honors Discount. Choose room.")
    code_label = ("December 2 through December 3, USD 450 average per night for 1 night. "
                  "Honors Discount. Choose room.")
    check("USD $ 환산", (parse_day_label(usd_label, "2026-12", currency="USD",
                                          rate=1350.5) or {}).get("cashKrw"), 567210)
    check("USD 코드 표기 환산", (parse_day_label(code_label, "2026-12", currency="USD",
                                                    rate=1350) or {}).get("cashKrw"), 607500)
    check("EUR € 환산", (parse_day_label(eur_label, "2026-12", currency="EUR",
                                          rate=1500) or {}).get("cashKrw"), 570000)
    check("JPY ¥ 환산", (parse_day_label(FIXTURES[5][0], "2026-12", currency="JPY",
                                          rate=9.53) or {}).get("cashKrw"), 924324)
    check("통화 불일치(€를 USD로) 버림", (parse_day_label(eur_label, "2026-12", currency="USD",
                                                       rate=1350.5) or {}).get("cashKrw"), None)
    check("환율 없으면 현금 비움", (parse_day_label(usd_label, "2026-12", currency="USD") or {})
          .get("cashKrw"), None)
    check("USD 화면의 ₩ 표기는 그대로", (parse_day_label(FIXTURES[3][0], "2026-12", currency="USD",
                                                      rate=1350) or {}).get("cashKrw"), 574200)
    check("모호한 $ 기본값은 통화 없음", parse_cash_amount("$420 average per night"), (420.0, None))
    check("모호한 $ 는 선택 통화로 판별", parse_cash_amount("$420 average per night", "CAD"),
          (420.0, "CAD"))
    check("금액 뒤 코드(450 USD)", parse_cash_amount("450 USD average per night"), (450.0, "USD"))

    convert_points = [parse_day_label(FIXTURES[0][0], "2026-12")]
    convert_cash = [parse_day_label(usd_label, "2026-12", currency="USD", rate=1350.5)]
    converted = merge_month("2026-12", convert_points, convert_cash, today="2026-12-01")
    check("환산 현금 병합", converted[0]["cashKrw"], 567210)
    check("환산 원/P", converted[0]["valuePerPoint"], 7.09)

    krw_first = [{"value": "USD", "label": "US Dollar (USD)"},
                 {"value": "KRW", "label": "South Korean Won (KRW)"}]
    only_usd = [{"value": "USD", "label": "US Dollar (USD)"},
                {"value": "SGD", "label": "Singapore Dollar (SGD)"}]
    only_eur = [{"value": "EUR", "label": "Euro (EUR)"}, {"value": "JPY", "label": "Japanese Yen (JPY)"}]
    only_page = [{"value": "SGD", "label": "SGD - Singapore Dollar"},
                 {"value": "THB", "label": "THB - Thai Baht"}]
    check("통화 우선순위 — KRW", pick_currency(krw_first), ("KRW", "KRW"))
    check("통화 우선순위 — USD", pick_currency(only_usd), ("USD", "USD"))
    check("통화 우선순위 — EUR", pick_currency(only_eur), ("EUR", "EUR"))
    check("통화 우선순위 — 페이지 기본", pick_currency(only_page, default="THB"), ("THB", "THB"))
    check("통화 목록이 비면 없음", pick_currency([]), (None, None))
    check("통화 이름 → 코드", (currency_from_name("South Korean Won"),
                          currency_from_name("US dollars"),
                          currency_from_name("gibberish")), ("KRW", "USD", None))
    check("세금 문구로 통화 추정", detect_cash_currency({"taxCurrency": "US dollars"}), "USD")
    check("€ 라벨로 통화 추정",
          detect_cash_currency({"days": [{"label": eur_label}]}), "EUR")
    check("CAD 코드 라벨로 통화 추정",
          detect_cash_currency({"days": [{"label": ("December 2 through December 3, CAD 380 "
                                                    "average per night for 1 night. Choose room.")}]}),
          "CAD")
    check("$ 만 있으면 통화 확정 안 함", detect_cash_currency({"days": [{"label": usd_label}]}), None)
    check("KRW 라벨로 통화 추정",
          detect_cash_currency({"days": [{"label": FIXTURES[3][0]}]}), "KRW")
    thb_label = ("December 2 through December 3, ฿14,800 average per night for 1 night. "
                 "Honors Discount. Choose room.")
    check("라벨 통화 일치($·USD)", labels_match_currency([usd_label], "USD"), True)
    check("라벨 통화 불일치(฿·USD)", labels_match_currency([thb_label], "USD"), False)
    check("라벨 통화 일치(₩·USD)", labels_match_currency([FIXTURES[3][0]], "USD"), True)
    check("KRW 환율은 1.0", fetch_krw_rate("KRW"), 1.0)

    # ── 통화 근거·단가 대역 가드 (2026-12-02 콘래드 서울 사고) ──
    bare_label = "December 2 through December 3, 58,378 average per night for 1 night. Choose room."
    check("¥ 라벨은 KRW 근거가 아니다", label_currency_ok(FIXTURES[5][0], "KRW"), False)
    check("₩ 라벨은 KRW 근거", label_currency_ok(FIXTURES[3][0], "KRW"), True)
    check("₩ 라벨은 USD 선택에서도 인정", label_currency_ok(FIXTURES[3][0], "USD"), True)
    check("¥ 라벨은 JPY 근거", label_currency_ok(FIXTURES[5][0], "JPY"), True)
    check("통화 근거 없는 숫자는 불인정", label_currency_ok(bare_label, "KRW"), False)
    check("¥·KRW 라벨은 대기 대상", labels_match_currency([FIXTURES[5][0]], "KRW"), False)
    check("금액 없는 라벨만 있으면 불인정", labels_match_currency(["Hotel sold out for December 8."], "KRW"), False)
    check("세금 문구 불일치(JPY·KRW)", tax_currency_agrees({"taxCurrency": "Japanese Yen"}, "KRW"), False)
    check("세금 문구 일치(원화)", tax_currency_agrees({"taxCurrency": "South Korean Won"}, "KRW"), True)
    check("세금 문구 없으면 라벨로 판단", tax_currency_agrees({}, "KRW"), True)

    # 사고 재현 — 30일 전체가 실제 원화가의 1/9.836 (원/P 0.6~0.9) → 현금 전부 폐기
    incident = [{"date": f"2026-12-{day:02d}", "points": 80000 + 1000 * index,
                 "cashKrw": int(round(krw / 9.8359)), "rewardType": "standard"}
                for index, (day, krw) in enumerate(
                    ((2, 574200), (3, 554400), (4, 742500), (5, 935550), (6, 594000)))]
    for row in incident:
        row["valuePerPoint"] = round(row["cashKrw"] / row["points"], 2)
    cleaned, guard = sanitize_cash(incident)
    check("사고 재현 — 원/P 대역으로 현금 전부 폐기",
          (guard["reason"], guard["dropped"], all(row["cashKrw"] is None for row in cleaned)),
          ("value_per_point_out_of_band", 5, True))
    check("사고 재현 — 포인트는 남긴다", [row["points"] for row in cleaned],
          [row["points"] for row in incident])

    healthy = [{"date": "2026-12-02", "points": 80000, "cashKrw": 574200, "valuePerPoint": 7.18},
               {"date": "2026-12-05", "points": 277000, "cashKrw": 935550, "valuePerPoint": 3.38}]
    kept, healthy_guard = sanitize_cash(healthy)
    check("정상 원화가는 그대로", (kept[0]["cashKrw"], kept[1]["cashKrw"], healthy_guard["dropped"]),
          (574200, 935550, 0))
    check("정상 원/P 중앙값 기록", healthy_guard["medianValuePerPoint"], 5.28)

    mixed = [{"date": "2026-12-02", "points": 80000, "cashKrw": 574200, "valuePerPoint": 7.18},
             {"date": "2026-12-03", "points": 80000, "cashKrw": 58378, "valuePerPoint": 0.73}]
    cleaned_mixed, mixed_guard = sanitize_cash(mixed)
    check("한 날만 범위 밖이면 그 날만 비움",
          (mixed_guard["dropped"], cleaned_mixed[0]["cashKrw"], cleaned_mixed[1]["cashKrw"],
           mixed_guard["medianValuePerPoint"]), (1, 574200, None, 3.95))
    check("달 전체 매진(현금 없음)은 가드 통과", sanitize_cash([{"date": "2026-12-08", "points": None,
                                                          "cashKrw": None,
                                                          "rewardType": "sold_out"}])[1]["dropped"], 0)
    check("displayCurrency 달력 주소", "displayCurrency=KRW" in
          build_month_url("SELCICI", "2026-12", 2, arrival="2026-12-03", display_currency="KRW"),
          True)
    check("표시 통화 없으면 쿼리 그대로", "displayCurrency" in
          build_month_url("SELCICI", "2026-12", 2, arrival="2026-12-03"), False)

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
        result = collect_month(hotel, month, adults, cdp or DEFAULT_CDP,
                               timeout_ms=timeout_ms, log=log)
    except Halt as exc:
        return {"status": "failed", "reason": f"HALT_{exc.kind}", "detail": exc.detail,
                "blocked": exc.kind.startswith(("HTTP_403", "HTTP_429", "BLOCKED", "CAPTCHA"))}
    except ValueError as exc:
        return {"status": "failed", "reason": str(exc), "detail": None, "blocked": False}
    except Exception as exc:  # Playwright navigation/selector errors must not kill the queue worker.
        return {"status": "failed", "reason": f"COLLECT_{type(exc).__name__}",
                "detail": str(exc)[:500], "blocked": False}

    report = {"status": "ok", "reason": None, "hotelCode": hotel.upper(), "month": month,
              "adults": int(adults), "days": len(result["days"]), "meta": result["meta"],
              "observedAt": result["observedAt"]}
    if json_out:
        path = Path(json_out)
        path.parent.mkdir(parents=True, exist_ok=True)
        from hotel_locations_common import atomic_write_json
        atomic_write_json(path, result, indent=1)
        report["json_out"] = str(path)

    if dry_run:
        report["dry_run"] = True
        return report

    status, payload = post_ingest(hotel, month, adults, result["days"], token, api_base, observed_at=result["observedAt"])
    report["ingest_http"] = status
    report["upserted"] = payload.get("upserted")
    if status != 200 or not payload.get("ok"):
        report.update({"status": "failed", "reason": f"INGEST_HTTP_{status}",
                       "detail": " ".join(str(payload.get(k) or "") for k in ("error", "detail", "message"))[:500],
                       "blocked": status in (401, 403)})
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="힐튼 월별 달력 수집기(실제 Chrome · 웹큐 1건)")
    parser.add_argument("--self-test", action="store_true", help="브라우저·네트워크 없이 판독 규칙 검증")
    parser.add_argument("--once", action="store_true", help="한 건만 수집")
    parser.add_argument("--hotel-code", default=None)
    parser.add_argument("--month", default=None, help="YYYY-MM")
    parser.add_argument("--adults", type=int, default=2)
    parser.add_argument("--attach", default=DEFAULT_CDP, help="Chrome CDP 주소(기본 9224)")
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
