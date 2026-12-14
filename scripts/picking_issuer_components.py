"""Issuer-backed, stackable rule components (independent of popularity ordinal)."""
from math import ceil, floor, isfinite

from picking_point_values import MILE_WON

EXCLUDED_PUBLIC = ("rent", "utility", "tax")
AIR_ONE = "신한카드 Air One"
SAMSUNG_MILEAGE = "삼성카드 & MILEAGE PLATINUM (스카이패스)"
EVERY_MILE = "카드의정석 EVERY MILE SKYPASS"
HIDDEN = "BC 바로 케이뱅크 히든카드"
PARIS = "디지로카 Paris"
VEGAS = "디지로카 Las Vegas"
OPUS = "the OPUS silver"
COUPANG_WOW = "쿠팡 와우카드"
IBK_IALL = "I-ALL"
KA060 = "대한항공카드 060"
KA120 = "대한항공카드 120"
KA300 = "대한항공카드 300"
KAFIRST = "대한항공카드 the First Edition2"
KA_PARTS_BASE = [{"unit":1000, "value":MILE_WON, "label":"기본 마일리지 추정", "previous":500000, "rounding":"estimate"}]
KA_BASE_NOTE = "전월 인정액 50만원 이상 가정. 대상 결제 1천원당 기본 1마일. 시내버스·지하철은 포함하고, 고속버스·하이패스·상품권 등 제외 거래는 입력 대상이 아닙니다. 매출 건별 반올림은 월 합계에서 재현할 수 없습니다. 직판·호텔·골프 등 별도 입력이 없는 우대와 보너스·쿠폰은 계산하지 않습니다."
SAMSUNG_GLOBAL = "삼성 iD GLOBAL 카드"
SHIN_SOL_TRAVEL = "신한카드 SOL트래블"
SHIN_HIPOINT_PLUS = "신한카드 Hi-Point Plan+"
SHIN_POINT_PLAN = "신한카드 Point Plan"
QUALIFIED_FIELDS = {
    "coupang": ("쿠팡·쿠팡이츠·쿠팡플레이 대상 결제액", ("online", "delivery", "subscription"), "온라인·배달·구독에 이미 입력한 금액 중 해당 결제만 적으세요."),
}
NOL = "NOL 카드"
TRAVLOG = "트래블로그 신용카드"
TRAVLOG_PLUS = "트래블로그+(플러스) 신용카드"
TRAVLOG_PARTS = [
    {"unit":100, "value":1, "label":"신용 결제 기본 적립"},
    {"unit":100, "value":2, "label":"해외 우대분", "keys":["overseas"], "capSpend":50000/0.03, "eligibleInConfirmed":True},
]
KB_MY_WESH = "KB국민 My WE:SH 카드"
KB_YOU_WISH = "KB YOU Wish 카드"
KB_WESH_TRAVEL = "WE:SH Travel"
KB_NO_GENERAL = {
    KB_MY_WESH: dict(code="09923",fee=15000,prior="지정 할인 40만원",
        note="KB Pay, 지정 음식점·편의점, 통신 자동납부·OTT 및 선택 서비스 할인만 있습니다. 결제수단이나 업종에 관계없이 주는 할인은 없습니다. 실물카드 기준(모바일 단독 9천원)."),
    KB_YOU_WISH: dict(code="09780",fee=15000,prior="지정 할인 40만원",
        note="KB Pay, 지정 음식점·편의점, 통신·OTT 및 선택 서비스 할인만 있습니다. 일반 결제 전체에 적용되는 할인은 없습니다. 실물카드 기준(모바일 단독 9천원)."),
    KB_WESH_TRAVEL: dict(code="09561",fee=25000,prior="국내 지정 할인 30만원",
        note="국내 지정 업종과 결제 경로 할인, 해외 환율 우대·수수료 면제형입니다. 일반 결제 공통 청구할인이나 적립은 없으며, 환전·수수료 차이는 월 피킹률에 합산하지 않습니다. 실물카드 기준(모바일 단독 1만9천원)."),

}

