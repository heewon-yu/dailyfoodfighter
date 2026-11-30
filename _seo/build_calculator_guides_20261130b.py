#!/usr/bin/env python3
"""계산기 가이드 2차 보강 — 정적 본문 1,800자 이상 확보용 문단·표 행·FAQ 추가."""
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "_data" / "calculator_guides.yml"

EXTRA = {
    "basic": {
        "paragraphs": [
            "결과를 읽을 때는 자릿수와 반올림을 함께 보세요. 0.1+0.2가 0.30000000000000004처럼 나오는 것은 계산기가 2진 소수로 값을 다루기 때문입니다. 금액 계산에서는 중간값을 그대로 두고 마지막에 원 단위로 반올림하는 편이 오차가 적습니다.",
        ],
        "rows_rate": [
            ["x!", "지원하지 않음", "곱셈으로 직접 계산"],
        ],
        "rows_example": [
            ["2의 10제곱", "2^10", "1,024"],
        ],
        "faqs": [
            {"question": "계산 결과가 0.30000000000004처럼 나오는 이유는 무엇인가요?", "answer": "계산기가 값을 2진 소수로 저장하기 때문입니다. 0.1과 0.2는 2진수로 정확히 표현되지 않아 끝자리에 오차가 남습니다. 금액은 마지막에 반올림해 쓰면 문제되지 않습니다."},
            {"question": "제곱과 루트는 어떻게 입력하나요?", "answer": "제곱은 ^, 제곱근은 sqrt를 씁니다. 2의 10제곱은 2^10=1,024이고 16의 제곱근은 sqrt(16)=4입니다. 지원하지 않는 함수는 지수 표기로 바꿔 입력하세요."},
        ],
    },
    "date": {
        "paragraphs": [
            "음력 기준 행사는 해마다 양력 날짜가 달라집니다. 설날과 추석처럼 음력 날짜가 정해진 명절은 그해의 양력 날짜를 미리 확인해 두는 것이 좋습니다. 변환은 1000년부터 2050년 사이만 지원하므로 그 밖의 연도는 계산되지 않습니다.",
        ],
        "rows_rate": [
            ["음력 명절", "해마다 양력 날짜가 바뀜", "설날·추석은 연도별 확인"],
        ],
        "rows_example": [
            ["2027-01-01", "32일", "33일"],
        ],
    },
    "estate": {
        "paragraphs": [],
        "rows_rate": [],
        "rows_example": [],
    },
    "interest": {
        "paragraphs": [
            "예금과 적금은 만기 수익률(세후)로 환산해 비교해야 합니다. 같은 3.5%라도 1년 예금과 12개월 적금은 이자가 붙는 기간이 달라 총이자가 다릅니다. 금리가 오르는 시기에는 짧은 예금을 굴리는 편이, 내리는 시기에는 긴 예금이 유리합니다.",
        ],
        "rows_rate": [],
        "rows_example": [
            ["만기 수익률 비교", "예금 1년 3.5%", "세후 2.96%"],
        ],
    },
    "salary": {
        "paragraphs": [],
        "rows_rate": [],
        "rows_example": [],
    },
    "time": {
        "paragraphs": [
            "급여 계산에서는 시간을 분으로 바꿔 시급을 곱합니다. 주 15시간 이상 일하면 주휴수당 대상이 되고, 주휴시간은 (주 근무시간÷40)×8시간으로 계산합니다. 시급 12,000원에 주 20시간을 일하면 주휴 4시간이 붙어 주휴수당은 48,000원입니다.",
        ],
        "rows_rate": [
            ["주휴시간", "(주 근무시간÷40)×8", "주 20시간 → 4시간"],
        ],
        "rows_example": [
            ["시급 12,000원, 주 20시간", "주휴 4시간 = 48,000원"],
        ],
    },
    "unit": {
        "paragraphs": [
            "부피 단위도 요리에 따라 다릅니다. 1컵은 계량컵 200mL와 미국식 240mL가 섞여 쓰이고, 1큰술은 15mL, 1작은술은 5mL입니다. 같은 레시피도 어느 컵을 쓰는지에 따라 액체 양이 20% 달라집니다.",
            "넓이와 부피를 계산할 때는 단위를 먼저 통일하세요. 가로 3m, 세로 400cm인 방은 3×4=12㎡입니다. cm를 m로 바꾸지 않고 곱하면 100배 틀린 값이 나옵니다.",
        ],
        "rows_rate": [
            ["1컵", "200mL(계량컵), 240mL(미국식)", "1큰술 15mL"],
        ],
        "rows_example": [
            ["가로 3m, 세로 400cm", "12㎡"],
        ],
    },
    "fx": {
        "paragraphs": [
            "여행 경비는 환율보다 결제 수단이 결과를 더 크게 바꿉니다. 현지 ATM 인출은 건당 수수료와 인출 한도가 붙고, 카드는 국제브랜드 수수료가 붙습니다. 트래블카드는 충전 시점 환율로 금액이 고정되므로 환율이 오르면 이득, 내리면 손해가 됩니다.",
        ],
        "rows_rate": [
            ["ATM 인출", "건당 수수료+환율", "은행별 3,000~5,000원"],
        ],
        "rows_example": [
            ["트래블카드 충전", "500,000원÷1,380원", "362.3달러"],
        ],
    },
    "age": {
        "paragraphs": [
            "만 나이는 생일 당일 0시에 한 살이 늘어납니다. 계약서에 '만 19세 이상'처럼 적힌 경우에는 계약일 기준으로 계산해야 하고, 생일이 며칠 남았는지에 따라 자격이 갈리기도 합니다. 1월 1일에 한 살이 늘어나는 것은 세는 나이뿐입니다.",
        ],
        "rows_rate": [
            ["만 나이 증가 시점", "생일 당일 0시", "날짜로만 계산"],
        ],
        "rows_example": [
            ["2026-12-31", "37세", "38세"],
            ["2028-07-17", "39세", "40세"],
        ],
        "pitfalls": [
            {"title": "연도가 바뀌는 구간", "text": "1월 1일에 세는 나이가 한 살 늘지만 만 나이는 생일이 지나야 늘어납니다. 두 값이 두 살까지 벌어지는 구간이 생깁니다."},
        ],
    },
    "health": {
        "paragraphs": [
            "체중을 줄일 때는 하루 소비 열량에서 300~500kcal를 줄이는 범위가 흔히 권해집니다. 주당 0.5kg보다 빠르게 줄이면 근육 손실이 커질 수 있어 계산기에서도 주당 변화량을 0.5kg 이내로 제한합니다. 목표 체중의 BMI가 18.5 미만이면 감량 기간을 계산하지 않습니다.",
        ],
        "rows_rate": [
            ["감량 속도", "주 0.5kg 이내 권장", "지방 1kg은 약 7,700kcal"],
        ],
        "rows_example": [
            ["주당 0.5kg 감량", "70kg→65kg", "10주"],
        ],
    },
    "hotel": {
        "paragraphs": [
            "포인트 가치는 성수기나 연휴처럼 현금가가 높은 날에 올라갑니다. 반대로 비수기 주중에는 현금가가 낮아 같은 포인트의 가치가 떨어집니다. 다만 성수기에는 필요한 포인트도 함께 오르는 경우가 있어, 숙박 날짜를 바꿀 때는 현금가와 필요 포인트를 같이 확인해야 합니다.",
        ],
        "rows_rate": [
            ["숙박 날짜", "현금가가 높을수록 가치 상승", "성수기·연휴 확인"],
        ],
        "rows_example": [
            ["비수기로 바꾼 경우", "현금가 180,000원, 40,000P", "4.5원/P (매입 단가보다 낮음)"],
        ],
    },
    "miles": {
        "paragraphs": [],
        "rows_rate": [],
        "rows_example": [],
    },
}


