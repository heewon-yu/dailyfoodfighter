"""Issuer-checked rules. Ranking-list sources are discovery, never benefits evidence."""

SOURCES = [
    ("카드고릴라 TOP100", "https://www.card-gorilla.com/chart/top100"),
    ("뱅크샐러드 인기 카드 TOP10", "https://www.banksalad.com/chart/cards"),
    ("아정당 소비 유형별 추천", "https://www.ajd.co.kr/contents/basic-tip/detail/2026년_신용카드_추천_TOP_총정리_광고x_배달·쇼핑·주유_할인카드_비교-86287"),
]

STANDARD_EXCLUDED = ("rent", "utility", "tax")
WOORI_EXCLUSIONS = "관리비·공과금·세금·4대보험 및 상품권·충전, 무이자할부 등은 제외됩니다. 교통 입력에는 할인 대상 결제만 포함하세요."
CHECKED_ON = "2026-12-08"
VERIFIED = {
    "카드의정석2 SUPER": dict(issuer="우리카드", official="https://m.wooricard.com/ai-data/cardDetail_standard2Super.html",
        fee=30_000, domestic=2, overseas=2, cap=100_000, excluded=STANDARD_EXCLUDED, note=WOORI_EXCLUSIONS),
    "카드의정석2 SOLID": dict(issuer="우리카드", official="https://pc.wooricard.com/dcpc/yh1/bnf/bnf02/prgevnt/H1BNF202S01.do?evntSrno=30005371",
        fee=15_000, domestic=1.2, overseas=1.2, cap=None, excluded=STANDARD_EXCLUDED, note=WOORI_EXCLUSIONS + " 연회비 15,000원인 SOLID 신용 상품 기준이며 일반 카드의정석2(별개 상품)와 다릅니다."),
    "LOCA LIKIT 1.5": dict(issuer="롯데카드", official="https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P15830-A15830",
        fee=10_000, domestic=0.8, overseas=1.5, cap=None, excluded=STANDARD_EXCLUDED + ("transit",),
        note="국내외 겸용 기준. 관리비·공과금·세금·4대보험, 버스·지하철·택시, 상품권·충전, 무이자할부 등은 제외됩니다."),
    "현대카드ZERO Edition3(할인형)": dict(issuer="현대카드", official="https://www.hyundaicard.com/cpc/cr/CPCCR0201_01.hc?cardWcd=ZROE3",
        fee=15_000, domestic=0.8, overseas=0.8, cap=None, excluded=STANDARD_EXCLUDED, new=True, discoveryId=2646,
        note="관리비·공과금·세금·4대보험, 고속버스·도로 통행료, 상품권·충전, 무이자할부 등은 제외됩니다."),
    "zgm.the pay": dict(issuer="NH농협카드", official="https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=90010178&WRS_TUP_C=F10085",
        fee=12_000, domestic=1, overseas=1, cap=None, excluded=STANDARD_EXCLUDED, new=True, discoveryId=2427,
        note="실물카드·기본 할인 기준. 선택 간편결제의 추가 할인은 결제수단을 확인할 수 없어 미반영합니다."),
    "디지로카 London": dict(issuer="롯데카드", official="https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P14718-A14718",
        fee=20_000, domestic=0.7, overseas=0.7, cap=None, excluded=STANDARD_EXCLUDED + ("transit",), new=True, discoveryId=2632,
        note="기본 캐시백 기준. 즉시결제·위클리 자동결제 조건부 추가 캐시백은 미반영합니다."),
    "LOCA LIKIT 2.0": dict(issuer="롯데카드", official="https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P15835-A15835",
        fee=20_000, domestic=1.2, overseas=2, cap=None, excluded=STANDARD_EXCLUDED + ("transit",), new=True, discoveryId=2987,
        note="국내외 겸용 기준. 관리비·공과금·세금·4대보험, 버스·지하철·택시, 상품권·충전, 무이자할부 등은 제외됩니다."),
    "신한카드 Simple Plan+": dict(issuer="신한카드", official="https://www.shinhancard.com/pconts/html/card/apply/credit/1237252_2207.html?empSeq=544",
        fee=50_000, domestic=1.5, overseas=2, cap=None, excluded=STANDARD_EXCLUDED, new=True, discoveryId=2950,
        note="Mastercard 기준. 관리비·세금·공과금, 신차·일부 약국 등 상품설명서 제외 대상 및 조건부 캐시백은 미반영합니다."),
}


# Discovery snapshots are intentionally separate from production recommendation rules.
# Entries need an official issuer record and a representable benefits model before promotion.
GORILLA_SNAPSHOT = "2026-11"
GORILLA_PRODUCT_IDS = (
    13,2885,49,3025,2975,106,2995,2441,2881,2980,2987,2657,666,3015,1909,2711,2759,2330,2676,2663,
    51,2835,2964,39,3090,2609,2886,2986,2950,2559,2632,2706,2930,2969,3027,466,2305,2646,2666,2996,
    3042,2707,2970,2712,2998,2709,2690,2999,2710,2687,2880,2997,2961,2993,2553,2560,2846,2664,2879,2451,
    2593,2779,2967,2544,3079,2428,2915,2898,2662,458,2262,716,2376,2692,2633,2778,2591,2263,3037,2237,
    2786,131,8,2882,2844,2446,2482,2674,2386,2685,2460,2557,2703,2942,2669,2555,2427,718,2902,2851,
)
BANKSALAD_NO_MINIMUM = ("LOCA LIKIT 1.5", "zgm.the pay", "디지로카 London")
AJEONGDANG_EDITORIAL = (
    "KB Easy shopping 티타늄", "신한카드 #PAY", "BC 바로 클리어 플러스", "배민 신한카드 밥 친구",
    "KB Easy ON", "신한카드 Deep Oil", "신한카드 RPM+ Platinum#", "KB 금융포인트리카드",
)

BANKSALAD_BENEFITS_TOP10 = (
    "NH농협 zgm 할인카드", "신한 B.Big(삑)", "KB WE:SH Travel", "우리 카드의정석2 원더라이프",
    "우리 카드의정석2 ROUTINE", "신한 Deep Oil", "신한 Edu Plan+", "IBK K-패스(신용)", "IBK hi 카드", "롯데 LOCA 365",
)

# These conditions cannot be determined from the current broad-category inputs.
REVIEW_ONLY = {
    "신한카드 Deep Oil": (
        "https://www.shinhancard.com/pconts/html/card/apply/credit/1188274_2207.html",
        "선택 주유소·유종, 지정 편의점·카페·택시와 실적 구간에 따라 달라져 자동 순위에서는 제외했습니다.",
    ),
}
