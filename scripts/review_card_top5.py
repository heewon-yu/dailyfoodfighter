"""신용카드 TOP 5 재평가 — 후보 발굴·100점 평가 모델.

입력: 카드고릴라 상품 상세 1,559건(체크 포함) 전수 수집본 `work/card-audit/gorilla-full.json`
      (2026-12-02 수집, 카드고릴라 sitemap-cards.xml 기준)
출력: 유형별 후보 수, 후보 점수표, 현재 TOP 5와의 비교

평가 모델은 docs/CARD_MONTHLY_REVIEW.md의 7개 항목·배점을 그대로 코드로 옮긴 것이다.
확인할 수 없는 값은 추측하지 않고 ‘미확인’으로 두고 중립 점수를 준다.
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
# 카드고릴라 상품 전체 수집본이 있는 작업 폴더. 저장소에는 25MB HTML을 넣지 않는다.
# 수집: sitemap-cards.xml의 /card/detail/{id}를 내려받아 gorilla-full.json으로 파싱.
AUDIT = Path(os.environ.get("CARD_AUDIT_DIR", BASE.parent / "work" / "card-audit"))

TYPE_KEYWORDS = {
    "mileage": ["마일", "스카이패스", "대한항공"],
    "hotel": ["호텔", "숙박", "메리어트", "아코르", "힐튼", "리조트", "호캉스"],
    "travel": ["해외", "환전", "트래블", "직구"],
    "fuel": ["주유", "충전소", "하이패스", "주차"],
    "shopping": ["쇼핑", "백화점", "마트", "온라인몰", "쿠팡", "무신사", "아울렛", "홈플러스"],
    "simple": ["간편결제", "네이버페이", "카카오페이", "토스페이", "삼성페이"],
    "transit": ["교통", "버스", "지하철", "택시", "K-패스", "카페", "커피", "편의점", "구독", "OTT"],
    "premium": [],  # 연회비 기준
    "utility": ["통신", "관리비", "공과금", "전기", "가스", "수도", "인터넷", "보험"],
}

PREMIUM_KEYWORDS = ["라운지", "발렛", "주차", "호텔", "마일", "여행자보험", "바우처", "컨시어지"]


def parse_fee(text: str) -> int:
    if not text:
        return 0
    if "없음" in text and not re.search(r"[\d,]{3,}", text):
        return 0
    nums = [int(x.replace(",", "")) for x in re.findall(r"\[([\d,]+)\]", text)]
    if not nums:
        nums = [int(x.replace(",", "")) for x in re.findall(r"([\d,]{3,})\s*원", text)]
    return min(nums) if nums else 0


def pre_value(text: str) -> int:
    if not text or "없음" in text:
        return 0
    m = re.search(r"(\d+)만원", text)
    return int(m.group(1)) * 10000 if m else 0


def max_rate(card: dict, kws: list[str]) -> float:
    best = 0.0
    for label, text in card["benefits"]:
        blob = f"{label} {text}"
        if kws and not any(k in blob for k in kws):
            continue
        for m in re.finditer(r"(\d+(?:\.\d+)?)\s*%", blob):
            best = max(best, float(m.group(1)))
    return best


def has_cap(card: dict, kws: list[str]) -> int:
    """월 한도가 텍스트로 확인되면 금액, 아니면 -1."""
    best = -1
    for label, text in card["benefits"]:
        blob = f"{label} {text}"
        if kws and not any(k in blob for k in kws):
            continue
        for m in re.finditer(r"(?:월|월간)[^0-9]{0,8}([\d,]+)\s*원", blob):
            best = max(best, int(m.group(1).replace(",", "")))
        for m in re.finditer(r"([\d,]+)\s*원[^。]{0,10}(?:한도|까지)", blob):
            best = max(best, int(m.group(1).replace(",", "")))
    return best


def score(card: dict, kws: list[str], verified: bool, sources: int) -> dict:
    fee = parse_fee(card["feeText"])
    pre = pre_value(card["preMonth"])
    rate = max_rate(card, kws)
    cap = has_cap(card, kws)
    cats = len({b[0] for b in card["benefits"]})

    # 1) 연회비 차감 후 실질 혜택 30 = 혜택 강도 18 + 연회비 부담 12
    if rate >= 10:
        strength = 18
    elif rate >= 7:
        strength = 16
    elif rate >= 5:
        strength = 14
    elif rate >= 3:
        strength = 11
    elif rate >= 2:
        strength = 9
    elif rate >= 1:
        strength = 6
    elif card["benefits"]:
        strength = 4
    else:
        strength = 0
    if cap >= 30000:
        strength = min(18, strength + 3)
    elif cap >= 10000:
        strength = min(18, strength + 2)
    elif cap >= 0:
        strength = max(0, strength - 1)
    if fee == 0:
        fee_pts = 12
    elif fee <= 10000:
        fee_pts = 11
    elif fee <= 20000:
        fee_pts = 9
    elif fee <= 50000:
        fee_pts = 7
    elif fee <= 100000:
        fee_pts = 4
    elif fee <= 250000:
        fee_pts = 2
    else:
        fee_pts = 0

    # 2) 전월실적 충족 용이성 20
    if pre == 0:
        pre_pts = 20
    elif pre <= 200000:
        pre_pts = 17
    elif pre <= 300000:
        pre_pts = 15
    elif pre <= 400000:
        pre_pts = 12
    elif pre <= 500000:
        pre_pts = 9
    elif pre <= 1000000:
        pre_pts = 5
    else:
        pre_pts = 2

    # 3) 실적 포함·제외 조건 15 — 3줄 구조화(검증) 15 / 미확인 7
    perf_pts = 15 if verified else 7

    # 4) 할인·적립률 및 월 한도 15 = 비율 10 + 한도 5
    if rate >= 5:
        rate_pts = 10
    elif rate >= 3:
        rate_pts = 8
    elif rate >= 2:
        rate_pts = 7
    elif rate >= 1:
        rate_pts = 5
    elif card["benefits"]:
        rate_pts = 3
    else:
        rate_pts = 0
    cap_pts = 5 if cap >= 30000 else 4 if cap >= 10000 else 2 if cap >= 0 else 2

    # 5) 사용 편의성·적용 범위 10 — 혜택 카테고리 수
    use_pts = min(10, 2 * cats)

    # 6) 부가 혜택 실용성 5
    bonus = sum(1 for k in PREMIUM_KEYWORDS if any(k in f"{l} {t}" for l, t in card["benefits"]))
    bonus_pts = min(5, bonus)

    # 7) 데이터 검증 신뢰도 5
    trust_pts = 5 if sources >= 3 else 3 if sources == 2 else 1

    total = strength + fee_pts + pre_pts + perf_pts + rate_pts + cap_pts + min(10, use_pts) + bonus_pts + trust_pts
    return {
        "total": total,
        "detail": {
            "benefit": strength + fee_pts,
            "preMonth": pre_pts,
            "perf": perf_pts,
            "rateCap": rate_pts + cap_pts,
            "usability": min(10, use_pts),
            "bonus": bonus_pts,
            "trust": trust_pts,
        },
        "fee": fee,
        "pre": pre,
        "rate": rate,
        "cap": cap,
    }


def relevance(card: dict, t: str) -> bool:
    if t == "premium":
        return parse_fee(card["feeText"]) >= 500000
    kws = TYPE_KEYWORDS[t]
    blob = " ".join(f"{l} {x}" for l, x in card["benefits"]) + " " + card["name"]
    return any(k in blob for k in kws)


def main() -> None:
    rows = json.loads((AUDIT / "gorilla-full.json").read_text(encoding="utf-8"))
    credit = [r for r in rows if r["category"] == "신용" and r["benefits"] and not r["discontinued"]]
    current = json.loads((AUDIT / "current-top5.json").read_text(encoding="utf-8"))
    verified_ids = set(current["verifiedIds"])
    out = {"generatedAt": "2026-12-02", "creditCards": len(credit), "types": {}}
    for t in TYPE_KEYWORDS:
        kws = TYPE_KEYWORDS[t]
        pool = [c for c in credit if relevance(c, t)]
        scored = []
        for c in pool:
            s = score(c, kws, c["id"] in verified_ids, 2 if c["id"] in verified_ids else 1)
            scored.append({"id": c["id"], "name": c["name"], "brand": c["brand"], "preMonth": c["preMonth"],
                           "feeText": c["feeText"], "summary": c["summary"], **s})
        scored.sort(key=lambda x: -x["total"])
        cur = current["types"].get(t, [])
        cur_names = {c["name"] for c in cur}
        out["types"][t] = {
            "candidates": len(pool),
            "top": scored[:15],
            "current": [next((s for s in scored if s["name"] == c["name"]), {"name": c["name"], "total": None, "note": "평가 풀에 없음"}) for c in cur],
            "betterThanWeakest": [s["name"] for s in scored[:15] if s["name"] not in cur_names][:5],
        }
        print(f"\n### {t}  후보 {len(pool)}장")
        for s in scored[:10]:
            print(f"  {s['total']:3d} {s['name'][:34]:36} {s['brand'][:8]:9} {s['preMonth']:10} {s['feeText'][:28]:30} rate={s['rate']}% cap={s['cap']}")
        missing = [c["name"] for c in cur if c["name"] not in {s["name"] for s in scored}]
        print("  현재 TOP5 점수:", [(c['name'][:20], c.get('total')) for c in out['types'][t]['current']])
        if missing:
            print("  현재 TOP5 중 평가풀 밖:", missing)
    (AUDIT / "top5-review.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