def main() -> None:
    data = yaml.safe_load(DATA.read_text(encoding="utf-8"))
    for key, extra in EXTRA.items():
        guide = data[key]
        guide["principle"]["paragraphs"].extend(extra.get("paragraphs", []))
        guide["rates"]["rows"].extend(extra.get("rows_rate", []))
        guide["example"]["rows"].extend(extra.get("rows_example", []))
        if extra.get("pitfalls"):
            guide["pitfalls"]["items"].extend(extra["pitfalls"])
        for faq in extra.get("faqs", []):
            if all(existing["question"] != faq["question"] for existing in guide["faqs"]):
                guide["faqs"].append(faq)

    DATA.write_text(
        yaml.safe_dump(data, allow_unicode=True, sort_keys=False, width=1000, default_flow_style=False),
        encoding="utf-8",
    )

    for key, guide in data.items():
        total = len(guide["intro"]) + len(guide["notice"])
        total += sum(len(x) for x in guide["features"])
        total += sum(len(x) for x in guide["steps"])
        total += sum(len(p) for p in guide["principle"]["paragraphs"])
        total += len(guide["rates"]["heading"]) + len(guide["rates"]["intro"]) + len(guide["rates"]["note"])
        total += sum(len(c) for c in guide["rates"]["columns"]) + sum(len(c) for r in guide["rates"]["rows"] for c in r)
        total += len(guide["example"]["heading"]) + len(guide["example"]["intro"]) + len(guide["example"]["note"])
        total += sum(len(c) for c in guide["example"]["columns"]) + sum(len(c) for r in guide["example"]["rows"] for c in r)
        total += sum(len(i["title"]) + len(i["text"]) for i in guide["pitfalls"]["items"])
        total += sum(len(f["question"]) + len(f["answer"]) for f in guide["faqs"])
        print(f"{key:9s} faqs={len(guide['faqs'])} 본문문자≈{total:,}")


if __name__ == "__main__":
    main()