ISSUER_NO_GENERAL = {
    "에너지플러스 현대카드": dict(issuer="현대카드",fee=10000,prior="지정 할인 실적 조건",
        url="https://www.hyundaicard.com/upload/card/%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_%EC%97%90%EB%84%88%EC%A7%80%ED%94%8C%EB%9F%AC%EC%8A%A4%20%ED%98%84%EB%8C%80%EC%B9%B4%EB%93%9C.pdf",
        note="GEPHC 원형, Edition2와 다른 상품. 연회비 1만원. GS칼텍스 대상 유종 주유 최저가 보장·앱 바로주유 추가 할인과 지정 주차·세차·정비 할인만 제공. 일반 가맹점 공통 혜택 없음. 지정 할인 계산은 2차 대상."),
    "굿데이카드": dict(issuer="KB국민카드",fee=10000,prior="지정 할인 30만원",
        url="https://card.kbcard.com/CRD/DVIEW/HCAMCXPRICAC0076?cooperationcode=09061",
        note="굿데이올림이 아닌 굿데이 실물 해외겸용 1만원(국내전용 5천원). 일반 공통 할인·적립 없음. 지정 주유·통신·교통이 기본 지정 혜택이며, 예를 들어 대상 통신은 월 인정액 3만원에 10%(최대 3천원). 교통 기능 선택에 따라 버스·지하철/택시 범위가 달라지고, 첫 90일 최저 구간 유예가 있습니다. 지정 상세 계산은 2차 대상."),
    "K-패스 (신용)": dict(issuer="IBK기업은행",fee=4000,prior="지정 할인 20만원",
        url="https://www.ibk.co.kr/cardbiz/detailBizNew.ibk?PDCD=0004&PDGR_CD=11&PDLN_CD=12&PDTM_CD=258&WHBN_VCD=%2A%2A%2A%2A%2A%2A%2A%2A%2A%2A%2A&pageId=CA01020000",
        note="Mastercard 4천원(BC 국내전용 2천원). 지정 후불교통·일반교통과 GS칼텍스·휴대폰 자동이체·외식·영화 등 특화 할인만 제공. 일반 가맹점 공통 할인·적립은 없습니다. 정부 환급과 연회비 면제는 별도이며 월 피킹률에 합산하지 않습니다."),
    "신한카드 Mr.Life": dict(issuer="신한카드",fee=18000,prior="지정 할인 30만원",
        url="https://www.shinhancard.com/pconts/html/card/apply/credit/1187937_2207.html",
        note="Visa 발급 연회비 1만8천원(S& 1만5천원). 일반 가맹점 공통 할인·적립은 없습니다. 전기·가스·정해진 통신비, 시간대 지정 생활업종, 주말 지정 마트·주유 등이 대상입니다. 아파트관리비를 전기·가스 요금으로 간주하지 않습니다. 상세 거래와 한도 계산은 2차 대상입니다."),
    "K-패스카드(신용)": dict(issuer="NH농협카드",fee=15000,prior="지정 할인 40만원",
        url="https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=90010471",
        note="현재 NH 모두의카드(신용), Visa 1만5천원(국내전용 1만3천원). 모빌리티와 카드사가 지정한 라이프 서비스에만 할인하며, 일반 결제의 공통 할인이나 적립은 없습니다. 정부 환급은 별도입니다."),
    "K-패스카드": dict(issuer="KB국민카드",fee=8000,prior="지정 할인 30만원",
        url="https://card.kbcard.com/CRD/DVIEW/HCAMCXPRICAC0076?cooperationcode=09321",
        note="Visa/국내전용 신용형 8천원. 버스·지하철 및 지정 생활서비스 할인형이며 KB Pay 추가 할인도 그 생활서비스에만 적용합니다. 일반 결제 공통 할인·적립은 없고 정부 K-패스 환급은 카드 혜택 계산에서 제외합니다."),

    "KB NEED Pay 카드": dict(issuer="KB국민카드",fee=19000,prior="지정 할인 40만원",
        url="https://card.kbcard.com/CRD/DVIEW/HCAMCXPRICAC0076?cooperationcode=09800&mainCC=a",
        note="실물 Mastercard/국내전용 1만9천원(모바일 단독 1만3천원). 국내 일반 할인 없음. 해외겸용 적격 해외 2%는 실적·한도 없음. 간편결제 택1과 지정 구독·패션 및 건당 2만원 이상 해외 추가 할인은 별도입니다."),
    "KB YOU Prime 카드": dict(issuer="KB국민카드",fee=30000,prior="지정 할인 40만원",
        url="https://card.kbcard.com/cards/products/credit-cards/kb-you-prime-card",
        note="실물카드 3만원. 일상팩 또는 가족팩 선택 및 지정 결제만 청구할인합니다. 해외 수수료 면제는 일반 결제 할인·적립과 구분하며 월 피킹률에서는 제외합니다."),

    **{name: {**rule, "issuer": "KB국민카드",
              "url": "https://card.kbcard.com/CRD/DVIEW/HCAMCXPRICAC0076?cooperationcode=" + rule["code"]}
       for name, rule in KB_NO_GENERAL.items()},
    "신한 모두의카드": dict(issuer="신한카드",fee=10000,prior="지정 할인 30만원",
        url="https://www.shinhancard.com/pconts/html/card/apply/credit/1225543_2207.html",
        note="Mastercard 신용 기준(국내전용 7천원), 옛 K-패스 신한카드. 지정 후불교통·간편결제·생활서비스만 할인됩니다. 사업 참여 지역 거주자 대상이며 사업 환급은 카드 공통 할인과 별개입니다."),
    "카드의정석2 SHOPPING+": dict(issuer="우리카드",fee=12000,prior="지정 할인 30만원",
        url="https://m.wooricard.com/ai-data/cardDetail_standardShoppingPlus.html",
        note="Visa/Mastercard 신용 기준(국내전용·UnionPay 1만원). 정해진 쇼핑·온라인 간편결제·주말 주유·커피 할인만 제공. Two-in-One의 0.3% 캐시백은 체크매출 혜택이라 이 신용 결제 비교에서 제외합니다."),
}

