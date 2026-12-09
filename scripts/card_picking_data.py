"""피킹률 계산기용 카드별 혜택 규칙 (세부 소비 항목 기준).

`card/index.html`에 공개한 카드 혜택 문구에서 확인된 할인율·적립률만 옮겨 적었다.
- rate: 결제금액 대비 % (마일리지는 1마일=10원, 리터당 할인은 1,700원/L 가정으로 환산)
- cap: 그 항목의 월 할인·적립 한도(원). None이면 항목 기본 가정 한도를 쓴다.
- group: 같은 이름끼리 한도를 함께 쓰는 항목(카드사 통합 한도).
- perfExcluded: 그 카드의 전월실적에서 빠지는 세부 항목.
- voucher: 정액 연 바우처(원). voucherVariable=True면 사용자가 조정하는 변동 가치(숙박권 등).
- cashback: 2026-12-02 확인된 신규 발급 캐시백 실수령(원).
"""

CATEGORIES = [
    {"key": "rent", "label": "아파트관리비", "hint": "관리비 자동납부", "assumedCap": 5000, "group": "고정지출"},
    {"key": "utility", "label": "공과금(전기·가스·수도)", "hint": "전기·도시가스·수도요금", "assumedCap": 5000, "group": "고정지출"},
    {"key": "telecom", "label": "통신·인터넷", "hint": "휴대폰·인터넷·유선 자동납부", "assumedCap": 5000, "group": "고정지출"},
    {"key": "tax", "label": "세금·4대보험", "hint": "국세·지방세·건강보험료 등", "assumedCap": 0, "group": "고정지출"},
    {"key": "transit", "label": "대중교통", "hint": "버스·지하철·택시", "assumedCap": 5000, "group": "생활"},
    {"key": "cafe", "label": "카페", "hint": "커피전문점", "assumedCap": 5000, "group": "생활"},
    {"key": "cvs", "label": "편의점", "hint": "GS25·CU 등", "assumedCap": 5000, "group": "생활"},
    {"key": "subscription", "label": "구독(OTT·멤버십)", "hint": "넷플릭스·유튜브·멤버십 정기결제", "assumedCap": 5000, "group": "생활"},
    {"key": "dining", "label": "외식", "hint": "음식점", "assumedCap": 5000, "group": "생활"},
    {"key": "delivery", "label": "배달앱", "hint": "배달의민족·요기요 등", "assumedCap": 5000, "group": "생활"},
    {"key": "online", "label": "온라인쇼핑", "hint": "쿠팡·G마켓·11번가 등", "assumedCap": 10000, "group": "쇼핑"},
    {"key": "mart", "label": "마트", "hint": "대형마트·기업형 슈퍼", "assumedCap": 10000, "group": "쇼핑"},
    {"key": "dept", "label": "백화점", "hint": "백화점·아울렛", "assumedCap": 10000, "group": "쇼핑"},
    {"key": "fuel", "label": "주유", "hint": "주유소·충전소", "assumedCap": 10000, "group": "이동"},
    {"key": "overseas", "label": "해외결제", "hint": "해외 가맹점·해외직구", "assumedCap": 30000, "group": "이동"},
    {"key": "general", "label": "기타 일반결제", "hint": "위 항목에 없는 결제", "assumedCap": 10000, "group": "기타"},
]

PRESET = {
    "rent": 200000, "utility": 80000, "telecom": 80000, "tax": 0,
    "transit": 60000, "cafe": 40000, "cvs": 20000, "subscription": 30000,
    "dining": 200000, "delivery": 50000, "online": 150000, "mart": 150000,
    "dept": 0, "fuel": 150000, "overseas": 0, "general": 300000,
}

