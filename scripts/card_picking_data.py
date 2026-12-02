"""피킹률 계산기용 카드별 혜택 규칙.

`card/index.html`에 공개한 카드별 혜택 문구에서 **확인된 할인율·적립률**만 옮겨 적고,
월 한도가 문구에 없으면 `cap: null`로 두어 계산기가 ‘가정 한도’를 쓰도록 표시한다.
- rate: 결제금액 대비 % (마일리지는 1마일 = 15원 가정으로 환산, 리터당 할인은 1,700원/L 가정)
- cap: 월 할인·적립 한도(원). null이면 카테고리 기본 가정 한도를 적용하고 화면에 ‘가정’으로 표시.
- perfExcluded: 그 카드의 전월실적에서 빠지는 결제 카테고리
- discountCounts: 할인받은 결제가 전월실적에 포함되는지(True/False/None=미확인)
- voucher: 연 바우처·숙박권 실질가치(원). 금액이 공식 문구에 있는 경우만 값, 아니면 None
- cashback: 2026년 12월 확인된 신규 발급 캐시백 실수령(원). 없으면 0
"""

CATEGORIES = [
    {"key": "utility", "label": "관리비·공과금", "hint": "아파트관리비, 전기·가스·수도, 4대보험", "default": 200000, "assumedCap": 10000},
    {"key": "telecom", "label": "통신비", "hint": "휴대폰·인터넷·유선 자동납부", "default": 80000, "assumedCap": 5000},
    {"key": "fuel", "label": "주유·차량", "hint": "주유, 충전, 하이패스, 주차·정비", "default": 150000, "assumedCap": 10000},
    {"key": "shopping", "label": "쇼핑·마트", "hint": "백화점·마트·온라인몰·편의점", "default": 300000, "assumedCap": 20000},
    {"key": "transit", "label": "교통·카페·구독", "hint": "버스·지하철·택시, 카페, OTT·정기결제", "default": 150000, "assumedCap": 5000},
    {"key": "overseas", "label": "해외결제", "hint": "해외 가맹점, 해외직구, 해외 구독", "default": 0, "assumedCap": 30000},
    {"key": "general", "label": "기타 일반결제", "hint": "위 항목에 없는 국내 결제", "default": 400000, "assumedCap": 10000},
]