ISSUER_AUDITED_NOT_MODELED = {
    "카드의정석2 ROUTINE": dict(issuer="우리카드", fee=28000, threshold=500000,
        url="https://m.wooricard.com/ai-data/cardDetail_standard25Routine.html",
        note="실물카드 기준. 50만원 실적 조건이 있는 지정 정기결제 할인과 해외 1.5%는 별도 혜택입니다. 해외 한도는 월이 아닌 반기 6만원이므로 남은 한도를 모르면 자동 산정하지 않습니다."),

    "알파벳카드S": dict(issuer="현대카드", fee=15000, threshold=400000,
        url="https://www.hyundaicard.com/cpc/cr/CPCCR0201_01.hc?cardWcd=HCS",
        note="S 기본형. 지정 쇼핑 10%·지정 카페/편의점/대중교통 5%. 실적과 개별·통합 한도를 확인 중이며, 월 소비 전체를 지정 가맹점으로 간주했던 기존 추정치는 순위에 사용하지 않습니다."),
    "알파벳카드R": dict(issuer="현대카드", fee=15000, threshold=400000,
        url="https://www.hyundaicard.com/cpc/cr/CPCCR0201_01.hc?cardWcd=ALR",
        note="지정 정기결제·구독 10%, 카페·편의점·대중교통 5%. 이동통신 자동납부나 지정 구독 등 대상 결제를 모두 구분하기 전에는 전체 합계로 점수를 만들지 않습니다."),
    "신한카드 Deep Store": dict(issuer="신한카드", fee=None, threshold=300000,
        url="https://www.shinhancard.com/pconts/html/card/apply/credit/1188279_2207.html",
        note="대상 오프라인 생활쇼핑 10%, 건당 5만원 이상이면 조건 충족 시 15%. 건별 결제, 월 횟수·주말·가맹점 조건과 1.5만/2.5만/3.5만/5만원 통합 한도가 적용돼 업종 총합만으로 자동 산정하지 않습니다."),

    "카드의정석2 7CORE": dict(issuer="우리카드", fee=50000, threshold=500000,
        url="https://m.wooricard.com/ai-data/cardDetail_standard7Core.html",
        note="7개 지정 영역 10%. 전월 국내 실적 50·100·200만원에서 영역별 4천·6천·1만2천원. 쇼핑·마트·배달은 건당 2만원 조건이 있어 전체 소비 합계로 자동 산정하지 않습니다."),
    "티머니 Pay & GO 신한카드": dict(issuer="신한카드", fee=None, threshold=300000,
        url="https://www.shinhancard.com/pconts/html/card/apply/credit/1216792_2207.html",
        note="모바일티머니 후불 교통 30%, 티머니GO 지정 결제 20%, 대상 생활 5%. 앱·기기·가맹점과 실적 구간이 필요해 전체 교통·생활비로 자동 산정하지 않습니다."),
}