RULES = {
    "삼성카드 & MILEAGE PLATINUM (스카이패스)": {
        "general": {"rate": 1.0, "cap": None, "basis": "1,000원당 1마일(1마일=10원 가정)"},
        "overseas": {"rate": 2.0, "cap": None, "basis": "해외형 선택 시 1,000원당 2마일"},
    },
    "신한카드 Air One": {
        "general": {"rate": 1.0, "cap": None, "basis": "1,000원당 1마일"},
        "overseas": {"rate": 2.0, "cap": None, "basis": "해외 이용 2배 적립"},
        "dept": {"rate": 2.0, "cap": None, "basis": "항공·면세점 2배 적립"},
        "cashback": 181000, "cashbackNote": "12월 삼성월렛 27만원 이상 이용 기준 실수령(주요 23만 − 연회비 4.9만)",
    },
    "하나 스카이패스 아멕스 플래티늄 카드": {
        "general": {"rate": 1.0, "cap": None, "basis": "1,000원당 1마일"},
        "overseas": {"rate": 2.0, "cap": None, "basis": "해외 1,000원당 2마일"},
    },
    "트래블로그 SKYPASS 신용카드": {
        "general": {"rate": 0.67, "cap": None, "basis": "1,500원당 1마일"},
        "overseas": {"rate": 0.67, "cap": None, "basis": "1,500원당 1마일 + 해외 수수료 면제"},
    },
    "THE 1 (스카이패스)": {
        "general": {"rate": 1.0, "cap": None, "basis": "1,000원당 1마일"},
        "voucher": 150000, "voucherNote": "기프트 옵션 15만원 상당(택1)",
    },
    "ALL 우리카드 Premium": {
        "general": {"rate": 1.0, "cap": None, "basis": "국내외 가맹점 1% 적립"},
        "voucher": None, "voucherVariable": True, "voucherConservative": 350000,
        "voucherNote": "아코르 1+1박 숙박권(유상 1박 조건) 절감액 + 아코르 포인트 보수 기준 35만원 · 수정 가능",
        "voucherItems": [{"item": "아코르 1+1박 숙박권(유상 1박 결제 시 1박 무료)", "value": 250000, "basis": "국내 아코르 계열 1박 최저가 기준 보수적 절감액"}, {"item": "아코르 ALL 포인트 지급", "value": 100000, "basis": "포인트 1점 보수 단가 적용"}]},
    "메리어트 본보이™ 더 베스트 신한카드": {
        "general": {"rate": 1.0, "cap": None, "basis": "국내외 가맹점 적립"},
        "voucher": None, "voucherVariable": True, "voucherConservative": 300000,
        "voucherNote": "메리어트 1박 무료숙박권 + 본보이 포인트 보수 기준 30만원 · 수정 가능",
        "voucherItems": [{"item": "메리어트 1박 무료숙박권", "value": 220000, "basis": "국내 메리어트 계열 1박 최저가 기준"}, {"item": "메리어트 본보이 포인트", "value": 80000, "basis": "포인트 1점 보수 단가 적용"}]},
    "메리어트 본보이 더 프레스티지™ 삼성카드": {
        "general": {"rate": 1.0, "cap": None, "basis": "메리어트 본보이 포인트 적립"},
        "voucher": None, "voucherVariable": True, "voucherConservative": 450000,
        "voucherNote": "메리어트 1박 숙박권 + 연간 추가 숙박권(연 5천만원 이용 시) + 포인트 보수 기준 45만원 · 수정 가능",
        "voucherItems": [{"item": "메리어트 1박 숙박권", "value": 220000, "basis": "국내 메리어트 계열 1박 최저가 기준"}, {"item": "연간 추가 숙박권(연 5천만원 이용 시)", "value": 150000, "basis": "조건 충족 시 1박 추가 — 최저가 보수 적용"}, {"item": "메리어트 본보이 포인트", "value": 80000, "basis": "포인트 1점 보수 단가 적용"}]},
    "힐튼 아너스 아멕스": {
        "general": {"rate": 1.0, "cap": None, "basis": "국내외 가맹점 힐튼 포인트 적립"},
        "voucher": None, "voucherVariable": True, "voucherConservative": 300000,
        "voucherNote": "힐튼 무료숙박권 + 아너스 포인트·등급 보수 기준 30만원 · 수정 가능",
        "voucherItems": [{"item": "힐튼 무료숙박권", "value": 200000, "basis": "힐튼 계열 1박 최저가 기준 보수 적용"}, {"item": "힐튼 아너스 포인트·등급", "value": 100000, "basis": "포인트·조식 등 실사용 보수 기준"}]},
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
        "online": {"rate": 0.5, "cap": 10000, "basis": "쿠팡·G마켓 등 0.5% 추가 적립(월 1만)"},
    },
    "알파벳카드T": {
        "overseas": {"rate": 2.0, "cap": None, "basis": "해외 온·오프라인 2% 청구할인(실적·한도 조건 없음)"},
        "general": {"rate": 0.7, "cap": None, "basis": "국내 0.7% 청구할인"},
    },
    "트래블로그 신용카드": {
        "overseas": {"rate": 3.0, "cap": 50000, "basis": "해외 3% 하나머니 적립(월 5만 한도)"},
        "general": {"rate": 1.0, "cap": None, "basis": "국내외 1% 기본 적립"},
        "online": {"rate": 3.0, "cap": None, "basis": "항공권·면세점·온라인 여행사 3%"},
    },
    "신한카드 SOL트래블": {
        "overseas": {"rate": 1.0, "cap": None, "basis": "해외 결제 적립 + 환율 100% 우대·수수료 면제"},
    },
    "신한카드 Deep Oil": {
        "fuel": {"rate": 10.0, "cap": 15000, "basis": "선택 정유사 주유 10% 할인(전월 30만원 구간 월 15만원 이용 한도)"},
        "cvs": {"rate": 5.0, "cap": 7500, "group": "생활", "basis": "편의점 5% 할인"},
        "cafe": {"rate": 5.0, "cap": 7500, "group": "생활", "basis": "커피 5% 할인(편의점과 한도 공유)"},
        "transit": {"rate": 5.0, "cap": 7500, "group": "생활", "basis": "택시 5% 할인(통합 한도)"},
        "perfExcluded": ["fuel"],
        "perfExcludedNote": "주유·LPG 이용금액은 전월실적 제외(신한카드 안내)",
    },
    "굿데이카드": {
        "fuel": {"rate": 3.5, "cap": 10000, "basis": "리터당 60원(1,700원/L 가정 시 3.5%)"},
        "telecom": {"rate": 10.0, "cap": 5000, "basis": "통신요금 10% 할인"},
        "cafe": {"rate": 10.0, "cap": 5000, "basis": "커피 10% 할인"},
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
        "online": {"rate": 10.0, "cap": 20000, "group": "쇼핑", "basis": "온라인몰 10% 청구할인"},
        "mart": {"rate": 10.0, "cap": 20000, "group": "쇼핑", "basis": "대형마트 10% 청구할인"},
        "dept": {"rate": 10.0, "cap": 20000, "group": "쇼핑", "basis": "백화점·아울렛 10% 청구할인"},
        "cafe": {"rate": 5.0, "cap": 5000, "group": "생활", "basis": "커피 5%"},
        "cvs": {"rate": 5.0, "cap": 5000, "group": "생활", "basis": "편의점 5%"},
        "transit": {"rate": 5.0, "cap": 5000, "group": "생활", "basis": "대중교통 5%"},
        "discountCounts": False,
    },
    "신세계 BC 바로 SEVEN FLEX": {
        "dept": {"rate": 7.0, "cap": 15000, "group": "쇼핑", "basis": "신세계백화점 7% 할인"},
        "online": {"rate": 7.0, "cap": 15000, "group": "쇼핑", "basis": "간편결제 7% 할인"},
        "cafe": {"rate": 7.0, "cap": 5000, "basis": "카페 7% 할인"},
        "telecom": {"rate": 7.0, "cap": 5000, "basis": "통신·구독 7% 할인"},
    },
    "신한카드 Deep Store": {
        "online": {"rate": 15.0, "cap": 15000, "group": "쇼핑", "basis": "생활쇼핑 가맹점 최대 15% 결제일 할인"},
        "mart": {"rate": 10.0, "cap": 15000, "group": "쇼핑", "basis": "주말 대형마트 10% 할인"},
        "dept": {"rate": 10.0, "cap": 15000, "group": "쇼핑", "basis": "주말 복합쇼핑몰 10% 할인"},
        "cafe": {"rate": 10.0, "cap": 5000, "basis": "커피전문점·제과점 10% 할인"},
    },
    "NOL 카드": {
        "online": {"rate": 10.0, "cap": 20000, "group": "쇼핑", "basis": "NOL포인트 10% 적립"},
        "overseas": {"rate": 10.0, "cap": 30000, "basis": "해외결제 10% 적립"},
    },
    "쿠팡 와우카드": {
        "online": {"rate": 5.0, "cap": 35000, "basis": "쿠팡 월 최대 3.5만원 쿠팡캐시 적립(2027-04-30까지)"},
        "general": {"rate": 1.0, "cap": 40000, "basis": "쿠팡 밖 이용 월 최대 4만원 적립"},
    },
    "카드의정석2 SUPER": {
        "general": {"rate": 2.0, "cap": None, "basis": "국내외 가맹점 2% 할인(실적·한도 조건 없음)"},
    },
    "카드의정석2 SOLID": {
        "general": {"rate": 1.2, "cap": None, "basis": "국내외 가맹점 1.2% 청구할인(실적 조건 없음)"},
    },
    "카카오페이 신용카드": {
        "telecom": {"rate": 10.0, "cap": 3000, "basis": "이동통신요금 3,000포인트 적립"},
        "subscription": {"rate": 10.0, "cap": 5000, "basis": "스트리밍 10% 적립"},
        "general": {"rate": 1.0, "cap": None, "basis": "국내외 기본 적립"},
    },
    "네이버페이 라인프렌즈 신한카드": {
        "online": {"rate": 2.0, "cap": None, "basis": "네이버페이 포인트 적립(기본 2%)"},
    },
    "LOCA LIKIT 1.5": {
        "general": {"rate": 0.8, "cap": None, "basis": "국내 가맹점 0.8% 할인"},
        "overseas": {"rate": 1.5, "cap": None, "basis": "해외 가맹점 1.5% 할인"},
        "cashback": 230000, "cashbackNote": "12월 삼성월렛·5대 플랫폼 실수령 22~23만원(27만원 이상 이용)",
    },
    "삼성카드 taptap O": {
        "transit": {"rate": 10.0, "cap": 5000, "basis": "대중교통 10% 할인"},
        "cafe": {"rate": 10.0, "cap": 5000, "basis": "스타벅스 50% 할인(월 한도 내)"},
        "discountCounts": False,
    },
    "MOVING카드 ALLDAY모드": {
        "transit": {"rate": 3.0, "cap": None, "basis": "대중교통·택시 3.0% 적립"},
        "online": {"rate": 2.0, "cap": None, "basis": "쇼핑·딜리버리 2.0% 적립"},
        "delivery": {"rate": 2.0, "cap": None, "basis": "딜리버리 2.0% 적립"},
        "cashback": 200000, "cashbackNote": "12월 카카오페이·아정당·카드고릴라 35만원 이상 이용 기준 실수령",
    },
    "K-패스 삼성카드": {
        "transit": {"rate": 10.0, "cap": 5000, "basis": "K-패스 대중교통 환급"},
        "discountCounts": False,
    },
    "올바른 FLEX 카드": {
        "cafe": {"rate": 50.0, "cap": 5000, "group": "생활", "basis": "커피 50% 할인(통합 한도)"},
        "subscription": {"rate": 20.0, "cap": 5000, "group": "생활", "basis": "스트리밍 20% 할인"},
        "dining": {"rate": 30.0, "cap": 5000, "group": "생활", "basis": "영화 30% 할인(대표값)"},
        "discountCounts": False,
        "cashback": 115000, "cashbackNote": "12월 삼성월렛 12만원 이상 + 마케팅 동의 기준(5만+6만+0.5만)",
    },
    "신한카드 처음(ANNIVERSE)": {
        "telecom": {"rate": 20.0, "cap": 10000, "basis": "통신·구독·멤버십 최대 20% 적립"},
        "online": {"rate": 5.0, "cap": 5000, "basis": "생활·패션 5% 적립"},
        "dining": {"rate": 5.0, "cap": 5000, "basis": "음식 5% 적립"},
    },
    "American Express The Platinum Card® Edition2": {
        "overseas": {"rate": 1.0, "cap": None, "basis": "해외 결제 적립(멤버십 리워즈)"},
        "voucher": 850000, "voucherNote": "현대카드 아멕스 플래티넘 Edition2 공식 표기 바우처 85만원 상당(호텔·항공 크레딧 등) · 수정 가능",
        "voucherItems": [{"item": "공식 표기 바우처 85만원 상당(호텔·항공 크레딧 등)", "value": 850000, "basis": "현대카드 공식 안내 액면 상당액 그대로 반영"}],
    },
    "JADE First": {
        "general": {"rate": 1.5, "cap": None, "basis": "국내 가맹점 최대 1.5% 하나머니 적립"},
        "voucher": None, "voucherVariable": True, "voucherConservative": 200000,
        "voucherNote": "연 바우처(변동 가치) — 보수적 20만원, 사용자 조정",
    },
    "JADE First Centum": {
        "general": {"rate": 1.5, "cap": None, "basis": "국내 가맹점 적립"},
        "voucher": None, "voucherVariable": True, "voucherConservative": 300000,
        "voucherNote": "연 바우처(변동 가치) — 보수적 30만원, 사용자 조정",
    },
    "현대카드 the Purple": {
        "general": {"rate": 1.0, "cap": None, "basis": "기본 적립"},
        "voucher": 600000, "voucherNote": "연 1회 트래블·호텔·쇼핑 바우처 최대 60만원",
    },
    "신한카드 The ACE BLUE LABEL": {
        "general": {"rate": 1.0, "cap": None, "basis": "기본 적립"},
        "voucher": None, "voucherVariable": True, "voucherConservative": 300000,
        "voucherNote": "Gift Option(특급호텔 멤버십·동반자 항공권·해외호텔 2박) — 보수적 30만원, 사용자 조정",
    },
    "신한카드 Mr.Life": {
        "rent": {"rate": 10.0, "cap": 5000, "group": "생활요금", "basis": "아파트관리비 10% 할인"},
        "utility": {"rate": 10.0, "cap": 5000, "group": "생활요금", "basis": "공과금 10% 할인"},
        "mart": {"rate": 10.0, "cap": 5000, "group": "생활", "basis": "마트 10% 할인"},
        "cvs": {"rate": 10.0, "cap": 5000, "group": "생활", "basis": "편의점 10% 할인"},
        "dining": {"rate": 10.0, "cap": 5000, "group": "생활", "basis": "식음료 10% 할인"},
    },
    "LOCA 365 카드": {
        "rent": {"rate": 10.0, "cap": 5000, "group": "생활요금", "basis": "아파트관리비 10% 할인"},
        "utility": {"rate": 10.0, "cap": 5000, "group": "생활요금", "basis": "공과금 10% 할인"},
        "telecom": {"rate": 10.0, "cap": 5000, "group": "생활요금", "basis": "통신 10% 할인"},
        "transit": {"rate": 10.0, "cap": 5000, "group": "생활", "basis": "교통 10% 할인"},
        "delivery": {"rate": 10.0, "cap": 5000, "group": "생활", "basis": "배달앱 10% 할인"},
    },
    "알파벳카드R": {
        "telecom": {"rate": 10.0, "cap": 5000, "basis": "생활요금·이동통신 10% 청구할인"},
        "online": {"rate": 10.0, "cap": 10000, "basis": "디지털 콘텐츠·온라인쇼핑 멤버십 10%"},
        "subscription": {"rate": 10.0, "cap": 10000, "basis": "디지털 콘텐츠·멤버십 10%"},
        "cafe": {"rate": 5.0, "cap": 5000, "group": "생활", "basis": "커피 5%"},
        "cvs": {"rate": 5.0, "cap": 5000, "group": "생활", "basis": "편의점 5%"},
        "transit": {"rate": 5.0, "cap": 5000, "group": "생활", "basis": "대중교통 5%"},
        "discountCounts": False,
    },
    "국민행복 삼성카드 V2": {
        "rent": {"rate": 7.0, "cap": 4000, "group": "생활요금", "basis": "아파트관리비 자동납부 7%"},
        "utility": {"rate": 7.0, "cap": 4000, "group": "생활요금", "basis": "도시가스·전기요금 7%"},
        "telecom": {"rate": 7.0, "cap": 4000, "group": "생활요금", "basis": "통신 자동납부 7%"},
        "dept": {"rate": 7.0, "cap": 4000, "group": "쇼핑", "basis": "백화점·아울렛 7%"},
        "mart": {"rate": 7.0, "cap": 4000, "group": "쇼핑", "basis": "할인점 7%"},
        "online": {"rate": 7.0, "cap": 4000, "group": "쇼핑", "basis": "온라인쇼핑몰 7%"},
        "perfExcluded": ["rent", "transit"],
        "discountCounts": False,
    },
    "별다줄카드": {
        "telecom": {"rate": 5.0, "cap": 5000, "basis": "통신 5% 할인"},
        "online": {"rate": 14.0, "cap": 15000, "group": "쇼핑", "basis": "쇼핑 최대 14% 할인"},
        "mart": {"rate": 14.0, "cap": 15000, "group": "쇼핑", "basis": "쇼핑 최대 14% 할인"},
        "dept": {"rate": 14.0, "cap": 15000, "group": "쇼핑", "basis": "쇼핑 최대 14% 할인"},
        "cafe": {"rate": 5.0, "cap": 5000, "basis": "커피 5% 할인"},
    },
}

MILE_VALUE = 10   # 대한항공 1마일 비교 환산 단가(원). picking_point_values.MILE_WON과 같은 값.
FUEL_PRICE = 1700