# 카드명: 규칙. rate는 %.
RULES = {
    "삼성카드 & MILEAGE PLATINUM (스카이패스)": {
        "general": {"rate": 1.5, "cap": None, "basis": "1,000원당 1마일(1마일=15원 가정)"},
        "overseas": {"rate": 3.0, "cap": None, "basis": "해외형 선택 시 1,000원당 2마일"},
    },
    "신한카드 Air One": {
        "general": {"rate": 1.5, "cap": None, "basis": "1,000원당 1마일"},
        "overseas": {"rate": 3.0, "cap": None, "basis": "해외 이용 2배 적립"},
        "shopping": {"rate": 3.0, "cap": None, "basis": "항공·면세점 2배 적립"},
        "cashback": 181000, "cashbackNote": "12월 삼성월렛 27만원 이상 이용 기준 실수령(주요 23만 − 연회비 4.9만)",
    },
    "하나 스카이패스 아멕스 플래티늄 카드": {
        "general": {"rate": 1.5, "cap": None, "basis": "1,000원당 1마일"},
        "overseas": {"rate": 3.0, "cap": None, "basis": "해외 1,000원당 2마일"},
    },
    "트래블로그 SKYPASS 신용카드": {
        "general": {"rate": 1.0, "cap": None, "basis": "기본 적립(카드 안내 기준)"},
        "overseas": {"rate": 1.0, "cap": None, "basis": "해외 결제 적립 + 수수료 면제"},
    },
    "THE 1 (스카이패스)": {
        "general": {"rate": 1.5, "cap": None, "basis": "1,000원당 1마일"},
        "voucher": 150000, "voucherNote": "기프트 옵션 15만원 상당(택1)",
    },
    "ALL 우리카드 Premium": {"voucher": None, "voucherVariable": True, "voucherConservative": 100000,
                              "voucherNote": "연 무료숙박권(변동 가치) — 보수적 10만원 가정, 사용자가 조정"},
    "메리어트 본보이™ 더 베스트 신한카드": {"voucher": None, "voucherVariable": True, "voucherConservative": 150000,
                                    "voucherNote": "메리어트 1박 무료숙박권(변동 가치) — 보수적 15만원 가정, 사용자가 조정"},
    "메리어트 본보이 더 프레스티지™ 삼성카드": {"voucher": None, "voucherVariable": True, "voucherConservative": 300000,
                                     "voucherNote": "메리어트 1박 숙박권 + 연간 추가 숙박권(변동 가치) — 보수적 30만원 가정, 사용자가 조정"},
    "힐튼 아너스 아멕스": {"voucher": None, "voucherVariable": True, "voucherConservative": 150000,
                          "voucherNote": "힐튼 무료숙박권·등급(변동 가치) — 보수적 15만원 가정, 사용자가 조정"},
    "JADE Classic": {
        "general": {"rate": 1.0, "cap": None, "basis": "국내외 가맹점 1% 하나머니 적립"},
        "voucher": 100000, "voucherNote": "1차년도 50만원 이용 시 프리미엄 바우처 5종 택1(10만원 상당)",
    },
    "삼성 iD GLOBAL 카드": {
        "overseas": {"rate": 2.0, "cap": None, "basis": "해외 이용 2% 할인"},
        "general": {"rate": 0.5, "cap": None, "basis": "국내 기본 적립"},
    },
    "IBK포인트3.8 (신용)": {
        "general": {"rate": 1.5, "cap": None, "basis": "국내외 모든 가맹점 1.5% 적립(한도 없음)"},
        "overseas": {"rate": 5.0, "cap": 15000, "basis": "해외 5% 적립(월 1만5천 포인트 한도)"},
        "shopping": {"rate": 0.5, "cap": 10000, "basis": "쿠팡·G마켓 등 0.5% 추가 적립(월 1만)"},
    },
    "알파벳카드T": {
        "overseas": {"rate": 2.0, "cap": None, "basis": "해외 온·오프라인 2% 청구할인(실적·한도 조건 없음)"},
        "general": {"rate": 0.7, "cap": None, "basis": "국내 0.7% 청구할인"},
    },
    "트래블로그 신용카드": {
        "overseas": {"rate": 3.0, "cap": 50000, "basis": "해외 3% 하나머니 적립(월 5만 한도)"},
        "general": {"rate": 1.0, "cap": None, "basis": "국내외 1% 기본 적립"},
        "shopping": {"rate": 3.0, "cap": None, "basis": "항공권·면세점·온라인 여행사 3%"},
    },
    "신한카드 SOL트래블": {
        "overseas": {"rate": 1.0, "cap": None, "basis": "해외 결제 적립 + 환율 100% 우대·수수료 면제"},
    },
    "신한카드 Deep Oil": {
        "fuel": {"rate": 10.0, "cap": 15000, "basis": "선택 정유사 주유 10% 할인(30만원 구간 월 15만원 이용 한도)"},
        "shopping": {"rate": 5.0, "cap": 7500, "basis": "편의점·커피 5% 할인(통합 한도)"},
        "transit": {"rate": 5.0, "cap": 7500, "basis": "커피·택시 5% 할인(통합 한도)"},
        "perfExcluded": ["fuel"],
        "perfExcludedNote": "주유·LPG 이용금액은 전월실적 제외(신한카드 안내)",
    },
    "굿데이카드": {
        "fuel": {"rate": 3.5, "cap": 10000, "basis": "리터당 60원(1,700원/L 가정 시 3.5%)"},
        "telecom": {"rate": 10.0, "cap": 5000, "basis": "통신요금 10% 할인"},
        "transit": {"rate": 10.0, "cap": 5000, "basis": "커피 10% 할인"},
        "discountCounts": False,
    },
    "K-패스 (신용)": {
        "fuel": {"rate": 2.4, "cap": 5000, "basis": "리터당 40원(1,700원/L 가정)"},
        "transit": {"rate": 10.0, "cap": 5000, "basis": "K-패스 대중교통 환급(최대 300원/건)"},
        "telecom": {"rate": 3.0, "cap": 3000, "basis": "통신 3% 할인"},
    },
    "에너지플러스 현대카드": {
        "fuel": {"rate": 5.0, "cap": 10000, "basis": "에너지플러스 앱 바로주유 5% 청구할인 + GS칼텍스 최저가 보장"},
        "discountCounts": False,
    },
    "Hyundai Mobility(모빌리티) Platinum": {
        "fuel": {"rate": 4.5, "cap": 20000, "basis": "차량유지관리 업종 최대 4.5% 적립"},
        "transit": {"rate": 3.0, "cap": 10000, "basis": "대중교통·쏘카·타다 최대 3% 적립"},
    },
    "알파벳카드S": {
        "shopping": {"rate": 10.0, "cap": 20000, "basis": "온라인몰·대형마트·백화점·아울렛 10% 청구할인"},
        "transit": {"rate": 5.0, "cap": 5000, "basis": "커피·편의점·대중교통 5%"},
        "discountCounts": False,
    },
    "신세계 BC 바로 SEVEN FLEX": {
        "shopping": {"rate": 7.0, "cap": 15000, "basis": "신세계백화점·간편결제 7% 할인"},
        "transit": {"rate": 7.0, "cap": 5000, "basis": "카페 7% 할인"},
        "telecom": {"rate": 7.0, "cap": 5000, "basis": "통신·구독 7% 할인"},
    },
    "신한카드 Deep Store": {
        "shopping": {"rate": 15.0, "cap": 15000, "basis": "생활쇼핑 가맹점 최대 15% 결제일 할인"},
        "transit": {"rate": 10.0, "cap": 5000, "basis": "커피·제과 10% 할인"},
    },
    "NOL 카드": {
        "shopping": {"rate": 10.0, "cap": 20000, "basis": "NOL포인트 10% 적립"},
        "overseas": {"rate": 10.0, "cap": 30000, "basis": "해외결제 10% 적립"},
    },
    "쿠팡 와우카드": {
        "shopping": {"rate": 5.0, "cap": 35000, "basis": "쿠팡 월 최대 3.5만원 쿠팡캐시 적립(2027-04-30까지)"},
        "general": {"rate": 1.0, "cap": 40000, "basis": "쿠팡 밖 이용 월 최대 4만원 적립"},
    },
    "카드의정석2 SUPER": {
        "general": {"rate": 2.0, "cap": None, "basis": "국내외 가맹점 2% 할인(실적·한도 조건 없음)"},
    },
    "삼성 iD SELECT UP 카드": {
        "shopping": {"rate": 1.0, "cap": None, "basis": "쇼핑 1% 할인(선택 옵션)"},
        "general": {"rate": 0.5, "cap": None, "basis": "국내 가맹점 0.5% 할인"},
    },
    "카카오페이 신용카드": {
        "telecom": {"rate": 10.0, "cap": 3000, "basis": "이동통신요금 3,000포인트 적립"},
        "transit": {"rate": 10.0, "cap": 5000, "basis": "스트리밍 10% 적립"},
        "general": {"rate": 1.0, "cap": None, "basis": "국내외 기본 적립"},
    },
    "네이버페이 라인프렌즈 신한카드": {
        "shopping": {"rate": 2.0, "cap": None, "basis": "네이버페이 포인트 적립(기본 2%)"},
    },
    "LOCA LIKIT 1.5": {
        "general": {"rate": 0.8, "cap": None, "basis": "국내 가맹점 0.8% 할인"},
        "overseas": {"rate": 1.5, "cap": None, "basis": "해외 가맹점 1.5% 할인"},
        "cashback": 230000, "cashbackNote": "12월 삼성월렛·5대 플랫폼 실수령 22~23만원(27만원 이상 이용)",
    },
    "삼성카드 taptap O": {
        "transit": {"rate": 10.0, "cap": 5000, "basis": "대중교통 10% 할인"},
        "shopping": {"rate": 10.0, "cap": 5000, "basis": "스타벅스 50% 할인(월 한도 내)"},
        "discountCounts": False,
    },
    "MOVING카드 ALLDAY모드": {
        "transit": {"rate": 3.0, "cap": None, "basis": "대중교통·택시 3.0% 적립"},
        "shopping": {"rate": 2.0, "cap": None, "basis": "쇼핑·딜리버리 2.0% 적립"},
        "cashback": 200000, "cashbackNote": "12월 카카오페이·아정당·카드고릴라 35만원 이상 이용 기준 실수령",
    },
    "K-패스 삼성카드": {
        "transit": {"rate": 10.0, "cap": 5000, "basis": "K-패스 대중교통 환급"},
        "discountCounts": False,
    },
    "올바른 FLEX 카드": {
        "transit": {"rate": 30.0, "cap": 5000, "basis": "커피 50%·스트리밍 20%·영화 30% 할인(통합 한도)"},
        "discountCounts": False,
        "cashback": 115000, "cashbackNote": "12월 삼성월렛 12만원 이상 + 마케팅 동의 기준(5만+6만+0.5만)",
    },
    "신한카드 처음(ANNIVERSE)": {
        "telecom": {"rate": 20.0, "cap": 10000, "basis": "통신·구독·멤버십 최대 20% 적립"},
        "transit": {"rate": 5.0, "cap": 5000, "basis": "음식·생활·패션 5% 적립"},
        "shopping": {"rate": 5.0, "cap": 5000, "basis": "생활·패션 5% 적립"},
    },
    "American Express The Platinum Card® Edition2": {
        "overseas": {"rate": 1.0, "cap": None, "basis": "해외 결제 적립(멤버십 리워즈)"},
        "voucher": None, "voucherVariable": True, "voucherConservative": 200000,
        "voucherNote": "연 호텔·항공 크레딧(변동 가치) — 보수적 20만원 가정, 사용자가 조정",
    },
    "JADE First": {
        "general": {"rate": 1.5, "cap": None, "basis": "국내 가맹점 최대 1.5% 하나머니 적립"},
        "voucher": None, "voucherVariable": True, "voucherConservative": 200000,
        "voucherNote": "연 바우처(변동 가치) — 보수적 20만원 가정, 사용자가 조정",
    },
    "JADE First Centum": {
        "general": {"rate": 1.5, "cap": None, "basis": "국내 가맹점 적립"},
        "voucher": None, "voucherVariable": True, "voucherConservative": 300000,
        "voucherNote": "연 바우처(변동 가치) — 보수적 30만원 가정, 사용자가 조정",
    },
    "현대카드 the Purple": {
        "general": {"rate": 1.0, "cap": None, "basis": "기본 적립"},
        "voucher": 600000, "voucherNote": "연 1회 트래블·호텔·쇼핑 바우처 최대 60만원",
    },
    "신한카드 The ACE BLUE LABEL": {
        "general": {"rate": 1.0, "cap": None, "basis": "기본 적립"},
        "voucher": None, "voucherVariable": True, "voucherConservative": 300000,
        "voucherNote": "Gift Option(특급호텔 멤버십·동반자 항공권·해외호텔 2박) 변동 가치 — 보수적 30만원 가정, 사용자가 조정",
    },
    "신한카드 Mr.Life": {
        "utility": {"rate": 10.0, "cap": 5000, "basis": "공과금 10% 할인"},
        "shopping": {"rate": 10.0, "cap": 5000, "basis": "마트·편의점 10% 할인"},
        "transit": {"rate": 10.0, "cap": 5000, "basis": "식음료 10% 할인"},
        "perfExcluded": [],
    },
    "LOCA 365 카드": {
        "utility": {"rate": 10.0, "cap": 5000, "basis": "아파트관리비·공과금 10% 할인"},
        "telecom": {"rate": 10.0, "cap": 5000, "basis": "통신 10% 할인"},
        "transit": {"rate": 10.0, "cap": 5000, "basis": "교통·배달앱 10% 할인"},
    },
    "알파벳카드R": {
        "telecom": {"rate": 10.0, "cap": 5000, "basis": "생활요금·이동통신 10% 청구할인"},
        "shopping": {"rate": 10.0, "cap": 10000, "basis": "디지털 콘텐츠·온라인쇼핑 멤버십 10%"},
        "transit": {"rate": 5.0, "cap": 5000, "basis": "커피·편의점·대중교통 5%"},
        "discountCounts": False,
    },
    "국민행복 삼성카드 V2": {
        "utility": {"rate": 7.0, "cap": 4000, "basis": "관리비·도시가스·전기·4대보험·렌탈 자동납부 7%(생활요금 월 4,000원)"},
        "telecom": {"rate": 7.0, "cap": 4000, "basis": "통신 자동납부 7%"},
        "shopping": {"rate": 7.0, "cap": 4000, "basis": "백화점·아울렛·할인점·온라인쇼핑몰 7%"},
        "perfExcluded": ["utility", "transit"],
        "discountCounts": False,
    },
    "별다줄카드": {
        "telecom": {"rate": 5.0, "cap": 5000, "basis": "통신 5% 할인"},
        "shopping": {"rate": 14.0, "cap": 15000, "basis": "쇼핑 최대 14% 할인"},
        "transit": {"rate": 5.0, "cap": 5000, "basis": "커피 5% 할인"},
    },
}

MILE_VALUE = 15      # 1마일 = 15원 가정
FUEL_PRICE = 1700    # 1L = 1,700원 가정