HANA_AMEX_SKY = "하나 스카이패스 아멕스 플래티늄 카드"
HANA_WONDER = "원더카드 2.0 FREE"

HYUN_ALPHA_T = "알파벳카드T"
SHIN_CLASSIC_Y = "신한카드 The CLASSIC-Y"

ISSUER_COMPONENT_RULES = {
    HYUN_ALPHA_T: dict(
        issuer="현대카드", url="https://www.hyundaicard.com/upload/card/%EC%95%8C%ED%8C%8C%EB%B2%B3%EC%B9%B4%EB%93%9CT%20%EC%83%81%ED%92%88%20%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_0701.pdf#page=3",
        fee=15000, previous=0, excluded=EXCLUDED_PUBLIC, knownTransit=False, state="verified_base",
        note="Visa Platinum 기준. 국내 적격 결제 0.7%, 해외 가맹점 승인 적격 결제 2%, 실적·한도 없음. 국내 승인 해외 간편결제·PG는 해외액으로 분류하지 마세요. 임대료·공공요금·학비·상품권·충전·하이패스·고속버스·무이자할부·다른 할인 적용 건 제외. 해외 수수료 할인은 별도라 비교액에 합산하지 않습니다.",
        parts=[{"unit":1000,"value":7,"label":"국내 기본 할인","domesticOnly":True},
               {"unit":100,"value":2,"label":"해외 적격 결제 할인","keys":["overseas"]}]),
    SHIN_CLASSIC_Y: dict(
        issuer="신한카드", url="https://www.shinhancard.com/pconts/html/card/apply/premium/1187940_2205.html?empSeq=12",
        fee=105000, previous=0, excluded=("utility","tax"), state="verified_base",
        note="Visa/Mastercard 기준 연 10만5천원(UPI 10만원). 전월실적 없이 대상 국내외 일시불·할부 0.7% 마이신한포인트 기본 적립. 무이자할부·다른 할인 적용액·포인트 사용액·상품권·선불충전·공과금은 입력에서 제외. 적격 해외는 별도 4.3% 특별적립 월 최대 5만P(본인+가족 합산). 지정 오프라인 아울렛·면세·골프가 함께 특별한도를 쓰는 경우 해외 실제 배정액이 줄 수 있습니다. 연간 기프트는 합산하지 않습니다.",
        parts=[{"unit":1000,"value":7,"label":"국내외 기본 마이신한포인트"},
               {"unit":1000,"value":43,"label":"해외 이용 추가 마이신한포인트","keys":["overseas"],"capWon":50000}]),

    HANA_AMEX_SKY: dict(
        issuer="하나카드", url="https://www.hanacard.co.kr/OPI41000000D.web?CD_PD_SEQ=13912",
        fee=45000, previous=0, excluded=EXCLUDED_PUBLIC, state="verified_base",
        note="실적·한도 없이 기본 적립 1천원당 1마일. 국내·해외 각각의 결제월 적립 대상 총 청구금액을 합산해 마일 미만 올림. 해외 2마일은 전월 인정액 50만원 이상일 때 기본을 대신하고 최대층에만 반영. 월 한도 없음. 무이자할부·공공요금·학비·상품권·충전 등 약관 적립 제외 금액은 입력에서 제외하세요.",
        parts=[{"unit":1000,"value":MILE_WON,"label":"국내 일반 결제 기본 마일","domesticOnly":True,"rounding":"ceil"},
               {"unit":1000,"value":MILE_WON,"label":"해외 일반 결제 기본 마일","keys":["overseas"],"rounding":"ceil"}]),
    HANA_WONDER: dict(
        issuer="하나카드", url="https://www.hanacard.co.kr/OPI42000000D.web?CD_PD_SEQ=16780",
        fee=12000, previous=0, excluded=EXCLUDED_PUBLIC, state="verified_base",
        note="원더카드 2.0 FREE 기본 제공 기준. 국내외 일반 신용 결제 0.7% 청구할인, 실적·한도 없음. 간편결제·지정 쿠팡·마트·시내교통은 조건부. 베이커리는 별도 입력 부재로 미합산. 해외 수수료 및 온가족·혜택플러스는 비교에서 제외. 외화 하나머니·무이자할부·공과금·임대료·상품권·상품권식 충전 등 제외.",
        parts=[{"unit":1000,"value":7,"label":"국내외 일반 신용 결제 기본 할인"}]),
    KA300: dict(
        issuer="현대카드", url="https://www.hyundaicard.com/upload/card/T_AZW-20240930-1342-70_%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_%EB%8C%80%ED%95%9C%ED%95%AD%EA%B3%B5%EC%B9%B4%EB%93%9C_300_V2.pdf#page=3",
        fee=300000, previous=500000, excluded=EXCLUDED_PUBLIC, knownTransit=True, state="verified_base",
        estimation_excluded=EXCLUDED_PUBLIC, note=KA_BASE_NOTE + " 해외와 국내 지정 업종은 각각 월 6천 마일, 직판은 연 3만 마일 우대 한도입니다(초과분 기본 적립).", parts=KA_PARTS_BASE),
    KAFIRST: dict(
        issuer="현대카드", url="https://www.hyundaicard.com/upload/card/T_AZW-20260320-1106-30_%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_%EB%8C%80%ED%95%9C%ED%95%AD%EA%B3%B5_Ed2_the%20First_V1.pdf#page=3",
        fee=800000, previous=500000, excluded=EXCLUDED_PUBLIC, knownTransit=True, state="verified_base",
        estimation_excluded=EXCLUDED_PUBLIC, note=KA_BASE_NOTE + " 해외와 국내 지정 호텔·백화점·골프 추가는 각각 월 6천 마일, 직판 추가는 연 5만 마일 한도(초과분 기본 적립)입니다.", parts=KA_PARTS_BASE),
    KA060: dict(
        issuer="현대카드", url="https://www.hyundaicard.com/upload/card/T_AZW-20260320-1106-30_%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_%EB%8C%80%ED%95%9C%ED%95%AD%EA%B3%B5_Ed2_060_V1.pdf#page=3",
        fee=60000, previous=500000, excluded=EXCLUDED_PUBLIC, knownTransit=True, state="verified_base",
        estimation_excluded=EXCLUDED_PUBLIC, note=KA_BASE_NOTE + " 적격 해외는 월 4천 마일, 직판은 연 2만 마일 우대 한도입니다(초과분 기본 적립).", parts=KA_PARTS_BASE),
    KA120: dict(
        issuer="현대카드", url="https://www.hyundaicard.com/upload/card/T_AZW-20260320-1106-30_%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_%EB%8C%80%ED%95%9C%ED%95%AD%EA%B3%B5_Ed2_120_V1.pdf#page=2",
        fee=120000, previous=500000, excluded=EXCLUDED_PUBLIC, knownTransit=True, state="verified_base",
        estimation_excluded=EXCLUDED_PUBLIC, note=KA_BASE_NOTE + " 적격 해외는 월 4천 마일, 직판은 연 2만 마일 우대 한도입니다(초과분 기본 적립).", parts=KA_PARTS_BASE),

    SHIN_SOL_TRAVEL: dict(
        issuer="신한카드", url="https://www.shinhancard.com/pconts/html/card/apply/credit/1227751_2207.html",
        fee=30000, previous=0, excluded=EXCLUDED_PUBLIC + ("transit", "telecom"), state="verified_base",
        note="해외겸용 Mastercard. 국내 대상 결제 0.5% 및 해외 대상 일시불 0.5%, 각각 월 5만 포인트. 통신요금은 적립 제외. 최대층은 주중 지정 배달·주말 지정 외식에 한해 국내 기본·추가 합계 한도를 적용합니다. 환전·수수료·라운지는 점수에 미합산.",
        parts=[
            {"unit":1000, "value":5, "label":"국내 기본 적립", "domesticOnly":True, "capUnits":10000},
            {"unit":1000, "value":5, "label":"해외 기본 적립", "keys":["overseas"], "scope":"overseas", "capUnits":10000},
        ]),
    SHIN_HIPOINT_PLUS: dict(
        issuer="신한카드", url="https://www.shinhancard.com/pconts/html/card/apply/credit/2013775_2207.html",
        fee=53000, previous=0, excluded=EXCLUDED_PUBLIC + ("transit",), state="verified_base",
        estimation_excluded=EXCLUDED_PUBLIC,
        note="해외겸용 기준. 국내·해외 일반 대상 결제 0.5/1/1.5/2%, 전월실적 50·100·150만원 경계, 월 통합 7만 포인트. 지정 생활 가맹점의 특별 적립과 첫해·리필 보너스는 모델에 넣지 않았습니다.",
        parts=[
            {"unit":1000, "value":5, "label":"일반 결제 기본 적립", "valueTiers":[[500000,10],[1000000,15],[1500000,20]],
             "capWon":70000},
        ]),
    SHIN_POINT_PLAN: dict(
        issuer="신한카드", url="https://www.shinhancard.com/pconts/html/card/apply/credit/1228747_2207.html",
        fee=23000, previous=400000, excluded=EXCLUDED_PUBLIC + ("transit","telecom"), state="verified_base",
        estimation_excluded=EXCLUDED_PUBLIC,
        shared_cap_tiers=[[400000,10000],[800000,30000],[1200000,50000]],
        note="해외겸용 VISA. 일반월에 국내 건별 최저 0.5%, 해외 일시불 1%. 묶음 한도는 전월 40/80/120만원에서 1만/3만/5만 포인트. 5·12월 증액, 결제건별 추가율과 주말·자동납부 혜택은 제외한 보수적 결과입니다.",
        parts=[
            {"unit":1000, "value":5, "label":"국내 기본 적립 하한", "domesticOnly":True, "previous":400000},
            {"unit":100, "value":1, "label":"해외 기본 적립", "keys":["overseas"], "previous":400000},
        ]),

    COUPANG_WOW: dict(
        issuer="KB국민카드", url="https://card.kbcard.com/CRD/DVIEW/HCAMCXPRICAC0076?cooperationcode=09293&mainCC=a",
        fee=20000, previous=0, excluded=EXCLUDED_PUBLIC + ("transit",), state="verified_base",
        note="상시 기준 쿠팡·쿠팡이츠·쿠팡플레이 2%(월 2만원), 그 밖 0.2%(월 2천원), 실적 없음. 쿠팡 대상액을 직접 입력해야 별도 2%를 계산합니다. 종료일·자격이 있는 이벤트 적립은 미반영합니다.",
        parts=[
            {"unit":100, "value":2, "label":"쿠팡 대상 결제 적립", "subset":"coupang", "capUnits":10000},
            {"unit":1000, "value":2, "label":"쿠팡 외 기본 적립", "excludeSubset":"coupang", "capUnits":1000},
        ]),
    SAMSUNG_GLOBAL: dict(
        issuer="삼성카드", url="https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1824",
        fee=20000, previous=0, excluded=EXCLUDED_PUBLIC + ("transit",), state="verified_base",
        note="Mastercard 기본 조건: 대상 국내 결제 0.5%, 해외 대상 결제 2%(통합 월 30만원), 무실적. 해외수수료 할인·삼성페이 해외 오프라인·생활 영역 특별 할인은 별도이므로 미반영합니다.",
        parts=[
            {"unit":1000, "value":5, "label":"국내 기본 할인", "domesticOnly":True},
            {"unit":100, "value":2, "label":"해외 기본 할인", "keys":["overseas"], "capUnits":150000},
        ]),

    SAMSUNG_MILEAGE: dict(
        issuer="삼성카드", url="https://www.samsungcard.com/home/Card/Cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1452",
        fee=49000, previous=0, excluded=EXCLUDED_PUBLIC, knownTransit=False, state="verified_base",
        note="해외겸용 AMEX 기준. 국내외 적격 결제 기본 마일과 별도로 최대층에 지정 백화점·주유·커피·편의점 추가 마일을 반영합니다. 택시는 월 합계에서 구분할 수 없어 추가 적립에 포함하지 않습니다.",
        parts=[{"unit": 1000, "value": MILE_WON, "label": "국내외 기본 마일리지", "rounding": "estimate"}]),
    AIR_ONE: dict(
        issuer="신한카드", url="https://www.shinhancard.com/pconts/html/card/apply/credit/1187901_2207.html",
        fee=None, previous=500000, excluded=EXCLUDED_PUBLIC + ("transit",), state="verified_base",
        note="적립 대상 국내 결제와 해외 일시불 기준. 해외 추가 적립은 월 2천 마일까지만 계산합니다. 항공·면세 특별 적립, 기간 한정 포인트와 미확인 신규 캐시백은 미반영합니다. 전월 실적에 아파트 관리비 등이 잡혀도 마일리지는 적립되지 않습니다.",
        parts=[
            {"unit":1000, "value":MILE_WON, "label":"국내외 기본 마일리지", "rounding":"half_up", "previous":500000},
            {"unit":1000, "value":MILE_WON, "label":"해외 추가 마일리지", "rounding":"half_up", "previous":500000, "keys":["overseas"], "capUnits":2000},
        ]),
    EVERY_MILE: dict(
        issuer="우리카드", url="https://m.wooricard.com/ai-data/cardDetail_standardEveryMileSkypass.html",
        fee=39000, previous=0, excluded=EXCLUDED_PUBLIC, knownTransit=False, state="verified_base",
        note="해외겸용 Mastercard 기준. 월 기본 적립과 해외 추가 적립을 각각 계산합니다. 추가 적립은 가족카드 포함 월 1천 마일 한도, 수수료 면제와 라운지는 피킹률에 미포함입니다.",
        parts=[
            {"unit":1000, "value":MILE_WON, "label":"국내외 기본 마일리지", "rounding":"half_up"},
            {"unit":1000, "value":MILE_WON, "label":"해외 추가 마일리지", "rounding":"half_up", "keys":["overseas"], "capUnits":1000},
        ]),
    NOL: dict(
        issuer="현대카드", url="https://www.hyundaicard.com/upload/card/T_AZG-20260323-1455-28_%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_NOL_V2_%EA%B3%B5%EC%8B%9C%EC%8B%A4%EC%9A%A9.pdf#page=4",
        fee=20000, previous=400000, excluded=EXCLUDED_PUBLIC, state="verified_base",
        estimation_excluded=EXCLUDED_PUBLIC + ("cafe","cvs","subscription","transit","dept","overseas"),
        note="해외 대상 결제 10%, 전월 인정액 40만·80만원 경계에서 월 5천·8천 NOL포인트 한도. 해외 원화 결제는 제외. 국내 지정 가맹점 적립은 미포함. 전월 인정액을 직접 입력하면 할인받은 결제 제외의 과도한 추정을 피할 수 있습니다.",
        parts=[{"unit":100, "value":10, "label":"해외 NOL 포인트", "keys":["overseas"],
                "previous":400000, "capTiers":[[400000,500],[800000,800]]}]),
    TRAVLOG: dict(
        issuer="하나카드", url="https://m.hanacard.co.kr/MKCDCM1000M.web?CD_PD_SEQ=16640",
        fee=20000, previous=0, excluded=EXCLUDED_PUBLIC, state="verified_base",
        note="Mastercard 신용결제 기준. 외화 하나머니 선불은 적립 제외. 해외 3%는 지정 항공·면세·여행과 월 5만 하나머니를 공유하며 초과분은 일반 1%(해외 수수료 별도). 최대층은 적격 국내 소비를 하나Pay 1.3%로 대체. 지정 가맹점·해외 초과분의 하나Pay 여부·건별 반올림은 별도 계산하지 않습니다.",
        parts=TRAVLOG_PARTS),
    TRAVLOG_PLUS: dict(
        issuer="하나카드", url="https://m.hanacard.co.kr/MKCDCM1000M.web?CD_PD_SEQ=18908",
        fee=20000, previous=0, excluded=EXCLUDED_PUBLIC, state="verified_base",
        note="Mastercard 신용결제 기준. 외화 하나머니 선불은 적립 제외. 해외 3%는 지정 항공·면세·여행과 월 5만 하나머니를 공유하며 초과분은 일반 1%(해외 수수료 별도). 최대층은 적격 국내 소비를 하나Pay 1.3%로 대체. 지정 가맹점·해외 초과분의 하나Pay 여부·건별 반올림은 별도 계산하지 않습니다.",
        parts=TRAVLOG_PARTS),
    VEGAS: dict(
        issuer="롯데카드", url="https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P15584-A15584",
        fee=20000, previous=0, excluded=EXCLUDED_PUBLIC + ("transit",), state="verified_base",
        note="적격 국내외 건별 최저 0.5%가 확정 비교의 하한입니다. 건별 10·30·50만원부터 1·1.5·2%; 월 통합 한도 10만원. 교통·공과금·관리비·세금·선불/상품권·무이자할부 등은 제외입니다.",
        parts=[{"unit":1000, "value":5, "label":"국내외 기본 할인 하한", "capUnits":20000}]),
    OPUS: dict(
        issuer="우리카드", url="https://m.wooricard.com/ai-data/cardDetail_TheOpusSilver.html",
        fee=150000, previous=0, excluded=EXCLUDED_PUBLIC + ("overseas",), knownTransit=False, state="verified_base",
        note="전월실적 없이 국내 적립 대상 1%. 실적·가맹점 조건이 있는 특별 적립·해외 적립과 선택형 바우처 등은 이 결과에 미포함합니다.",
        parts=[{"unit":100, "value":1, "label":"국내 기본 적립"}]),
    PARIS: dict(
        issuer="롯데카드", url="https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P14728-A14728",
        fee=20000, previous=0, excluded=EXCLUDED_PUBLIC + ("transit",), state="verified_base",
        note="국내외 기본 0.7%만 계산합니다. 지정 쇼핑몰 및 회원 자격에 따른 추가 할인은 일반 온라인 합계에서 계산하지 않습니다. 공과금·관리비·세금·교통·충전·상품권·무이자할부 등은 대상이 아닙니다.",
        parts=[{"unit":1000, "value":7, "label":"국내외 기본 할인"}]),
}

def normalized_amount(value):
    try:
        result = float(str(value).replace(",", "")) if value is not None else 0.0
    except (TypeError, ValueError):
        return 0.0
    return result if isfinite(result) and result > 0 else 0.0

def component_rows(card, spends, categories, counted, eligible_transit, qualified=None):
    eligible = {key: spends.get(key, 0) for key in categories if key not in card["componentExcluded"]}
    if card.get("knownTransit") is False and "transit" in eligible:
        eligible["transit"] = 0 if eligible_transit is None else min(eligible["transit"], eligible_transit)
    def subset(key):
        if key not in QUALIFIED_FIELDS:
            return 0
        return min(normalized_amount((qualified or {}).get(key)), sum(eligible.get(k, 0) for k in QUALIFIED_FIELDS[key][1]))
    rows = []
    for part in card["components"]:
        if counted < part.get("previous", 0):
            continue
        keys = part.get("keys", eligible)
        subtotal = sum(eligible.get(key, 0) for key in keys if not part.get("domesticOnly") or key != "overseas")
        if part.get("subset"):
            subtotal = subset(part["subset"])
        if part.get("excludeSubset"):
            subtotal = max(0, subtotal - subset(part["excludeSubset"]))
        if subtotal <= 0:
            continue
        value = part["value"]
        for minimum, tier_value in part.get("valueTiers", []):
            if counted >= minimum:
                value = tier_value
        capped_spend = min(subtotal, part.get("capSpend", subtotal))
        units = capped_spend / part["unit"]
        if part.get("rounding") == "half_up":
            units = floor(units + 0.5)
        elif part.get("rounding") == "floor":
            units = floor(units)
        elif part.get("rounding") == "ceil":
            units = ceil(units)
        limit = part.get("capUnits")
        for minimum, tier in part.get("capTiers", []):
            if counted >= minimum:
                limit = tier
        cap = part.get("capWon") if limit is None else limit * value
        if cap is not None:
            cap = round(cap, 8)
        if part.get("capSpend") is not None:
            cap = part["capSpend"] / part["unit"] * value
        gain = units * value if cap is None else min(units * value, cap)
        rows.append({"key":"component", "label":part["label"], "spend":subtotal, "rate":value / part["unit"] * 100,
                     "cap":cap, "capAssumed":False, "gain":gain,
                     "basis":"카드사 공식 기본 조건 · 적용 대상 결제만" + (" · 마일은 월 단위 반올림" if part.get("rounding") == "half_up" else " · 청구 구분별 마일 올림" if part.get("rounding") == "ceil" else "")})
    shared_cap = None
    for minimum, cap in card.get("componentSharedCapTiers", []):
        if counted >= minimum:
            shared_cap = cap
    if shared_cap is not None:
        total = sum(r["gain"] for r in rows)
        if total > shared_cap:
            for row in rows:
                row["gain"] *= shared_cap / total
        for row in rows:
            row["groupCap"] = shared_cap
    return rows
