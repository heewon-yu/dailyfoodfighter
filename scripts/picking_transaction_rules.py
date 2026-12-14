"""Issuer-backed conditional calculators for transactions confirmed by the visitor.

Each declared amount must already be in exactly one category in the monthly total.
The rules do not infer merchant/product eligibility from category names.
"""
import re
from math import floor

from card_picking_data import CATEGORIES
from picking_point_values import MILE_WON

DET_NEED = "needs_detail"
DET_INVALID = "invalid_detail"
DET_UNMET = "unmet"
DET_READY = "calculated"

SEVEN = "카드의정석2 7CORE"
OIL = "신한카드 Deep Oil"
STORE = "신한카드 Deep Store"
TMONEY = "티머니 Pay & GO 신한카드"
ROUTINE = "카드의정석2 ROUTINE"
ALPHAS = "알파벳카드S"
ALPHAR = "알파벳카드R"
ALPHAH = "알파벳카드H"
ALPHAO = "알파벳카드O"
ALPHAB = "알파벳카드B"
KBANK_HIDDEN = "BC 바로 케이뱅크 히든카드"

NH_DISCOUNT = "zgm 할인카드"
NH_PLAY = "zgm.play카드"
NH_FLEX = "올바른 FLEX 카드"
NH_BD = "별다줄카드"
NH_STREAMING = "zgm.streaming카드"
NH_EASY = "zgm Easy"
NH_JAPAN = "zgm.일본여행중 카드"
IBK_IALL = "I-ALL"
IBK_POINT = "IBK포인트(신용)"
IBK_POINT38 = "IBK포인트3.8 (신용)"
IBK_IMILE = "I-Mileage (대한항공)"
TX_VEGAS = "디지로카 Las Vegas"
TX_LONDON = "디지로카 London"
BC_SEVEN_FLEX = "신세계 BC 바로 SEVEN FLEX"
BC_ALL = "모두의카드"
BC_ONOFF = "BC 바로 On&Off 카드"
ZERO_UP = "현대카드 ZERO Up(할인형)"
LOCA365 = "LOCA 365 카드"
LOCA_EAT = "LOCA LIKIT Eat"
LOCA_PLAY = "LOCA LIKIT Play"
SAMSUNG_WELFARE = "국민행복 삼성카드 V2"
MONIMO_PAY = "모니모페이카드"
SAMSUNG_SIMPLE = "삼성 iD SIMPLE 카드"
LINE_FRIENDS = "네이버페이 라인프렌즈 신한카드"

def group(key, category, label, rate=10, **kw):
    return dict(key=key, category=category, label=label, rate=rate, **kw)

OIL_SPEND = [[300000, 150000], [700000, 300000]]
SEVEN_CAP = [[500000, 4000], [1000000, 6000], [2000000, 12000]]

ROUTINE_CAP = [[500000,5000],[1000000,10000]]
ALPHA_BASIC = [[400000,10000],[800000,20000],[1200000,35000]]
ALPHA_PLUS = [[400000,5000],[800000,10000],[1200000,15000]]
ALPHA_PLUS_LIMIT = [[400000,5000]]
ALPHA_EVERYDAY = [
    group("cafe","cafe","카드사 지정 커피전문점 직접 결제",5,pool="plus",capTiers=ALPHA_PLUS_LIMIT),
    group("cvs","cvs","카드사 지정 편의점 직접 결제",5,pool="plus",capTiers=ALPHA_PLUS_LIMIT),
    group("transit","transit","대상 대중교통 결제",5,pool="plus",capTiers=ALPHA_PLUS_LIMIT),
]
ALPHA_BILLS = [
    group("tel","telecom","대상 이동통신 자동납부",5,pool="plus",capTiers=ALPHA_PLUS_LIMIT),
    group("rent","rent","아파트관리비 자동납부",5,pool="plus",capTiers=ALPHA_PLUS_LIMIT),
    group("gas","utility","도시가스 자동납부",5,pool="plus",capTiers=ALPHA_PLUS_LIMIT),
]
def hyundai_alpha(id, url, basic, plus):
    return dict(id=id, fee=15000, issuer="현대카드", minPrior=400000,url=url,
        notes="기본형 본인 카드. 카드사에 등록된 지정 대상과 승인 경로를 확인한 거래만 입력합니다. 기본·추가 혜택을 받은 결제는 전월 이용액에서 제외됩니다. 발급 직후·연간 보너스는 월 피킹률에 넣지 않습니다.",
        pools={"base":{"gainTiers":ALPHA_BASIC},"plus":{"gainTiers":ALPHA_PLUS}},
        groups=[dict(g,pool="base") for g in basic]+plus)

WELFARE_AREA = [[0,0],[300000,4000],[600000,8000],[1000000,16000]]
WELFARE_TOTAL = [[0,0],[300000,10000],[600000,20000],[1000000,40000]]

def welfare_group(key, cat, label, pool):
    return group(key,cat,label,7,pool=pool,requiresPrior=True)

def lotte_likit_variant(id, product_code, groups, detail):
    return dict(id=id, issuer="롯데카드", fee=10000, minPrior=400000, gracePrior=400000,
        url="https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=" + product_code,
        capTiers=[[400000,13000]], groups=groups,
        notes="전월 이 카드 인정액 40만원 이상, 대상 거래 60%에 모든 혜택 합산 월 1만3천원(본인·가족 합산). 최초 발급월과 다음 달은 실적 면제. 전월 인정액은 할인받은 거래 전액과 세금·공과금·관리비·등록금·대중교통·택시·상품권·선불 충전·무이자할부 등 롯데카드 제외액을 뺀 값. 다른 결제일 할인과 겹친 거래는 큰 혜택만 적용되므로 이미 다른 큰 할인이 적용된 거래는 입력하지 마세요. " + detail)

BC_ONOFF_AREA = [[300000,5000],[600000,10000],[900000,15000]]
BC_ONOFF_TOTAL = [[300000,10000],[600000,20000],[900000,35000]]
def digiroca_eligible_groups(key, label, rate, **options):
    return [group(key+"_"+cat["key"],cat["key"],label+" · "+cat["label"],rate,**options)
            for cat in CATEGORIES if cat["key"] not in {"rent","utility","tax","transit"}]

NH_STANDARD_CATS = [c for c in CATEGORIES if c["key"] not in {"rent","utility","tax","overseas"}]
NH_ONLINE_CATS = {"online","general","delivery","telecom","subscription","cafe","cvs","dining","dept","mart","fuel","transit"}
NH_JAPAN_SPECIAL = [
    ("air","general","대한항공·아시아나·제주항공·진에어·티웨이·에어서울 직접 항공권"),
    ("air_online","online","대상 항공사 공식 웹·앱에서 직접 구입한 항공권"),
    ("duty","dept","신라·롯데·동화·신세계·현대 오프라인 면세점"),
    ("shops","online","쿠팡·티몬·위메프·SSG.COM·G마켓·옥션·11번가·농협몰"),
    ("dept","dept","신세계·롯데·현대·갤러리아·AK 오프라인 백화점"),
    ("mart","mart","이마트·홈플러스·롯데마트·하나로클럽·마트 오프라인"),
]
NH_DISCOUNT_GROUPS = [
    group("management","rent","아파트관리비 월 자동납부",10,life="bills"),
    group("home_bills","utility","주택용 전기·도시가스 월 자동납부",10,life="bills"),
    group("mobile","telecom","SKT·KT·LGU+ 휴대폰 자동납부(알뜰폰·인터넷·TV 제외)",10,life="mobile",baseRate=1),
    group("grocery","online","쿠팡·컬리·오아시스마켓 대상 결제·멤버십",10,life="grocery",baseRate=1),
    group("grocery_nh","online","위 새벽배송 대상 거래 중 NH pay 국내 온라인 승인",10,life="grocery",baseRate=2),
    group("mart","mart","하나로클럽·마트·이마트·홈플러스·롯데마트 직접 현장 결제",10,life="mart",baseRate=1),
    group("insurance","general","등록된 생명·손해보험 업종",10,life="insurance",baseRate=1),
    group("pets","general","등록된 동물병원·반려동물 업종",10,life="pets",baseRate=1),
    group("stream","subscription","유튜브 프리미엄·넷플릭스·티빙·웨이브 공식 정기결제",30,life="stream",baseRate=1),
    group("foreign","overseas","해외겸용 카드의 할인 대상 해외 승인",0,baseRate=2),
] + [
    group("base_"+cat["key"],cat["key"],"그 외 국내 할인 대상 거래 · "+cat["label"],0,baseRate=1)
    for cat in CATEGORIES if cat["key"] not in {"rent","utility","tax","overseas","transit"}
] + [
    group("nh_"+cat["key"],cat["key"],"국내 온라인 NH pay 할인 대상 거래 · "+cat["label"],0,baseRate=2)
    for cat in CATEGORIES if cat["key"] not in {"rent","utility","tax","overseas","transit"}
]
MOVING_PLAY = "MOVING카드 PLAY모드"
MOVING_LIFE = "MOVING카드 LIFE모드"
MOVING_GLOBAL = "MOVING카드 GLOBAL모드"
MOVING_URL = "https://m.hanacard.co.kr/leaflet/15/15729_20260608.pdf"
MOVING_SUB = "지정 스트리밍·멤버십 공식 월 자동결제(간편결제·인앱·충전 제외)"
MOVING_MART = "지정 이마트·트레이더스·롯데마트·하나로마트·GS더프레시·롯데슈퍼·이마트에브리데이·노브랜드 현장"
MOVING_SHOP = "쿠팡·네이버플러스스토어·SSG닷컴·컬리·오아시스 공식 결제(오아시스 현장 포함)"
MOVING_FUEL = "SK·GS·S-OIL·HD현대오일뱅크·알뜰주유소 직접 주유/LPG"
def moving_area(key, cat, label, rate, pool=None):
    return group(key,cat,label,rate,pool=pool,roundHalfUp=True)

def moving_streak(key, cat, label, rate, pool=None):
    return [moving_area(key, cat,label+" · 기본 적립일",rate,pool),
            moving_area(key+"_double",cat,label+" · 2배 적용일",rate*2,pool)]

def moving_rule(mode, page, groups, pools, prior=500000):
    intro = ("해외겸용 신용카드, 한 달 내내 같은 모드 기준. 카드사에서 확인한 2배 적용일의 거래만 2배 칸에 입력하세요. "
             "연속 3일을 채운 다음 날부터 적용하며 같은 거래를 중복 입력하지 마세요. 무이자할부, 세금·충전 등 서비스 제외 거래는 빼세요. ")
    return dict(id="hana-moving-"+mode, issuer="하나카드", fee=20000, minPrior=prior,
        **({"gracePrior":500000, "graceActualPrior":True} if prior else {"noPriorInput":True}),
        url=MOVING_URL+"#page="+str(page), rankFamily="hana-moving",
        groups=groups,pools={name:{"gainTiers":[[prior,cap]]} for name,cap in pools.items()},
        notes=intro + ("실적 50만원, 발급 유예 등록 다음 달 말일까지. 이 모드에서 적립받은 결제 전체와 공과금·주택관리비·등록금·상품권·충전 등은 전월실적에서 제외."
             if prior else "전월실적 없음. 해외는 외화 하나머니가 아닌 해외겸용 신용 결제만; 수수료 면제 금액은 순위에 별도 합산하지 않습니다."))

MOVING_PLAY_GROUPS = (
    moving_streak("coffee","cafe","스타벅스·커피빈·이디야·투썸·메가MGC·컴포즈 직접 결제",30,"coffee")
    + moving_streak("cvs","cvs","GS25·CU·이마트24·세븐일레븐 현장",10,"cvs")
    + [moving_area("shop","online","쿠팡·네이버플러스스토어·SSG닷컴·컬리·G마켓·옥션·11번가 공식",10,"shop"),
       moving_area("delivery","delivery","쿠팡이츠·배달의민족·요기요 공식",10,"delivery"),
       moving_area("fashion","online","무신사·W컨셉·SSF·29CM·지그재그 공식",10,"fashion"),
       moving_area("sub","subscription",MOVING_SUB,30,"sub")])
MOVING_LIFE_GROUPS = (
    moving_streak("shop","online",MOVING_SHOP,10,"shop")
    + moving_streak("mart","mart",MOVING_MART,10,"mart")
    + [moving_area("clinic","general","병·의원·약국 현장(보건소·동물병원 제외)",10,"clinic"),
       moving_area("academy","general","지정 입시·보습·외국어·예체능 학원 현장",10,"academy"),
       moving_area("management","rent","아파트관리비 자동납부",10,"bills"),
       moving_area("utility","utility","한국전력·지역 도시가스 대상 자동납부",10,"bills"),
       moving_area("tel","telecom","SKT·KT·LG U+ 대상 자동납부",10,"bills"),
       moving_area("gas","fuel",MOVING_FUEL,10,"fuel"),
       moving_area("ev","fuel","하나 제휴 전기차 충전소 대상 현장·등록 결제",30,"fuel"),
       moving_area("sub","subscription",MOVING_SUB,30,"sub")])
MOVING_GLOBAL_GROUPS = [
    candidate
    for key,cat,label in [
      ("pay","online","하나·삼성·네이버·카카오·페이코 국내 온라인 결제"),
      ("shop","online",MOVING_SHOP),
      ("mart","mart",MOVING_MART),
      ("cvs","cvs","GS25·CU·이마트24·세븐일레븐 현장"),
      ("gas","fuel",MOVING_FUEL),
      ("air","general","대한항공·제주·진에어·티웨이 직접 결제"),
      ("travel","general","호텔스닷컴·아고다·익스피디아·트립닷컴·하나투어 대상 직접 결제"),
      ("duty","dept","신세계·롯데·신라·현대면세점 직접 결제")]
    for candidate in moving_streak(key,cat,label,1,"domestic")
] + [moving_area("foreign","overseas","해외겸용 해외 신용 결제",2,"foreign")]

MOVING_ALLDAY = "MOVING카드 ALLDAY모드"
MOVING_ONLINE = "MOVING카드 ONLINE모드"
def moving_base(pay_rate):
    return [item for c in CATEGORIES if c["key"] not in {"tax","rent","utility"}
        for item in moving_streak("base_"+c["key"],c["key"],"일반 적립 대상 "+c["label"],0.5)
        + (moving_streak("pay_"+c["key"],c["key"],"하나·삼성·네이버·카카오·페이코 온라인 적립 대상 "+c["label"],pay_rate,"pay")
            if c["key"] not in {"transit","overseas","fuel"} else [])]

def moving_with_base(mode,page,rate,cap,groups,pools):
    result = moving_rule(mode,page,groups + moving_base(rate),{**pools,"pay":cap},prior=0)
    result["notes"] = ("해외겸용 신용카드, 한 달 내내 같은 모드 기준. 일반·간편결제는 카드사에서 확인한 2배 적용일을 나눠 입력하세요. "
       "특별 적립 한도 소진 뒤 발생한 거래만 일반·간편결제로 다시 분류하고 각 거래는 한 번만 입력하세요. "
       "전월 인정액 산정 시 특별 적립 결제는 포함되지만 세금·공과금·등록금·임대료·충전 등은 제외합니다. "
       "해외 외화 하나머니 결제·무이자할부는 적립 대상이 아닙니다. ")
    return result

def moving_online_group(key, cat, label, pool):
    return dict(moving_area(key,cat,label,50,pool),minPrior=500000)

MOVING_ONLINE_RULE = moving_with_base("online",5,1.5,30000,[
    moving_online_group("ai","subscription","ChatGPT·Claude·Perplexity 공식 구독","ai"),
    moving_online_group("digital","subscription",MOVING_SUB,"digital"),
    moving_online_group("taxi","transit","카카오T·UT 공식 앱 및 택시업종 현장","taxi"),
    moving_online_group("food_cafe","cafe","스타벅스 지정 결제","food"),
    moving_online_group("food","dining","지정 패스트푸드 직접 결제","food")
    ],{"ai":10000,"digital":5000,"taxi":5000,"food":5000})
MOVING_ONLINE_RULE.update(gracePrior=500000,graceActualPrior=True,noPriorInput=False,
    priorText="일반 0원 / 지정 적립 50만원",
    notes=MOVING_ONLINE_RULE["notes"] + "특별 적립은 전월 인정액 50만원 이상(최초 등록일부터 다음 달 말일까지 유예)이며, 일반·온라인 간편결제는 실적 조건이 없습니다.")

MOVING_ALLDAY_RULE = moving_with_base("allday",4,1,20000,[
    moving_area("shop","online",MOVING_SHOP,2,"special"),
    moving_area("mart","mart",MOVING_MART,2,"special"),
    moving_area("dept","dept","신세계·현대·롯데백화점 직접 현장",2,"special"),
    moving_area("delivery","delivery","쿠팡이츠·배달의민족·요기요 공식",2,"special"),
    moving_area("transit","transit","버스·지하철(시외·고속·철도 제외)",3,"special"),
    moving_area("taxi","transit","카카오T·UT 공식 앱 및 택시업종 현장",3,"special"),
    ],{"special":50000})
JADE_CLASSIC = "JADE Classic"
JADE_PRIME = "JADE Prime"
JADE_FIRST = "JADE First"
JADE_CENTUM = "JADE First Centum"
def jade_base(id,fee,url,domestic_only):
    is_tiered = domestic_only
    groups = [group("ordinary_"+c["key"],c["key"],"기본 적립 대상 "+c["label"],1,
                   roundHalfUp=True,rateTiers=[[2000000,1.5]] if is_tiered else [])
              for c in CATEGORIES if c["key"] not in {"tax","rent","utility"} and
              (not domestic_only or c["key"] != "overseas")]
    terms = ("해외겸용 연회비 기준. 일반 적립 대상 결제만 건별로 입력하세요. "
             "무이자할부·부동산임대료·세금·공과금·관리비·등록금·상품권·선불 충전 등 제외. "
             "바우처·특별 적립·다른 영역과 중복되는 결제는 기본 적립과 합산하지 않습니다. ")
    if is_tiered:
        terms += ("국내 일반 결제 기준. 전월 인정액 200만원 미만 1% 무제한, 이상 1.5% 구간 월 10만 하나머니. "
                  "약관상 기본·특별 등 해당 한도를 모두 소진한 후의 1% 적립은 이 기본 구간 계산과 구분하며 세부 보강 대상입니다.")
    else:
        terms += "국내외 기본 적립률 1%, 실적·월 적립 한도 없음."
    return dict(id=id,issuer="하나카드",fee=fee,url=url,groups=groups,minPrior=0,
        noPriorInput=not is_tiered,priorText="200만원부터 기본 적립률 변경" if is_tiered else "없음",
        benefitStatus="verified_base",capTiers=[[2000000,100000]] if is_tiered else [],notes=terms)

KB_HERITAGE_SMART = "HERITAGE Smart [대한항공 마일리지형]"
KB_HERITAGE_GROUPS = [
    group("ordinary_"+c["key"],c["key"],"납부한 적립 대상 "+c["label"],
          MILE_WON/5 if c["key"] == "overseas" else MILE_WON/10,   # 1마일/1,000원(해외 500원) → %
          mileUnit=500 if c["key"] == "overseas" else 1000)
    for c in CATEGORIES if c["key"] not in {"tax","rent","utility"}
]

HYUN_NAVER3 = "네이버 현대카드 Edition3"
HYUN_M = "현대카드M"
HYUN_SUMMIT = "현대카드 Summit"

def hyundai_point_base(id, fee, url, prior, bp, mpoint, special):
    label = ("M포인트 1.5% 기본 적립 · H-Coin 차감가로 환산" if mpoint else
             "네이버페이포인트 0.5% 기본 적립")
    return dict(id=id, issuer="현대카드", fee=fee, url=url, minPrior=prior, gracePrior=prior,
        benefitStatus="verified_base",
        groups=[group("ordinary_"+c["key"],c["key"],"적립 대상 "+c["label"],bp/100,
                      pointBasis=bp,pointValue=[2,3] if mpoint else [1,1])
                for c in CATEGORIES if c["key"] not in {"tax","rent","utility"}],
        notes=f"직전 월 인정액 {prior//10000}만원 이상 또는 신규 등록월~익월 유예. {label}, 기본 한도 없음. 전월 1일~말일 카드사 인정액으로 입력. "
             "국내외 적격 매입을 건별로 입력하세요. 공과금·임대료·학비·상품권·충전·고속도로/하이패스/고속버스·수수료·무이자할부·타 할인 적용액 등 약관상 제외. "
             + special)

HYUN_GREEN4 = "the Green Edition4"
HYUN_PURPLE = "현대카드 the Purple"

purple_m = hyundai_point_base("hyundai-purple-tpe4",1000000,
    "https://www.hyundaicard.com/cpc/cr/CPCCR0201_01.hc?cardWcd=TPE4",500000,150,True,
    "Visa Infinite. 적립 유형은 택1: M포인트는 2/3원, 대한항공 1마일은 비교용 10원으로만 환산합니다. "
    "스카이패스는 1천원당 1마일을 결제 건별 반올림합니다. 연간 바우처는 조건이 달라 자동 합산하지 않습니다.")
purple_sky = [
    dict(g, key=g["key"].replace("ordinary_", "skypass_"), label="대한항공형: "+g["label"],
         rate=0.1,pointBasis=10,pointValue=[MILE_WON,1])
    for g in purple_m["groups"]
]
purple_point = [dict(g,label="M포인트형: "+g["label"]) for g in purple_m["groups"]]
purple_rule=dict(purple_m, groups=purple_point+purple_sky,
    choiceGroups=[[g["key"] for g in purple_point],[g["key"] for g in purple_sky]], noLegacyVoucher=True)

SAMSUNG_TAPTAP_O = "삼성카드 taptap O"
SAMSUNG_SELECT_ALL = "삼성 iD SELECT ALL 카드"
SAMSUNG_SELECT_ON = "삼성 iD SELECT ON 카드"
SAMSUNG_SELECT_UP = "삼성 iD SELECT UP 카드"
SAMSUNG_ID_FIRST = "THE iD. 1st"
SHIN_ACE = "신한카드 The ACE BLUE LABEL"
SHIN_DISCOUNT_PLUS = "신한카드 Discount Plan+"

SAMSUNG_BASIC_EXCLUDED = "무이자할부·이미 카드 할인이 적용된 거래·상품권·기프트/선불 구매와 충전은 제외. 국내 일반 기본혜택은 공과금·4대보험·세금·교육비·임대료·후불교통·택시·고속버스·통행료·일부 의약품/유류 대금 등도 제외합니다."
def samsung_basic(id, code, fee, notes, domestic=0, foreign=0, prior=0):
    fields = [group("dom_"+c["key"],c["key"],"국내 일반 기본혜택 적격 "+c["label"],domestic)
              for c in CATEGORIES if domestic and c["key"] not in {"overseas","rent","utility","tax","transit"}]
    if foreign:
        fields.append(group("abroad","overseas","적격 해외 가맹점 승인 결제",foreign))
    return dict(id=id,issuer="삼성카드",fee=fee,minPrior=prior,
        **({"gracePrior":prior} if prior else {"noPriorInput":True,"priorText":"없음"}),
        url="https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code="+code,
        benefitStatus="verified_base",groups=fields,notes=notes+" "+SAMSUNG_BASIC_EXCLUDED)

def eligible_group_set(excluded=()):
    return [group("eligible_"+c["key"],c["key"],"카드사 인정 대상 "+c["label"],0)
            for c in CATEGORIES if c["key"] not in excluded]

SAMSUNG_TAP_NAVER = "네이버페이 taptap"
SAMSUNG_THE_ONE = "THE 1 (스카이패스)"
SAMSUNG_KPASS = "K-패스 삼성카드"
AMEX_GREEN = "American Express® Green Card Edition2"
AMEX_GOLD = "American Express® Gold Card Edition2"
AMEX_PLATINUM = "American Express The Platinum Card® Edition2"

def hyundai_mr_base(id, fee, url, name, *, overseas_in_max=False):
    return dict(id=id,issuer="현대카드",fee=fee,url=url,minPrior=500000,gracePrior=500000,
        benefitStatus="verified_base",noLegacyVoucher=True,
        groups=[group("mr_"+c["key"],c["key"],"기본 MR 적격 매입 "+c["label"],.1,pointBasis=10,pointValue=[10,1])
                for c in CATEGORIES if c["key"] not in {"tax","utility","rent"}],
        notes=f"{name} Edition2. 직전 월 인정 50만원 이상 또는 최초 발급월과 다음 달, 건별 1천원당 1 MR을 소수점 반올림, 한도 없음. "
             "카드사의 연회비 환불 정산에 쓰는 1 MR=10원은 비교 기준일 뿐 현금화가나 사용처별 가치가 아닙니다. 국세·공과금·관리비·전기·가스·교육비·4대보험·상품권·충전·통행료·하이패스·고속버스·카드사 할인·무이자할부 및 해외 수수료 제외. "
             + ("월 비교의 최대층에는 외화 직접 결제 해외 우대만 반영합니다. 국내 특급호텔·여행/항공·골프·면세와 바우처는 미산정합니다."
              if overseas_in_max else "우대 영역은 기본 하한 1 MR만 보여주며 우대와 바우처는 별도입니다."))

WOORI_SHOPPER = "THE SHOPPER"
WOORI_MILEPOINT = "카드의정석2 MILE&POINT"

HANA_TRAVLOG_SKY = "트래블로그 SKYPASS 신용카드"
SHIN_ANNIVERSE = "신한카드 처음(ANNIVERSE)"
ANNI_TRAVEL = [[300000,5000],[500000,10000],[1000000,20000]]
NH_CLASSY_TRAVEL = "클래시 트래블카드"

WOORI_ALL_PREMIUM = "ALL 우리카드 Premium"
SHIN_BONVOY_BEST = "메리어트 본보이™ 더 베스트 신한카드"
SAMSUNG_BONVOY_PRESTIGE = "메리어트 본보이 더 프레스티지™ 삼성카드"
SAMSUNG_ID_PLATINUM = "THE iD. PLATINUM(포인트)"
LOTTE_HILTON_AMEX = "힐튼 아너스 아멕스"
LOTTE_HILTON_PREMIUM = "힐튼 아너스 아멕스 프리미엄"

def lotte_hilton(id, code, fee, foreign_points):
    return dict(id=id,issuer="롯데카드",fee=fee,minPrior=0,noPriorInput=True,priorText="없음",
        url="https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC="+code,
        benefitStatus="verified_base",manualVoucherOnly=True,
        extraField=dict(key="point_won_100",label="힐튼 100포인트 비교 가치(원)",placeholder="사용 예정 숙박 기준으로 직접 입력",min=1,max=100000),
        pointCarry=dict(unit=1500,pointCount=2,pointValueKey="point_won_100"),
        groups=[group(g["key"],g["category"],"힐튼 기본 적립 적격 "+g["label"],(foreign_points if g["category"]=="overseas" else 2)/15,
                      pointUnit=1500,pointCount=foreign_points if g["category"]=="overseas" else 2,
                      pointValueKey="point_won_100",pointMode="unit_carry",minAmount=1500)
                for g in eligible_group_set(("tax","rent","utility","transit"))],
        notes=f"아멕스 해외겸용 연회비 {fee:,}원. 적격 국내 1,500원당 2P, 해외 {foreign_points}P, 실적·한도 없음. 건별 완성 단위 먼저 적립하고, 1,500원 이상 거래의 절사 잔액을 월 합산하여 1,500원 단위로 올려 기본 2P 적용. "
              "비교 금액은 입력한 100포인트 가치로 환산(해지 시 환수 단가는 현금가가 아님). 세금·공과금·관리비·임대료·학비·택시·대중교통·통행료·무이자할부·현금성 상품권/충전 등 제외. "
              "국내 힐튼·항공·면세 특별 적립, 숙박권·등급은 미합산.")

KB_BEV5_SKY = "BeV V카드(스카이패스형)"
HYUN_MOBILITY_PLATINUM = "Hyundai Mobility(모빌리티) Platinum"
SAMSUNG_KAKAOPAY = "카카오페이 신용카드"
TX_CARDS = {
    SAMSUNG_KAKAOPAY:samsung_basic("samsung-kakaopay-aap1712","AAP1712",10000,
        "Visa 1만원(국내전용 동일). 일반 적격 국내 및 해외 가맹점 1% 카카오페이포인트, 실적·한도 없음. 전표 접수 다음 날 적립. 간편결제/키오스크 전용 번호로 승인된 일부 거래 제외. 카카오페이 결제·카카오톡 선물하기·통신·스트리밍 추가는 별도이며 기본 적립에 얹지 않습니다.",
        domestic=1,foreign=1),
    KB_BEV5_SKY:dict(id="kb-bev5-skypass-09306",issuer="KB국민카드",fee=300000,minPrior=500000,gracePrior=500000,
        url="https://card.kbcard.com/CRD/DVIEW/HCAMCXPRICAC0076?cooperationcode=09306",
        benefitStatus="verified_base",
        groups=[group(prefix+g["key"],g["category"],label+" 기본적립 적격 "+g["label"],rate,
                      mileUnit=1500,mileFactor=rate,pool="base")
                for prefix,label,rate in (("weekday_","월~목",1.2),("weekend_","금~일",1.5))
                for g in eligible_group_set(("tax","utility"))],
        pools={"base":{"gainTiers":[[500000,300000]]}},
        notes="Mastercard 30만원(K-World UPI 29만5천원). 전월 인정액 50만원, 최초 등록월~익월 유예. 납부 완료한 적격 건의 금액을 1,500원 단위로 반올림하고 기본 비교 단가 월~목 1.2 / 금~일 1.5마일 적용, 월 합산 3만 마일 한도. "
              "1마일=10원 비교값이며, 최종 항공사 정수 조정은 별도입니다. 세금·공과금·학비·상품권/충전·무이자할부·수수료는 적립 제외. 전월 실적의 별도 무승인 제외건도 확인하세요. 지정 특별 적립과 쿠폰은 미합산."),
    HYUN_MOBILITY_PLATINUM:dict(id="hyundai-mobility-platinum-hmhcp",issuer="현대카드",fee=70000,minPrior=500000,thresholdIsCurrent=True,
        priorText="당월 인정액 50만/200만원",
        url="https://www.hyundaicard.com/docfiles/cms/bnft/bnftInfo/hyundaikia/MOBEN029200_02.html",
        benefitStatus="verified_base",
        groups=[group(g["key"],g["category"],"기본 적립 적격 "+g["label"],1,rateTiers=[[2000000,1.5]])
                for g in eligible_group_set(("tax","rent","utility"))],
        notes="Visa/Amex 7만원. 전월이 아니라 당월 카드 인정액 50만원 미만 기본 적립 없음, 50만원 이상 200만원 미만 1%, 200만원 이상 1.5%, 적립한도 없음. 블루멤버스 1P=적격 사용 1원. "
              "이 카드의 당월 합산 기준액을 입력하세요. 세금·공과금·관리비·학비·수수료·현금성 결제·적립 제외 무이자/타 할인 이용 등 공식 제외금을 빼세요. 차량유지/모빌리티 추가와 신차·중고차 특별 적립 미합산."),
    LOTTE_HILTON_AMEX:lotte_hilton("lotte-hilton-amex-p14733","P14733-A14733",250000,4),
    LOTTE_HILTON_PREMIUM:lotte_hilton("lotte-hilton-premium-p14735","P14735-A14735",500000,8),
    SAMSUNG_ID_PLATINUM:samsung_basic("samsung-id-platinum-aap1874","AAP1874",30000,
        "Mastercard 3만원(국내전용 동일). 적격 국내 1.2%, 해외 1.5% 빅포인트(1P=1원), 전월 적격 50만원, 발급월~익월 유예, 적립한도 없음. 선택 주말/쇼핑 추가 0.2%는 미합산.",
        domestic=1.2,foreign=1.5,prior=500000),
    SAMSUNG_BONVOY_PRESTIGE:dict(id="samsung-bonvoy-prestige-aap1908",issuer="삼성카드",fee=1000000,minPrior=0,noPriorInput=True,priorText="없음",
        url="https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1908",
        benefitStatus="verified_base",manualVoucherOnly=True,
        extraField=dict(key="point_won_100",label="본보이 100포인트 비교 가치(원)",placeholder="사용 예정 숙박 기준으로 직접 입력",min=1,max=100000),
        groups=[group(g["key"],g["category"],"본보이 기본적립 적격 "+g["label"],2/15,pointUnit=1500,pointCount=2,pointValueKey="point_won_100")
                for g in eligible_group_set(("tax","rent","utility","transit"))],
        notes="Visa Infinite·국내전용 연회비 100만원. 적격 국내외 거래마다 1,500원당 2 본보이P 반올림, 실적·한도 없음. 현금가가 고정되지 않아 입력한 100포인트 가치만 비교에 사용. "
              "무이자할부·삼성 다른 행사·세금·공과금·4대보험·임대료·학비·후불교통/택시/고속버스/통행료·상품권/충전·수수료·일부 의약품/유류 전용 대금 등 공식 제외건은 입력하지 마세요. "
              "특별 추가 적립과 연간 숙박권은 기본 점수에 미합산. 기프트 숙박권은 첫해 연 1,200만원·이후 연 2,400만원 조건이 있습니다."),
    SHIN_BONVOY_BEST:dict(id="shinhan-bonvoy-best-1200288",issuer="신한카드",fee=267000,minPrior=0,noPriorInput=True,priorText="기본 없음",
        url="https://www.shinhancard.com/pconts/html/card/apply/premium/1200288_2205.html",
        benefitStatus="verified_base",noLegacyVoucher=True,
        groups=[group(g["key"],g["category"],"본보이 기본적립 적격 국내 "+g["label"],0)
                for g in eligible_group_set(("tax","rent","utility","overseas"))],
        extraField=dict(key="point_won_100",label="본보이 100포인트 비교 가치(원)",placeholder="사용 예정 숙박 기준으로 직접 입력",min=1,max=100000),
        aggregateBenefit=dict(unit=1000,label="본보이 기본 1P/1,000원 · 월 합계 반올림",valuationDivisor=100),
        notes="Visa 26만7천원(국내전용 26만4천원). 특별 적립 대상이 아닌 적격 국내 일시불·할부 총 청구금액을 1,000원으로 나눈 뒤 반올림하여 기본 적립합니다. "
              "고정 현금가가 없어 입력한 본보이 100포인트 원화 가치만 비교에 사용합니다. 세금·공과금·관리비·4대보험·학비·상품권/충전·무이자할부·신한 중복 할인 적용 거래 등 제외. "
              "해외·지정 메리어트/항공/택시/카페 특별 적립, 연간 보너스와 숙박권은 미합산."),
    WOORI_ALL_PREMIUM:dict(id="woori-all-premium-103188",issuer="우리카드",fee=150000,minPrior=0,noPriorInput=True,priorText="기본 없음",
        url="https://m.wooricard.com/dcmw/mobile/totSearch.do?gubn=01&mGubn=M&searchTerm=ALL%20Premium",
        benefitStatus="verified_base",noLegacyVoucher=True,
        groups=[group(g["key"],g["category"],"국내 기본적립 적격 "+g["label"],0)
                for g in eligible_group_set(("tax","rent","utility","overseas"))],
        extraField=dict(key="point_won_100",label="ALL 100포인트 비교 가치(원)",placeholder="100포인트 = 2유로의 원화 환산액",min=1,max=100000),
        aggregateBenefit=dict(unit=3000,label="ALL 기본 적립 · 월 합계 소수점 버림",valuationDivisor=100,rounding="complete_units"),
        notes="Visa Platinum 15만원. 기본 적립 대상 국내 청구액 월 합계를 3,000원으로 나누고 소수점 버림, 실적·월 한도 없음. 100 ALL 포인트는 적격 사용 시 EUR 2 가치로, 입력한 원화 환산액만 비교에 사용합니다. "
              "해외·아코르·지정 업종 특별적립 대상은 입력하지 마세요. 관리비·임대료·세금·공과금·학비·상품권/충전·고속버스·무이자할부 등 공식 제외건은 빼세요. "
              "할부는 공식 조건의 첫 회 청구월만 해당하며, 연간 기프트 및 보너스는 미합산."),
    NH_CLASSY_TRAVEL:dict(id="nh-classy-travel-90010544",issuer="NH농협카드",fee=120000,minPrior=0,optionalPrior=True,
        priorText="기본 없음 · 해외 4%는 국내 인정액 100만원 초과",
        url="https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=90010544&IMG_UYN=1&WRS_TUP_C=F10794&menu_id=IPCC010101",
        benefitStatus="verified_base",noLegacyVoucher=True,
        groups=[group("eligible_"+cat["key"],cat["key"],"적격 국내 결제 · "+cat["label"],1.2,minAmount=10000,pool="base")
                for cat in CATEGORIES if cat["key"]!="overseas"] +
               [group("eligible_overseas","overseas","적격 해외 가맹점 결제 (ATM·무이자할부 제외)",3,rateTiers=[[1000001,4]],pool="base")],
        pools={"base":{"gainTiers":[[0,100000]]}},
        notes="Mastercard 12만원. 적격 국내 결제 건당 1만원 이상 1.2%, 적격 해외 3%(국내 전월 인정액 100만원 초과 4%), 국내·해외 합산 월 10만P. 전월 입력 칸에는 국내 인정액만 넣으세요. "
              "세금·공과금 및 사회보험·등록금도 공식 조건에 맞으면 국내 적립 대상. 상품권·선불/충전·가상화폐·수수료·포인트 결제분·무이자할부·해외ATM·제외 임대매장 등은 빼세요. "
              "1P=1원 비교 기준. 수수료 면제, 라운지, 연간 보너스 및 기간 한정 일본 혜택은 1차 미합산."),
    HANA_TRAVLOG_SKY:dict(id="hana-travlog-skypass-17945",issuer="하나카드",fee=48000,minPrior=0,noPriorInput=True,priorText="없음",
        url="https://www.hanacard.co.kr/OPI41000000D.web?CD_PD_SEQ=17945",
        benefitStatus="verified_base",noLegacyVoucher=True,
        groups=[group(g["key"],g["category"],g["label"] if g["category"]!="overseas" else "Mastercard로 정상 납부한 해외 적격 신용 결제 최종 원화 청구액 (외화 하나머니 제외)",0)
                for g in eligible_group_set(("tax","rent","utility"))],
        aggregateBenefit=dict(unit=1500,value=MILE_WON,rounding="complete_units",label="스카이패스 기본 적립 비교 · 정상 납부 합계"),
        notes="Mastercard 4만8천원(국내전용도 동일). 전월실적·월 한도 없이 적격 국내외 신용 결제의 정상 납부 청구 월 합계 1,500원당 1마일. "
              "공식 안내에 소수 처리 명시가 없어 비교는 1,500원 완성 단위만 적용(1마일=10원 비교 기준). 외화 하나머니 모드는 적립 대상이 아니며 신규 해외 결제 기본 설정입니다. "
              "세금·공과금·관리비·4대보험·학비·상품권/충전·임대료·무이자할부·미납분 등 공식 제외건은 빼세요. 기획전과 해외 수수료 면제는 미합산."),
    SHIN_ANNIVERSE:dict(id="shinhan-anniverse-1229296",issuer="신한카드",fee=18000,minPrior=300000,gracePrior=300000,graceActualPrior=True,
        url="https://www.shinhancard.com/pconts/html/card/apply/credit/1229296_2207.html?EntryLoc=3485&btnApp=DP1W&empSeq=524",
        groups=[group("foreign","overseas","Mastercard 해외 적격 일시불의 최종 원화 청구액 (국내 PG·할부전환 제외)",5,maxAmount=50000,capTiers=ANNI_TRAVEL)],
        notes="ANNIVERSE Mastercard 1만8천원. 국내 일반 공통 적립 없음. 1차는 대상 해외 일시불 5%만: 건별 인정금액 최대 5만원, 생활·여행·패션 공유 월 5천/1만/2만P(전월 30만/50만/100만원). "
              "최초 등록월과 익월 최저 구간 유예(인정실적에 따라 상향). 다른 생활·여행·패션 적립이 있는 달에는 공유 한도의 해외 실제 배정액이 줄 수 있습니다. "
              "신한 할인 적용 건·포인트 사용액·무이자할부·세금·공과금 등 적립 제외. 월 합계의 지정 국내 혜택은 조건부로 계산하고, 멤버십과 소비관리 보너스는 별도 조건입니다."),
    WOORI_SHOPPER:dict(id="woori-the-shopper-500102",issuer="우리카드",fee=200000,minPrior=0,noPriorInput=True,priorText="없음",
        url="https://m.wooricard.com/dcmw/mobile/totSearch.do?gubn=01&mGubn=M&searchTerm=SHOPPER",
        benefitStatus="verified_base",noLegacyVoucher=True,
        groups=[group("ordinary_"+c["key"],c["key"],"국내외 기본적립 적격 "+c["label"],1)
                for c in CATEGORIES if c["key"] not in {"tax","rent","utility"}],
        notes="Visa Signature 20만원. 일반 적격 국내외 결제 1% 모아포인트/꿀머니, 실적·한도 없음. 정부지원금·세금·공과금·관리비·임대료·학비·상품권/선불/충전·시외/고속버스·신차·의약품 전용몰·수수료 등 약관 제외건은 빼세요. 일반 무이자할부 제외, 이 상품의 무이자할부 전환 서비스는 약관상 기본 적립 예외. 특별 적립과 바우처는 합산하지 않습니다."),
    WOORI_MILEPOINT:dict(id="woori-mile-point-104154",issuer="우리카드",fee=75000,minPrior=0,optionalPrior=True,gracePrior=500000,priorText="국내 없음 · 해외 50만원",
        url="https://m.wooricard.com/dcmw/mobile/totSearch.do?gubn=01&mGubn=M&searchTerm=MILE%26POINT",
        benefitStatus="verified_base",
        groups=[dict(g,**({"minPrior":500000,"requiresPrior":True} if g["category"]=="overseas" else {}))
                for g in eligible_group_set(("tax","rent","utility"))],
        aggregateBenefit=dict(unit=1500,value=MILE_WON,label="스카이패스 기본 적립 · 결제월 합산"),
        notes="Mastercard 신용형 7만5천원. 적격 국내 기본 1,500원당 1마일(무실적), 해외 기본은 전월 인정 50만원 또는 사용개시 다음 달까지 유예. "
             "기본 결제월 총액을 1,500원으로 나눈 뒤 반올림, 1마일=10원은 비교 기준. 정부지원금·세금·공과금·관리비·임대료·학비·상품권/충전·고속버스·수수료·무이자할부 등 공식 제외건은 넣지 마세요. "
             "해외 추가 월 2,000마일과 마일 연동 추가 포인트, 라운지는 후속 보강에 남겨둡니다."),

    AMEX_GREEN:hyundai_mr_base("hyundai-amex-green-ed2",150000,"https://www.hyundaicard.com/docfiles/resources/pc/html/carDtl/AMGRE2_PC.html","Green",overseas_in_max=True),
    AMEX_GOLD:hyundai_mr_base("hyundai-amex-gold-ed2",300000,"https://img.hyundaicard.com/cpc/cr/CPCCR0201_01.hc?cardWcd=AMGLE2","Gold",overseas_in_max=True),
    AMEX_PLATINUM:hyundai_mr_base("hyundai-amex-platinum-ed2",1000000,"https://www.hyundaicard.com/upload/card/AMEX%20Ed2_The%20Platinum_2505.pdf#page=3","The Platinum Card",overseas_in_max=True),
    SAMSUNG_TAP_NAVER:samsung_basic("samsung-naver-taptap-aap1544","AAP1544",15000,
        "해외겸용. 양 패키지 공통 적격 국내외 0.5% 네이버페이포인트, 1P=1원. 다른 네이버페이 적립 적용 건에 중복 적립하지 않으며 지급은 매입월 다음 달 20일입니다. 패키지 추가 혜택 별도.",domestic=.5,foreign=.5),
    SAMSUNG_THE_ONE:dict(samsung_basic("samsung-the-one-skypass-aap1450","AAP1450",250000,
        "SC제일은행 제휴형 AAP1499가 아닌 일반 해외겸용. 대상 국내외 건별 접수액 1,000원당 1마일 반올림, 비교용 1마일=10원. 해외/국내 선택 추가와 연간 기프트는 별도.",domestic=.1,foreign=.1),
        groups=[dict(g,pointBasis=10,pointValue=[MILE_WON,1]) for g in samsung_basic("a","AAP1450",250000,"",domestic=.1,foreign=.1)["groups"]],noLegacyVoucher=True),
    SAMSUNG_KPASS:dict(id="samsung-kpass-aap1830",issuer="삼성카드",fee=10000,minPrior=400000,gracePrior=400000,graceActualPrior=True,
        url="https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1830",
        notes="해외겸용 기본 카드 1만원. 전월 적격 40만/80만원일 때 시내버스·지하철 10%, 교통 통합 월 5천/1만원. 지정 카페·구독/멤버십 20%, 지정 온라인몰 3%는 영역별 4천/8천원. 발급월~익월 최저 구간 유예, 인정 실적 80만원이면 상위 구간. "
             "실적에서 세금·공과금·관리비·임대료·교통·택시·가맹점 외 충전 및 학비 등을 제외. 카드 자체 할인과 정부 모두의카드 환급은 별개이며 정부 환급은 미합산.",
        groups=[
            group("transit","transit","오프라인 적격 시내버스·지하철, 시외·고속·택시 제외",10,capTiers=[[400000,5000],[800000,10000]]),
            group("cafe","cafe","지정 5개 커피점 오프라인·사이렌오더만; 입점 제외",20,capTiers=[[400000,4000],[800000,8000]]),
            group("subscription","subscription","넷플릭스·디즈니+·웨이브·유튜브프리미엄·티빙·멜론·쿠팡와우·네이버플러스 직접 정기결제; 앱마켓 제외",20,capTiers=[[400000,4000],[800000,8000]]),
            group("online","online","쿠팡·SSG·G마켓·옥션·11번가·삼성카드쇼핑·무신사·W컨셉 적격 결제",3,capTiers=[[400000,4000],[800000,8000]]),
        ]),

    SAMSUNG_TAPTAP_O:samsung_basic("samsung-taptap-o-aap1483","AAP1483",10000,
        "Mastercard 기준. 해외 가맹점·직구 1.3% 빅포인트, 전월 실적·적립 한도 없음. 국내 선택 패키지·생활 할인은 이 기본 비교에 포함하지 않습니다. 적립액은 1P=1원 기준.",foreign=1.3),
    SAMSUNG_SELECT_ALL:samsung_basic("samsung-select-all-aap1875","AAP1875",20000,
        "SELECT 1의 국내 기본 할인 옵션 선택 시 국내 적격 0.7%와 별도 해외 2%, 모두 실적·한도 없음. 관리비/통신·교육 옵션을 선택했다면 국내 기본 칸을 비워두세요. 추가 선택·생활 할인은 별도.",domestic=.7,foreign=2),
    SAMSUNG_SELECT_ON:samsung_basic("samsung-select-on-aap1877","AAP1877",20000,
        "해외겸용의 적격 해외 가맹점·직구 2%, 전월 실적·한도 없음. 온라인 간편결제와 주말/생활 옵션은 지정 혜택으로 별도.",foreign=2),
    SAMSUNG_SELECT_UP:samsung_basic("samsung-select-up-aap1913","AAP1913",18000,
        "Visa 신용형. 국내 적격 0.5%, 실적·한도 없음. 국내 지정 분야 우대율 및 해외 수수료 할인은 기본액에 합산하지 않습니다.",domestic=.5),
    SAMSUNG_ID_FIRST:dict(samsung_basic("samsung-id-first-aap1886","AAP1886",150000,
        "해외겸용 기준. 전월 인정 50만원 또는 발급월+1개월, 국내 일반 1%, 해외 3%, 적립 한도 없음. 적격 국내 지정 가맹점 1.5%는 보강 예정이며 기본 하한 1%만 표시. 포인트 1P=1원 기준. 연 기프트 별도.",domestic=1,foreign=3,prior=500000),noLegacyVoucher=True),
    SHIN_ACE:dict(id="shinhan-ace-blue-kal",issuer="신한카드",fee=705000,minPrior=0,noPriorInput=True,priorText="없음",
        url="https://www.shinhancard.com/pconts/html/card/apply/premium/1188283_2205.html",
        benefitStatus="verified_base", noLegacyVoucher=True,
        groups=eligible_group_set(("tax",)),
        aggregateBenefit=dict(unit=1500,value=MILE_WON,label="스카이패스 기본 적립 · 월 청구 합산"),
        notes="VISA 스카이패스형 기준. 기본 마일은 적격 총 청구액을 1,500원으로 나누고 반올림, 비교용 1마일=10원. 무이자/부분무이자 및 할인 적용 건, 국세·지방세·수도, 오토리스·선불충전·Gift카드·수수료·포인트액 제외. 단종 아시아나 신규발급과 프리미엄 옵션은 미반영."),
    SHIN_DISCOUNT_PLUS:dict(id="shinhan-discount-plan-plus",issuer="신한카드",fee=50000,minPrior=0,noPriorInput=True,priorText="당월 적격 150/180만원",
        url="https://www.shinhancard.com/pconts/html/card/apply/credit/1232390_2207.html",
        benefitStatus="verified_base",noLegacyVoucher=True,
        groups=eligible_group_set(("tax","utility")),
        aggregateBenefit=dict(tiers=[[1500000,3000],[1800000,5000]],label="Monthly 리워드 · 사용월 기준"),
        notes="Mastercard/국내전용 5만원. 이번 사용월 카드사가 인정하는 가족 합산 일시불·할부 150만원 이상 3천원, 180만원 이상 5천원(중복 없음); 해당 사용월의 다다음달 20일 지급. 본인회원 기준. 정기 공과금·관리비·세금·4대보험·학교납입/등록금·철도·금융수수료·상품권/전자지급수단·충전·취소, 캐시백 제외 거래는 입력하지 마세요. 일반 후불교통과 해외는 카드사 반영 월을 확인. 시간·생활·연간 보너스는 기본액에 합산하지 않습니다."),

    BC_SEVEN_FLEX:dict(id="bc-shinsegae-seven-flex",issuer="BC 바로카드",fee=20000,minPrior=300000,gracePrior=300000,
        url="https://www.bccard.com/down/individual/customer/101883.pdf#page=2",
        capTiers=[[300000,10000],[600000,20000],[900000,30000],[1200000,50000]],
        pools={key:{"gainTiers":[[300000,10000],[600000,15000 if key=="pay" else 20000]]}
               for key in ("flex","pay","health","yummy","daily")},
        notes="Mastercard 신용형 2만원, Visa 신규발급 중단. 지정 5개 영역 7%, 전월 30/60/90/120만원에서 월 통합 1/2/3/5만원. "
             "60만원 미만 영역별 1만원, 이상은 PAY 1만5천원·그 외 2만원. 최초 사용등록월~다음 달은 첫 구간. 전월 카드사 인정 실적에는 FLEX 거래·관리비·세금·공과금·학비·상품권/충전 등 제외. "
             "무이자할부·상품권·충전은 할인 제외. 중복 적격 거래는 카드사에서 더 큰 할인 하나만 적용하므로 실제 적용되는 영역에 한 번만 넣으세요. 거래별 배분은 매입순·잔여한도에 따르며 월 합계만 표시합니다.",
        groups=[
            group("flex_dept","dept","적격 신세계백화점·아울렛·면세점; 입점 제외",7,pool="flex"),
            group("flex_online","online","W Concept·신세계 문화센터 적격 온라인",7,pool="flex"),
            group("pay","online","적격 온라인 네이버페이·카카오페이·스마일페이·삼성페이·SSG PAY",7,pool="pay"),
            group("health","general","지정 헬스클럽·골프·병원/약국/동물병원·이/미용; 의료는 현장 결제",7,pool="health"),
            group("coffee","cafe","지정 7개 커피점 및 제과점; 입점 제외",7,pool="yummy"),
            group("cvs","cvs","적격 CU·GS25·이마트24·세븐일레븐 현장 결제",7,pool="yummy"),
            group("tel","telecom","KT·SKT·LGU+ 휴대폰 자동납부 첫 적격 건",7,pool="daily",singleEntry=True),
            group("transit","transit","적격 버스·지하철 또는 등록 카드 카카오T 자동 결제",7,pool="daily"),
            group("ott","subscription","넷플릭스·유튜브 프리미엄 직접 구독, 앱마켓·일회성 제외",7,pool="daily"),
        ]),
    BC_ALL: dict(id="bc-baro-all-kpass", issuer="BC 바로카드", fee=6000, minPrior=300000,
        gracePrior=300000, priorText="30만원 이상 · 최초 사용 등록 유예",
        url="https://www.bccard.com/app/card/contents/CreditCardMain.do?gdsno=103112",
        capTiers=[[300000,10000],[600000,20000],[1000000,30000]],
        notes="Mastercard 신용형 6천원(Visa 7천원), 국내전용 해외 결제 없음. 해외는 건당 USD 10 이상인 승인 건의 적격 원화 금액만 3% 적용; 합계가 10달러를 넘더라도 개별 미달 건과 별도 해외수수료는 넣지 마세요. "
             "모든 혜택의 통합 한도 1만/2만/3만원, 그 안에서 시내버스·지하철 7천/1만2천/1만5천원, 각 구간 직전 월 카드사 인정 실적 30/60/100만원. 최초 사용 등록일부터 다음 달 말일까지 최저 구간 유예. "
             "상품권·선불 구매/충전은 할인 제외. 과거 실적은 연회비·수수료·공과금·관리비·납입금·등록금·상품권·충전 등 제외 후 카드사 인정액. 정부 K-패스 환급과 별도. 한도 적용 후 건별 명세서 지급액은 카드사 처리순에 따라 다르므로 월 합계만 비교합니다.",
        groups=[
            group("abroad","overseas","Mastercard 적격 해외 승인액: 각각 USD 10 이상만",3),
            group("transit","transit","적격 후불 시내버스·지하철, 충전·고속/시외/공항 제외",15,
                  capTiers=[[300000,7000],[600000,12000],[1000000,15000]]),
            group("ott","subscription","지정 OTT/음악 서비스에서 직접 등록한 정기결제; 앱마켓·제휴·간편결제 제외",15),
            group("coffee","cafe","스타벅스·투썸·커피빈·이디야·메가MGC·매머드 직접 결제; 입점/간편결제 제외",5,minAmount=3000),
            group("telecom","telecom","KT·SKT·LGU+ 적격 카드 자동납부",5),
            group("cvs","cvs","CU·GS25·세븐일레븐·이마트24 직접 현장 결제; 온라인/간편결제 제외",5,minAmount=5000),
        ]),


    HYUN_PURPLE: purple_rule,
    HYUN_GREEN4: hyundai_point_base("hyundai-green-tge4",200000,
        "https://www.hyundaicard.com/cpc/cr/CPCCR0201_01.hc?cardWcd=TGE4&eventCode=BRSCQ",500000,150,True,
        "Visa Signature. 1 M포인트를 2/3원으로 비교합니다. 여행·해외·다이닝 5%와 바우처·라운지는 이번 기본 비교에 합산하지 않습니다."),

    HYUN_NAVER3: hyundai_point_base("hyundai-naver-ed3",15000,
        "https://www.hyundaicard.com/upload/card/T_AZA-20260617-1710-05_%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_%EB%84%A4%EC%9D%B4%EB%B2%84%20%ED%98%84%EB%8C%80%EC%B9%B4%EB%93%9C%20Ed3_V2_%EA%B3%B5%EC%8B%9C%EC%8B%A4%EC%9A%A9.pdf#page=4",400000,50,False,
        "Visa/Amex 공통. 멤버십 회원의 Npay+ 주문은 별도 적립 경로이므로 기본 입력에서 빼세요. 비회원의 해당 주문은 0.5%로 동일해 입력 가능. 기간제 두 배 적립과 멤버십 추가 적립은 미합산."),
    HYUN_M: hyundai_point_base("hyundai-m-me4",30000,
        "https://www.hyundaicard.com/upload/card/M%20%EC%83%81%ED%92%88%20%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81.pdf#page=6",500000,150,True,
        "Visa/Amex 공통. 1 M포인트를 2/3원으로 비교하며 실제 H-Coin 전환 단위와 제휴 사용 가치는 별도입니다. 지정 사용처의 추가 적립은 보강 대상."),
    HYUN_SUMMIT: hyundai_point_base("hyundai-summit-spm",200000,
        "https://www.hyundaicard.com/upload/card/260513_%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_Summit.pdf#page=4",500000,150,True,
        "Visa Signature, Summit CE와 별개. 1 M포인트를 2/3원으로 비교. 교육·병원·여행·골프 우대와 연 바우처는 기본 적립에 미합산."),

    KB_HERITAGE_SMART: dict(id="kb-heritage-smart-skypass",issuer="KB국민카드",fee=200000,minPrior=0,
        noPriorInput=True,benefitStatus="verified_base",groups=KB_HERITAGE_GROUPS,
        url="https://card.kbcard.com/CRD/DVIEW/HCAMCXPRICAC0076?cooperationcode=09126",
        notes="Mastercard. 기본 적립 1천원당 국내 1마일·해외 2마일, 전월실적 및 적립한도 없음. 납부 완료한 이용건별로 반올림하며 한국 원화 최종 결제액을 넣으세요(마일당 10원 가정). 무이자할부·상품권/충전·수수료·취소 제외, 국내는 공과금·관리비·학교납입금·신차 환급 할인 등 약관 추가 제외. KB Pay 추가 적립과 쿠폰은 이번에 합산하지 않습니다."),
    JADE_CLASSIC: jade_base("hana-jade-classic",120000,"https://m.hanacard.co.kr/leaflet/14/14955_UNION_20260825.pdf#page=2",False),
    JADE_PRIME: jade_base("hana-jade-prime",300000,"https://drt.hanacard.co.kr/MKCDCM1000M.web?CD_PD_SEQ=17766",True),
    JADE_FIRST: jade_base("hana-jade-first",600000,"https://www.hanacard.co.kr/OPI42000000D.web?CD_PD_SEQ=17850",True),
    JADE_CENTUM: jade_base("hana-jade-centum",1000000,"https://m.hanacard.co.kr/MKCDCM1000M.web?CD_PD_SEQ=17768",True),
    MOVING_ALLDAY: MOVING_ALLDAY_RULE,
    MOVING_ONLINE: MOVING_ONLINE_RULE,
    MOVING_PLAY: moving_rule("play",6,MOVING_PLAY_GROUPS,dict.fromkeys(["coffee","cvs","shop","delivery","fashion","sub"],10000)),
    MOVING_LIFE: moving_rule("life",7,MOVING_LIFE_GROUPS,dict.fromkeys(["shop","mart","clinic","academy","bills","fuel","sub"],10000)),
    MOVING_GLOBAL: moving_rule("global",8,MOVING_GLOBAL_GROUPS,{"domestic":30000,"foreign":300000},prior=0),
    NH_DISCOUNT: dict(id="nh-zgm-discount", issuer="NH농협카드", fee=30000, minPrior=400000,
        gracePrior=400000, graceActualPrior=True, orderedBenefit="nh-discount",
        url="https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=90010515",
        groups=NH_DISCOUNT_GROUPS,
        notes="해외겸용 기준(국내전용 2만7천원). 할인 대상 거래만 날짜.당일 결제순번:금액 형식으로 한 번씩 입력하세요. 등록월에는 발급유예만 입력하고, 다음 달은 발급유예 뒤에 실제 전월 인정액을 입력할 수 있습니다. 전월 인정액은 관리비·공과금·세금·택시·교통·등록금·상품권·충전 등 제외 후 금액이며, 대상 공과금 자동납부는 생활할인에서만 계산합니다. 무이자할부·약관 제외 결제와 중복 입력 금지. 라운지는 월 피킹률에서 제외합니다."),
    NH_PLAY: dict(id="nh-zgm-play", issuer="NH농협카드", fee=12000, minPrior=300000,
        gracePrior=300000, graceActualPrior=True, url="https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=90010467",
        notes="Mastercard 실물 1만2천원. 선택한 온라인 또는 오프라인 타입 한 가지만 입력하세요. 전월 인정액 30/70만원에서 선택형 월 5천/1만원, 영화 월 5천/1만원, 기타 네 공통 그룹 각 월 5천원. 사용등록일부터 다음달 말일까지 최소 구간 적용. 할인된 결제의 전액과 세금·공과금·임대료·관리비·학비·충전/상품권·수수료 등은 전월 인정액에서 제외. 미용실·올리브영·편의점은 합쳐 날짜별 첫 대상 건만 남기고 입력하세요. 영화는 올해 남은 횟수×5천원을 입력하세요. 놀이공원 현장 할인은 월 피킹률에 합산하지 않습니다.",
        choiceGroups=[["games","pc","mobile"],["fitness","transport"]],
        extraField={"key":"filmLeft","label":"올해 남은 영화 할인 횟수 × 5,000원 (예: 1회 남으면 5000)","max":60000,"step":5000},
        pools={k:{"gainTiers":v} for k,v in {
            "choice":[[300000,5000],[700000,10000]], "film":[[300000,5000],[700000,10000]],
            "health":[[300000,5000]], "shops":[[300000,5000]]
        }.items()},
        groups=[
            group("games","online","온라인 타입: 정해진 인앱·넥슨/NC/카카오게임즈 직접 게임 충전 합산",10,daily=True,minAmount=10000,countTiers=[[300000,2]],capTiers=[[300000,5000]],pool="choice"),
            group("pc","general","온라인 타입: 등록된 PC방 업종",10,daily=True,capTiers=[[300000,5000]],pool="choice"),
            group("mobile","telecom","온라인 타입: 통신 3사 이동통신 자동납부",10,countTiers=[[300000,1]],capTiers=[[300000,5000]],pool="choice"),
            group("fitness","general","오프라인 타입: 승인 업종 피트니스 결제",10,countTiers=[[300000,2]],capTiers=[[300000,5000]],pool="choice"),
            group("transport","transit","오프라인 타입: 지정 버스·지하철·철도·택시",10,capTiers=[[300000,5000]],pool="choice"),
            group("film","general","공통: CGV·롯데시네마·메가박스 공식 영화표",0,fixed=5000,daily=True,minAmount=10000,countTiers=[[300000,2]],extraCap="filmLeft",pool="film"),
            group("cafe","cafe","공통: 스타벅스·투썸·커피빈 (사이렌오더 포함)",30,daily=True,minAmount=5000,countTiers=[[300000,2]],capTiers=[[300000,5000]]),
            group("food","dining","공통: 오프라인 패스트푸드",20,daily=True,minAmount=5000,countTiers=[[300000,2]],capTiers=[[300000,5000]]),
            group("hair","general","공통: 미용실 현장 (H&B·편의점 통합 첫 건만)",5,daily=True,dailyExclusive="health",minAmount=10000,countTiers=[[300000,1]],pool="health"),
            group("olive","general","공통: 올리브영 현장 (H&B·편의점 통합 첫 건만)",5,daily=True,dailyExclusive="health",minAmount=10000,countTiers=[[300000,2]],pool="health"),
            group("cvs","cvs","공통: CU·GS25 현장 (H&B·편의점 통합 첫 건만)",5,daily=True,dailyExclusive="health",minAmount=5000,pool="health"),
            group("shopbooks","online","공통: 쿠팡·티몬·교보/영풍/YES24/알라딘/인터파크 온라인서점 (서점·쇼핑 통합 첫 건만)",5,daily=True,dailyExclusive="shops",minAmount=20000,pool="shops"),
            group("bookstore","general","공통: 오프라인 서점 (서점·쇼핑 통합 첫 건만)",5,daily=True,dailyExclusive="shops",minAmount=20000,pool="shops"),
        ]),
    NH_BD: dict(id="nh-byuldajul", issuer="NH농협카드", fee=14000, minPrior=300000, gracePrior=300000,
        graceActualPrior=True, url="https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=90010137",
        notes="Visa 실물 기준. 국내 온라인 7%·지정 더블 14%는 월 7천/1만4천/2만원 한도 공유(전월 30/70/150만원). 생활 5%는 영역당 1천원 또는 전월 70만원부터 2천원. 더블·생활 대상은 기본할인 칸에 넣지 마세요. 카드사 지정 제외 거래를 뺀 전월 인정액을 입력하세요(별다줄의 할인 거래 전체는 일괄 제외하지 않음). 최초 사용등록일부터 다음달 말까지 최소 실적 구간 유예. 라운지·놀이공원은 점수에 합산하지 않습니다.",
        pools={"online":{"gainTiers":[[300000,7000],[700000,14000],[1500000,20000]]}},
        groups=[
            group("online_base","online","국내 온라인 일반 결제 (지정 더블·생활 대상 제외)",7,pool="online"),
            group("online_double","online","공식 온라인 결제: 무신사·지그재그·에이블리·머스트잇·트렌비·발란·솔드아웃·크림·번개장터·중고나라·야놀자·여기어때·오늘의집",14,pool="online"),
        ] + [group(k,c,l,5,capTiers=[[300000,1000],[700000,2000]]) for k,c,l in [
            ("transit","transit","실물 후불 버스·지하철 (고속·시외 제외)"),
            ("cafe","cafe","스타벅스(사이렌오더 포함)·이디야 현장 식음료"),
            ("cvs","cvs","GS25·CU·세븐일레븐 현장"),
            ("mobile","telecom","SKT·KT·LG U+ 자동납부 (알뜰폰 제외)"),
            ("delivery","delivery","배민·요기요·쿠팡이츠 공식 앱 내 신용카드 직접 결제"),
            ("subscription","subscription","와우·네이버플러스·유튜브프리미엄·넷플릭스·티빙·디즈니플러스 공식 정기결제 (인앱 제외)"),
        ]]),
    NH_FLEX: dict(id="nh-flex", issuer="NH농협카드", fee=12000, minPrior=300000, gracePrior=300000,
        url="https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=90010051&WRS_TUP_C=F10043",
        notes="Visa 실물 기준. 전월 인정액 30만원(최초 사용등록일부터 다음 달 말까지 유예). 할인 적용 거래 전액, 세금·공과금·관리비·임대료·학비·상품권·충전 등 제외. 건별 날짜가 필요한 칸은 실제 승인 순서대로 입력하세요. NH pay는 다른 할인과 중복 가능하므로 대상 건을 NH pay 칸에도 따로 적되 해당 월 총소비에는 한 번만 넣으세요. 공식 직접 결제만 넣고 무이자할부, 상품권, 제외 PG·간편결제·인앱은 빼세요. 라운지는 별도입니다.",
        pools={k:{"gainTiers":[[300000,5000]]} for k in ("streamFood","transitMobile","shopping")},
        groups=[
            group("star","cafe","스타벅스(사이렌오더 포함, 상품권·충전 제외)",50,daily=True,maxAmount=10000,countTiers=[[300000,2]],capTiers=[[300000,10000]]),
            *[group(k,"subscription",l,20,minAmount=7000,countTiers=[[300000,1]],pool="streamFood")
              for k,l in [("yt","유튜브 프리미엄 공식 정기결제"),("nf","넷플릭스 공식 정기결제"),("mel","멜론 공식 정기결제")]],
            group("delivery","delivery","배달의민족·요기요 공식 앱 직접 결제",10,daily=True,minAmount=15000,pool="streamFood"),
            group("movies","general","CGV·롯데시네마 현장/공식 직결제 (매점 제외)",30,minAmount=10000,capTiers=[[300000,5000]]),
            group("transit","transit","실물 후불 버스·지하철 (고속·시외 제외)",7,pool="transitMobile"),
            group("mobile","telecom","SKT·KT·LG U+ 이동통신 자동납부",7,countTiers=[[300000,1]],pool="transitMobile"),
            group("shops","online","쿠팡·G마켓·11번가·티몬·농협몰",5,daily=True,minAmount=20000,pool="shopping"),
            group("cvs","cvs","CU·GS25",5,daily=True,minAmount=5000,pool="shopping"),
            group("nh_pay","general","NH pay 결제: 다른 할인과 중복 가능 (총소비에는 한 번만 입력)",0,daily=True,minAmount=20000,fixed=1000,countTiers=[[300000,2]],capTiers=[[300000,2000]],overlaysPrincipal=True),
        ]),
    NH_STREAMING: dict(id="nh-zgm-streaming", issuer="NH농협카드", fee=12000, minPrior=400000,
        gracePrior=400000, url="https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=90010179",
        notes="Mastercard 실물 기준 1만2천원(모바일 단독 6천원). 전월 인정액 40만원, 최초 사용등록월과 다음 달 유예. 전월 인정액에서 할인 받은 거래 전액, 세금·공과금·관리비·임대료·학교납입·상품권/충전·수수료 등은 제외합니다. 멤버십 월 7천원, 스트리밍 월 5천원, 사이렌오더 월 5천원, 온라인 간편결제 월 3천원. 지정 정기결제만 입력하고 인앱·제외 PG·제외 간편결제와 무이자할부는 빼세요. 두 혜택에 해당하는 거래는 중복 적용되지 않으므로 해당 월 한도를 고려해 실제 적용되는 혜택 칸에 한 번만 넣으세요. 적용 영역을 모르는 중복 거래는 상세 계산에서 제외합니다.",
        capTiers=[[400000,20000]],
        pools={"membership":{"gainTiers":[[400000,7000]]},"stream":{"gainTiers":[[400000,5000]]}},
        groups=[
            group(k,"subscription",f"{l} 지정 정기결제",100,countTiers=[[400000,1]],pool="membership")
            for k,l in [("naver","네이버플러스멤버십"),("wow","쿠팡와우"),("kurly","컬리패스"),("yogiyo","요기패스")]
        ] + [
            group(k,"subscription",f"{l} 공식 정기결제",50,countTiers=[[400000,1]],pool="stream")
            for k,l in [("netflix","넷플릭스"),("wavve","웨이브"),("tving","티빙"),("disney","디즈니플러스"),("youtube","유튜브 프리미엄"),("melon","멜론")]
        ] + [
            group("starbucks","cafe","스타벅스 공식 앱 사이렌오더 (e-기프트·배송·충전 제외)",50,daily=True,countTiers=[[400000,2]],capTiers=[[400000,5000]]),
            group("pay","online","지정 간편결제의 국내 온라인 결제 (다른 혜택 적용 건 제외)",5,daily=True,minAmount=20000,capTiers=[[400000,3000]]),
        ]),
    LOCA365: dict(id="lotte-loca-365", issuer="롯데카드", fee=20000, minPrior=500000, gracePrior=500000,
        url="https://www.lottecard.co.kr/app/LPCDADB_V100.lc?bId=69957&vtCdKndC=P14028-A14028",
        notes="국내·Mastercard·Visa·AMEX 동일 연회비 2만원. 지난달 본인·가족 합산 인정액 50만원(최초 발급일~다음 달 말일까지 유예). 생활 7영역의 대상 건당 2만원 이상 10%·영역별 월 5천원, 통신 월 1회. 지정 스트리밍 직접 자동납부는 결제 금액 조건 없이 월 1회 1,500원. 본인·가족 한도 합산, 승인순으로 입력하세요. 전월 인정액에 할인받은 거래는 별도 제외하지 않지만 세금·4대보험·학교납입·임대료·무이자할부·상품권/충전·택시/고속버스·무승인전표·수수료 등 카드사가 명시한 제외 거래는 빼세요. 무이자할부·상품권/충전·스마트캐시백 결제와 다른 롯데 결제일 할인이 더 큰 건은 할인 대상 입력에서 제외하세요.",
        capTiers=[[500000,36500]],
        groups=[group(k,c,l,10,minAmount=20000,capTiers=[[500000,5000]],**kw) for k,c,l,kw in [
            ("management","rent","아파트 관리비 자동납부",{}),
            ("energy","utility","도시가스·전기 자동납부 (수도 제외)",{}),
            ("mobile","telecom","SKT·KT·LG U+ 순수 이동통신 자동납부",{"countTiers":[[500000,1]]}),
            ("cityTransit","transit","시내버스·지하철 대상 청구 (택시·시외/고속버스 제외)",{}),
            ("insurance","general","생명·손해보험료 직접 자동납부 (간편결제 제외)",{}),
            ("study","general","오프라인 학습지 (대상 PG 외 결제)",{}),
            ("delivery","delivery","배달의민족·요기요·쿠팡이츠 공식 앱 결제",{}),
        ]] + [group("stream","subscription","넷플릭스·유튜브·왓챠·멜론·지니뮤직·디즈니+ 직접 자동납부",0,fixed=1500,countTiers=[[500000,1]],capTiers=[[500000,1500]])]),
    IBK_IALL: dict(id="ibk-i-all", issuer="IBK기업은행", fee=15000, minPrior=0, optionalPrior=True, gracePrior=500000,
        priorText="ALL 없음 · 생활·멤버십 50만원",
        url="https://www.ibk.co.kr/cardbiz/detailBizNew.ibk?PDCD=0001&PDGR_CD=11&PDLN_CD=12&PDTM_CD=338&pageId=CA01020000",
        notes="Mastercard 기준. 지정 생활·멤버십 거래 이외 대상 국내외 0.5% 한도 없음. 전월 인정액 50/70/100만원부터 생활·멤버십 합산 2/3/4만원. 등록월과 다음 달에는 전월 칸에 발급유예를 넣으면 우대율과 한도 2만원. 등록 후 3~4개월차는 전월 50만원 이상이면 우대, 이후는 직전 3개월 각각 50만원 이상일 때 우대. 전월 인정액에서 후불교통을 빼되, 지정 버스·지하철은 당월 할인 대상입니다. 세금·공과금·관리비·학비·상품권·충전·카드대출·수수료·이자와 무이자할부 등 할인 제외 거래를 넣지 마세요. 지정 거래는 실적 미충족이어도 ALL 칸에 넣지 마세요.",
        extraField={"key":"preferred","label":"우대 해당 1 / 일반 0 (등록 3~4개월차 + 전월 50만원 이상 또는 직전 3개월 각각 50만원 이상)","max":1},
        pools={"special":{"gainTiers":[[0,0],[500000,20000],[700000,30000],[1000000,40000]]}},
        groups=[group("all_"+c["key"],c["key"],"ALL 할인 대상(지정 생활·멤버십 제외) · "+c["label"],.5)
                for c in CATEGORIES if c["key"] not in {"tax","utility","rent"}]
             +[group(k,c,l,1,requiresPrior=True,minPrior=500000,pool="special",extraRate="preferred",higherRate=1.5,graceRate=1.5,**kw)
               for k,c,l,kw in [
                   ("shops","online","쿠팡·G마켓·11번가·옥션·인터파크의 대상 결제",{}),
                   ("home_shop","general","지정 6개 홈쇼핑 직접 결제",{}),
                   ("delivery","delivery","배달의민족·쿠팡이츠·요기요 공식 웹·앱 결제",{}),
                   ("mart","mart","이마트·롯데마트·홈플러스 대상 오프라인 매장",{}),
                   ("cafe","cafe","스타벅스·커피빈·투썸·폴바셋·이디야 대상 현장·공식앱",{}),
                   ("cvs","cvs","GS25·CU·세븐일레븐 오프라인 결제",{}),
                   ("transport","transit","버스·지하철·택시 현장·카카오T 택시 (고속·시외버스 제외)",{}),
                   ("fuel","fuel","국내 주유소·전기차 충전소",{"spendTiers":[[500000,500000]]}),
                   ("tel","telecom","SKT·KT·LG U+ 순수 이동통신료 자동납부",{}),
                   ("pet","general","동물병원·애완동물 대상 오프라인 매장",{}),
               ]]
             +[group("membership","subscription","넷플릭스·유튜브 프리미엄·디즈니+·티빙·쿠팡 와우·네이버플러스 직접 정기결제",5,
                requiresPrior=True,minPrior=500000,pool="special",extraRate="preferred",higherRate=7,graceRate=7)]),
    NH_EASY: dict(id="nh-zgm-easy", issuer="NH농협카드", fee=24000, minPrior=0, noPriorInput=True, priorText="없음",
        url="https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=99910635",
        notes="해외겸용 Mastercard 신용형. 전월실적 없음. NH 승인 가맹점 기준 국내 온라인 2%, 국내 오프라인과 해외 온·오프라인 1%, 월 합산 10만P. 앱 결제라도 가맹점 업종이 오프라인이면 1%. 1P=1원. 세금·공과금·보험료·교육비·임대료·관리비·상품권·선불충전·후불 버스/지하철·택시·가상자산거래소·무이자할부·취소·포인트 사용분·수수료 등 제외. 해외 결제 수수료 및 선택 서비스는 월 적립과 별도입니다.",
        capTiers=[[0,100000]],
        groups=[group("offline_"+c["key"],c["key"],"국내 오프라인 적립 대상 · "+c["label"]+(" (후불교통·택시 제외)" if c["key"]=="transit" else ""),1) for c in NH_STANDARD_CATS]
            +[group("internet_"+c["key"],c["key"],"NH가 국내 온라인으로 승인한 거래 · "+c["label"],2) for c in NH_STANDARD_CATS if c["key"] in NH_ONLINE_CATS]
            +[group("foreign","overseas","해외 온·오프라인 적립 대상",1)]),
    NH_JAPAN: dict(id="nh-zgm-japan", issuer="NH농협카드", fee=25000, minPrior=0, optionalPrior=True,
        priorText="일반 적립 없음 · 일본 오프라인 30만원",
        url="https://card.nonghyup.com/file/ebank/product/info/F10730.pdf#page=2",
        notes="해외겸용 JCB 신용형. 일반 적립은 실적 없이 건당 1만원 이상: 일본 오프라인 제외 해외 1.5%, 항공·면세·쇼핑 지정 가맹점 1%, 그 외 국내 0.5%, 합산 월 3만P. 일본 오프라인 10%는 사용등록 다음 달부터 전월 인정액 30만원 이상, 매년 1~12월 합산 연 10만P 잔여 한도를 입력(등록월은 전월 칸 0). 미충족·한도 소진 때 일본 오프라인을 일반 해외 적립으로 바꾸지 않습니다. 1P=1원. 정부·공과금·등록금·임대료·관리비·상품권·선불충전·후불교통/택시·가상자산·무이자할부·취소·포인트 사용분 등 제외. 전용 링크 익스피디아 쿠폰과 해외 수수료 면제는 월 포인트 순위와 별도로 확인하세요.",
        extraField={"key":"japanRemaining","label":"일본 오프라인: 이번 달 사용 전 올해 남은 10% 적립 한도(P)","max":100000},
        pools={"normal":{"gainTiers":[[0,30000]]}},
        groups=[group("base_"+c["key"],c["key"],"지정 가맹점 이외 국내 적립 대상 · "+c["label"],0.5,minAmount=10000,pool="normal") for c in NH_STANDARD_CATS if c["key"] != "transit"]
             +[group(k,c,l,1,minAmount=10000,pool="normal") for k,c,l in NH_JAPAN_SPECIAL]
             +[group("foreign","overseas","해외 적립 대상(일본 오프라인 제외)",1.5,minAmount=10000,pool="normal"),
                group("japan","overseas","일본 오프라인 대상 결제",10,requiresPrior=True,minPrior=300000,extraCap="japanRemaining")]),
    IBK_POINT: dict(id="ibk-point-credit", fee=22000, issuer="IBK기업은행", minPrior=500000, gracePrior=500000,
        url="https://www.ibk.co.kr/cardbiz/detailBizNew.ibk?PDCD=0001&PDGR_CD=11&PDLN_CD=12&PDTM_CD=347&ad_cd=naverpaypf&lmsEnryYn=N&mz_cd=INAVPAY",
        notes="해외겸용 Mastercard 신용형. 전월 인정액 50만원, 등록월과 다음 달 유예. 국내외 한 건 전체에 10/30/70/100만원 경계로 0.6/0.8/1.1/2.2/3.3%, 국내외 통합 월 5만P. 1P=1원. 세금·공과금·4대보험·공공기관·학비·관리비·상품권·선불 충전·대출·이자·수수료·무이자할부·취소는 적립 및 실적 제외. 해외는 매출표 환산 금액에 브랜드 수수료를 포함하되 IBK 해외이용수수료를 뺀 적립 기준 금액. 무이자 거래와 다른 제외 결제는 아래에 입력하지 마세요.",
        capTiers=[[500000,50000]],
        groups=[group("purchase_"+c["key"],c["key"],"적립 대상 결제 · "+c["label"],0.6,amountRateTiers=[[100000,0.8],[300000,1.1],[700000,2.2],[1000000,3.3]])
                for c in CATEGORIES if c["key"] not in {"rent","utility","tax"}]),
    IBK_POINT38: dict(id="ibk-point38-credit", fee=38000, issuer="IBK기업은행", minPrior=500000,
        url="https://www.ibk.co.kr/cardbiz/detailBizNew.ibk?PDCD=0003&PDGR_CD=11&PDLN_CD=12&PDTM_CD=347&ad_cd=cashback",
        notes="해외겸용 Mastercard 신용형. 전월 인정액 50만원, 대상 국내외 기본 1.5% 한도 없음. 해외 추가 5% 월 1만5천P, 지정 쿠팡·G마켓·옥션·11번가 추가 0.5% 월 1만P, 별도 한도. 유류·LPG 합산 월 100만원까지만 적립 대상. 1P=1원. 카드사 제외 항목인 세금·공과금·4대보험·공공기관·학비·관리비·상품권·선불충전·대출·이자·수수료·무이자할부·취소는 적립 및 실적 제외. 지정 쇼핑 거래는 추가 적립 칸에만 넣으세요.",
        groups=[group("base_"+c["key"],c["key"],"기본 적립 대상 · "+c["label"],1.5)
                for c in CATEGORIES if c["key"] not in {"rent","utility","tax","overseas","fuel"}]
             + [group("foreign","overseas","대상 해외 가맹점",1.5,addRate=5,addCap=15000),
                group("shops","online","쿠팡·G마켓·옥션·11번가 적립 대상",1.5,addRate=0.5,addCap=10000),
                group("gas","fuel","대상 유류·LPG",1.5,spendTiers=[[500000,1000000]])]),
    IBK_IMILE: dict(id="ibk-i-mileage-skypass", fee=42000, issuer="IBK기업은행", minPrior=500000,
        gracePrior=500000, priorText="50만원", url="https://m.bccard.com/app/mobileweb/CardDetail.do?cardGdsNo=1034010000&exec=cardDetail",
        notes="대한항공 해외겸용 Mastercard 신용형. 전월 실적 50만원(등록월·다음 달 유예). 세금·4대보험·공과금·공공기관·학교 납입금·관리비·후불교통·상품권·선불 충전·무이자할부·취소·대출·수수료 제외. 마일리지 계산에서는 할인받은 결제 전액도 제외합니다(전월 실적 제외와 별개). 국내 면세점과 해외는 기본 및 추가에 각각 들어가며 추가 최대 2천 마일. 명세서 기준 기본·추가 월 합계를 각각 천원 단위 반올림한 뒤 1마일을 10원으로 환산합니다. 이 달 첫 할인 대상 스타벅스 1건(1만원 이상, 국내 직접·사이렌오더, 입점·상품권 제외)은 아래 할인 칸에만 입력하세요. 별도 연 12회 중 사용 가능할 때만 입력합니다. 라운지와 발레파킹은 월 피킹률과 별도입니다.",
        mileagePools={"unit":1000,"mileWon":MILE_WON,"bonusMaxMiles":2000,"basePool":"mileage","bonusPool":"dual-mileage"},
        pools={"mileage":{}, "dual-mileage":{}},
        groups=[group("earn_"+c["key"],c["key"],"할인받지 않은 국내 적립 대상 · "+c["label"]+(" (후불교통 제외)" if c["key"]=="transit" else ""),0,pool="mileage")
                for c in CATEGORIES if c["key"] not in {"rent","utility","tax","overseas"}]
             + [group("duty_"+k,k,"적립 대상 국내 면세점 (기본 대상과 중복 입력 금지)",0,pool="dual-mileage") for k in ("dept","online","general")]
             + [group("foreign","overseas","적립 대상 해외 가맹점",0,pool="dual-mileage"),
                group("starbucks","cafe","이 달 할인 대상 스타벅스 첫 1건",0,minAmount=10000,fixed=4000,singleEntry=True,countTiers=[[500000,1]])]),
    TX_VEGAS: dict(id="lotte-digiroca-vegas", fee=20000, issuer="롯데카드", minPrior=0, noPriorInput=True, priorText="없음",
        url="https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P15584-A15584",
        notes="해외겸용 신용형. 전월 실적 없음, 본인·가족 합산 월 10만원. 할인 대상 국내외 결제는 카드사 접수 금액 기준 건당 10/30/50만원 경계에서 0.5/1/1.5/2%를 건 전체에 적용. 무이자할부·취소·관리비·공과금·교통·택시·상품권·선불 충전·교육비·무승인전표 및 카드사 제외 거래는 대상에서 제외. 다른 결제일 할인과 중복 시 큰 할인만 적용.",
        capTiers=[[0,100000]],
        groups=digiroca_eligible_groups("purchase","할인 대상 결제",.5,amountRateTiers=[[100000,1],[300000,1.5],[500000,2]])),
    TX_LONDON: dict(id="lotte-digiroca-london", fee=20000, issuer="롯데카드", minPrior=0, noPriorInput=True, priorText="없음",
        url="https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P14718-A14718",
        notes="해외겸용 신용형. 전월 실적·한도 없이 대상 국내외 0.7%. 이번 달 이용 건 중 이용 다음날부터 5영업일 이내 롯데 앱·웹에서 건별 즉시결제했거나, 카드사에 접수된 일주일 일시불 합계 5만원 이상으로 신청한 Weekly 자동결제가 전액 성공했다면 1% 추가. 두 방법은 합산하지 않습니다. 추가분은 출금월 기준으로, 이번 달 출금된 이달 사용액만 추가 칸에 넣고 다른 달 출금·지연 건은 일반 칸에 넣으세요. 과거 소비에 대한 이번 달 추가분은 이번 달 소비 피킹률에 섞지 않습니다. 무이자할부·LOCA 나누기·관리비·공과금·교통·택시·상품권·충전·교육비 및 카드사 제외 거래는 캐시백 대상 제외; 유이자할부·분할납부·리볼빙 적용액은 추가 캐시백 제외.",
        groups=digiroca_eligible_groups("base","기본 캐시백 대상 결제",.7)
             + digiroca_eligible_groups("paid","이번 달 즉시결제 또는 Weekly 출금까지 조건을 충족한 이번 달 대상 결제",1.7)),

    BC_ONOFF: dict(id="bc-baro-onoff", fee=5000, issuer="BC카드", minPrior=300000,
        gracePrior=300000, graceActualPrior=True, priorText="30만원 이상 · 최초 사용 등록 유예",
        url="https://www.bccard.com/app/card/CreditCardMain.do?gdsno=102040",
        notes="Mastercard 신용형. 국내 온라인·지정 간편결제, 식당·커피, 시내버스·지하철·카카오T 자동결제 각각 10%. 국내 건당 1천원 한도(대중교통 제외), 시내버스·지하철 각각 월 2천원 이내. 전월 인정액 30/60/90만원별 국내 영역 5천/1만/1만5천원, 국내 통합 1만/2만/3만5천원. 해외 10% 별도 월 5천원. 지정 페이는 페이북·삼성페이·카카오페이·네이버페이·페이코·토스페이·쿠페이·스마일페이·SSG PAY·11pay. 지정 페이로 결제한 식당·교통은 온라인/페이 영역으로, 카카오T 앱 자동 결제에서 생긴 카카오페이는 교통 영역으로. 무이자·부분무이자·상품권·선불 충전 제외. 실적은 대출·연회비·수수료·이자·관리비·전기·가스·수도·상품권/선불 제외 후 이 카드 인정액. 최초 사용등록일부터 다음달 말일까지 첫 구간, 최초 등록월 실적이 60/90만원 이상이면 다음 달에 해당 구간.",
        pools={k:{"gainTiers":BC_ONOFF_AREA} for k in ("pay","food","transit")},
        combinedCaps=[{"pools":["pay","food","transit"],"gainTiers":BC_ONOFF_TOTAL}],
        groups=[
            group("restaurant","dining","식당 직접 결제(지정 간편결제 제외)",10,pool="food",maxAmount=10000),
            group("coffee","cafe","커피전문점 직접 결제(지정 간편결제 제외)",10,pool="food",maxAmount=10000),
            group("bus","transit","교통 영역 시내버스(지정 간편결제 영역 거래 제외)",10,pool="transit",capTiers=[[300000,2000]]),
            group("subway","transit","교통 영역 지하철(지정 간편결제 영역 거래 제외)",10,pool="transit",capTiers=[[300000,2000]]),
            group("taxi","transit","등록 카드로 카카오T 앱 자동 결제(카카오페이 자동 결제 포함, 현장 결제 제외)",10,pool="transit",maxAmount=10000),
            group("abroad","overseas","Mastercard 대상 해외 온·오프라인 결제",10,capTiers=[[300000,5000]]),
        ] + [group("pay_"+c["key"],c["key"],"국내 온라인 또는 지정 간편결제 · "+c["label"],10,
                   pool="pay",maxAmount=10000)
             for c in CATEGORIES if c["key"] != "overseas"]),

    ZERO_UP: dict(id="hyundai-zero-up-discount", fee=30000, issuer="현대카드", minPrior=0, noPriorInput=True,
        priorText="없음", url="https://www.hyundaicard.com/upload/card/%28%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81%29%20%ED%98%84%EB%8C%80%EC%B9%B4%EB%93%9C%20ZERO%20Up%28%ED%95%A0%EC%9D%B8%ED%98%95%29_260616.pdf",
        notes="해외겸용 신용형. 국내외 대상 결제 0.8%, 지정 국내 가맹점은 부분취소 후 건당 10만원 이상이면 1.6%로 대체(중복 없음). 전월실적·월 한도 없음. 지정 외 거래, 추가할인 대상이 아닌 결제 경로는 기본 대상일 경우 아래 일반 칸에만 넣으세요. 전기·가스·수도·세금·4대보험·관리비·임대료, 초중고 학교납입금·대학 등록금, 상품권·충전, 고속도로 통행료·후불하이패스·고속버스, 무이자할부와 카드사 다른 할인 거래·해외수수료는 제외.",
        groups=[group("upgrade_"+key,key,label,.8,rateAt=100000,higherRate=1.6)
                for key,label in (
                  ("online","네이버플러스 스토어(naver.com)·쿠팡·SSG.COM·G마켓·옥션 공식 웹·앱 직접 결제(쿠팡이츠·외부 링크 제외)"),
                  ("mart","이마트·농협하나로마트·롯데마트 대상 오프라인 직접 쇼핑(온라인·SSM·임대·문화센터·주차 제외)"),
                  ("general","현대카드 등록 학원·유치원 업종 대상 결제"),
                  ("fuel","현대카드 등록 주유 업종(LPG·수소·전기 충전 제외)"),
                  ("telecom","SKT·KT·LG U+ 이동통신 정기결제(알뜰폰·결합상품·비정기 제외)"),
                )] + [group("base_"+c["key"],c["key"],"그 외 할인 대상 거래 · "+c["label"],.8)
                       for c in CATEGORIES if c["key"] not in {"rent","utility","tax"}]),

    LOCA_EAT: lotte_likit_variant("lotte-likit-eat","P13943-A13943",[
        group("restaurant","dining","롯데카드 등록 음식점 직접 결제(주점·카페·제과·백화점·마트 입점 식당 제외)",60),
        group("delivery","delivery","배달의민족·쿠팡이츠·요기요 공식 웹·앱 결제(배달원·가맹점 직접 결제 제외)",60),
        group("coffee","cafe","스타벅스·투썸플레이스·할리스·폴바셋(백화점·할인점·쇼핑몰 입점 제외)",60),
        group("member","subscription","쿠팡 로켓와우·네이버플러스 멤버십",60),
        ],"무이자할부, 포인트·선불 충전, 기프트·상품권 구입은 할인 대상에서 제외."),
    LOCA_PLAY: lotte_likit_variant("lotte-likit-play","P13949-A13949",[
        group("fuel","fuel","SK에너지·S-OIL·GS칼텍스·현대오일뱅크 주유(LPG 제외)",60),
        group("movie","general","롯데시네마·CGV·메가박스 영화표 현장 또는 공식 웹·앱 예매(상품권 제외)",60),
        group("stream","subscription","넷플릭스·왓챠·유튜브·멜론·지니 공식 웹·앱에서 신청한 자동납부",60),
        group("member","subscription","쿠팡 로켓와우·네이버플러스 멤버십",60),
        ],"스트리밍 일회성 구매·통신 합산·인앱 결제, 무이자할부·상품권·기프트·선불 구입 및 충전은 할인 대상에서 제외."),

    SAMSUNG_WELFARE: dict(id="samsung-welfare-v2", fee=0, issuer="삼성카드", minPrior=0,
        optionalPrior=True, gracePrior=300000, graceActualPrior=True,
        priorText="국내 30만원 이상 · 해외 없음",
        url="https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1688",
        notes="연회비 없는 Mastercard 신용형. 지정 쇼핑·보육·생활요금 7%는 전월 30/60/100만원에 영역별 4천/8천/1만6천원, 국내 세 영역 통합 1만/2만/4만원. 지정 스트리밍과 해외 1.5%는 별도. 국가바우처 원금·백화점 제휴 쿠폰은 월 할인 합계에서 제외. 정부 보육료·유아학비 지원액, 임신·출산지원금 이외의 바우처 사용, 무이자할부·상품권·충전·카드사 할인 거래를 대상에서 제외. 전월 인정액은 바우처, 7% 할인 받은 거래 전액, 어린이집·유치원, 무이자할부, 세금·공과금·교통·관리비·임대료 등을 제외한 카드사 인정액. 발급월·다음 달 유예는 탈회 후 재발급에 적용하지 않습니다.",
        pools={k:{"gainTiers":WELFARE_AREA} for k in ("shopping","child","bills")},
        combinedCaps=[{"pools":["shopping","child","bills"],"gainTiers":WELFARE_TOTAL}],
        groups=[
            welfare_group("shopdept","dept","지정 백화점·프리미엄아울렛 오프라인 직접 쇼핑(임대매장 제외)","shopping"),
            welfare_group("shopmart","mart","이마트·트레이더스·롯데마트·홈플러스 온오프라인 직접 쇼핑(SSM·임대매장 제외)","shopping"),
            welfare_group("shoponline","online","카드사 지정 온라인몰·마켓컬리·오아시스마켓 직접 결제","shopping"),
            welfare_group("daiso","general","다이소 오프라인 직접 결제(임대매장 제외)","shopping"),
            welfare_group("care","general","지정 병의원·약국·산후조리원·학원 오프라인, 지정 학습지, 어린이집·유치원 본인부담금","child"),
            welfare_group("books","online","YES24·인터파크 도서·알라딘·교보문고 공식 웹/앱 결제","child"),
            welfare_group("fuel","fuel","SK에너지·GS칼텍스·S-OIL 주유(LPG 제외)","child"),
            welfare_group("mgmt","rent","아파트관리비 자동납부","bills"),
            welfare_group("utilities","utility","도시가스·지정 전기요금 자동납부","bills"),
            welfare_group("social","tax","4대 사회보험 자동납부(세금은 제외)","bills"),
            welfare_group("tel","telecom","SKT·SK브로드밴드·KT·LG U+ 대상 통신요금 자동납부(결합·기기 제외)","bills"),
            welfare_group("insurance","general","생명·손해보험료와 코웨이·SK매직 대상 렌탈 자동납부(보험 일반납부 포함)","bills"),
            group("stream","subscription","넷플릭스·웨이브·티빙·왓챠·멜론·FLO 직접 정기결제(간편결제·인앱 제외)",0,
                  fixed=3000,minAmount=5000,countTiers=[[0,0],[300000,1]],requiresPrior=True),
            group("overseas","overseas","Mastercard 해외 가맹점·해외직구 대상 거래원금(별도 수수료 제외)",1.5,capTiers=[[0,500000]]),
        ]),

    MONIMO_PAY: dict(id="samsung-monimo-pay", fee=15000, issuer="삼성카드", minPrior=300000,
        priorText="30만원 이상 · 발급 유예", gracePrior=300000, graceActualPrior=True,
        extraField={"key":"login","label":"모니모 앱에 표시된 전월 로그인 100% 달성 (달성 1, 미달성 0)","max":1},
        url="https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1918",
        notes="Visa 기준. 모니모페이 국내 온·오프라인 대상 결제: 전월 로그인 인정일 100% 달성 15%, 미달성 10%, 월 1만/2만/3만원. 지정 OTT·멤버십 직접 정기결제 50%, 별도 월 5천/7천/1만원. 전월 인정액 30만/60만/100만원 기준. 발급월·다음 달은 15% 및 최소 첫 구간, 실제 인정액이 높으면 해당 한도. 전월 인정액에서 두 할인 적용 거래의 전액, 공과금·관리비·임대료·교육비·선불/상품권 등을 제외. 유튜브는 프리미엄만, 인앱·PG로 분류된 구독은 제외. 모니모페이 결제와 가맹점 직접 정기결제를 구분해서 한 거래를 두 번 넣지 마세요.",
        pools={"pay":{"gainTiers":[[300000,10000],[600000,20000],[1000000,30000]]}},
        groups=[
            group("member","subscription","넷플릭스·디즈니+·유튜브 프리미엄·티빙·FLO·쿠팡 와우·네이버플러스 대상 직접 정기결제",50,
                  capTiers=[[300000,5000],[600000,7000],[1000000,10000]]),
        ] + [group("pay_" + c["key"],c["key"],"모니모페이 대상 국내결제 · " + c["label"],10,
                   pool="pay",extraRate="login",higherRate=15,graceRate=15)
             for c in CATEGORIES if c["key"] not in {"overseas","utility","tax","transit"}]),

    SAMSUNG_SIMPLE: dict(id="samsung-id-simple", fee=7000, issuer="삼성카드", minPrior=0,
        priorText="기본 없음 · 멤버십·영화 30만원", optionalPrior=True, gracePrior=300000,
        url="https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1767",
        notes="해외겸용 카드 기준. 국내외 대상 결제 건당 10만원 미만 0.7%, 이상 1%로 한도 없음. 쿠팡 와우·컬리멤버스·네이버플러스 직접 정기결제는 50%(월 5천원); CGV·롯데시네마·메가박스 오프라인/공식 앱·웹 영화표 1만원 이상은 월 첫 해당 결제 3천원. 두 혜택은 전월 인정액 30만원 또는 발급월·다음 달에 해당할 때 적용하며 같은 건은 큰 할인만 적용합니다. 해당 가맹점의 특별 거래는 승인 순서로 별도 칸에 적고 일반 칸에 다시 넣지 마세요. 무이자할부, 상품권·충전, 공과금·임대료·교통·택시·통행료, 학교납입금과 카드사 제외 거래는 일반 칸에서 제외하세요.",
        groups=[
            group("membership","subscription","할인 대상 멤버십 직접 정기결제",.7,rateAt=100000,higherRate=1,
                  preferential={"prior":300000,"rate":50,"cap":5000}),
            group("cinema","general","할인 대상 영화관 직접 영화표",.7,rateAt=100000,higherRate=1,
                  preferential={"prior":300000,"fixed":3000,"min":10000,"count":1}),
        ] + [group("base_" + c["key"],c["key"],"일반 할인 대상 · " + c["label"],.7,rateAt=100000,higherRate=1)
             for c in CATEGORIES if c["key"] not in {"tax","transit","rent","utility"}]),

    LINE_FRIENDS: dict(id="shinhan-naver-linefriends", fee=10000, issuer="신한카드", minPrior=0,
        noPriorInput=True, priorText="없음",
        url="https://www.shinhancard.com/pconts/html/card/apply/credit/1196945_2207.html",
        notes="해외겸용 Visa 연 1만원(국내전용 7천원). 전월실적·적립 한도 없음. 네이버 쇼핑·디지털콘텐츠·NAVER.COM 점내 결제만 2%; 외부 가맹점에서 네이버페이를 쓴 경우에는 0.5%입니다. 상품권·선불 충전·무이자할부·사용한 포인트 금액·세금·4대보험·초중고 학교납입금·수도·전기·도시가스·아파트관리비·카드사의 할인 적용 거래는 아래 적립 대상에 넣지 마세요. 같은 거래를 두 칸에 입력하지 마세요.",
        groups=[
            group("naverOnline","online","네이버 적립 대상 쇼핑·점내 결제",2),
            group("naverDigital","subscription","네이버 적립 대상 디지털콘텐츠 결제",2),
        ] + [group("other_" + c["key"],c["key"],"그 밖의 적립 대상 결제 · " + c["label"],.5)
             for c in CATEGORIES if c["key"] != "tax"]),

    KBANK_HIDDEN: dict(id="bc-kbank-hidden", fee=25000, issuer="BC카드", minPrior=0,
        priorText="국내 간편결제 40만원 이상 · 해외 실적 없음",
        url="https://bccard.com/app/card/view/membc/customer/join/CardIntdMain.do?gdsno=105000",
        notes="케이뱅크 결제계좌 필요(기존 BC 바로카드 계좌 변경 조건도 공식 안내 확인). 전월 인정액은 세금·공공요금·월세·관리비·교육비·대중교통·상품권·무이자할부 등 제외 후 이 카드 금액만 입력하세요. 발급 초기 유예 적용 월은 적용 구간을 확인하세요. 해외 할인은 Mastercard만 가능하며 해외 수수료는 별도입니다.",
        groups=[
            group("online","online","네이버페이·카카오페이·쿠팡페이에 이 카드를 등록한 국내 온라인 대상 결제(현장·교통·의약품 전용몰·제약 업종 제외)",6,
                  minAmount=10000,maxAmount=50000,capTiers=[[0,0],[400000,10000],[1000000,30000],[1500000,40000]]),
            group("abroad","overseas","Mastercard의 해외 가맹점 최종 원화 거래원금(국내 PG·해외 수수료·현금서비스·가상화폐·사행성 결제 제외)",2),
        ]),

    ALPHAS: hyundai_alpha("hyundai-alphabet-s","https://www.hyundaicard.com/cpc/cr/CPCCR0201_01.hc?cardWcd=HCS",[
        group("online","online","지정 온라인몰 직접 쇼핑"),
        group("mart","mart","지정 오프라인 대형마트·슈퍼마켓"),
        group("dept","dept","지정 오프라인 백화점·프리미엄아울렛"),
    ],ALPHA_EVERYDAY),
    ALPHAR: hyundai_alpha("hyundai-alphabet-r","https://www.hyundaicard.com/cpc/cr/CPCCR0201_01.hc?cardWcd=ALR",[
        group("rent","rent","대상 아파트관리비 자동납부"),
        group("utility","utility","대상 요금 자동납부(전기·도시가스)"),
        group("tel","telecom","대상 이동통신 자동납부"),
        group("sub","subscription","대상 디지털 콘텐츠·쇼핑 멤버십 직접 정기결제"),
    ],ALPHA_EVERYDAY),
    ALPHAH: hyundai_alpha("hyundai-alphabet-h","https://card.hyundaicard.com/card/%EC%95%8C%ED%8C%8C%EB%B2%B3%EC%B9%B4%EB%93%9C.hdc",[
        group("edu","general","카드사 지정 교육·학원·유치원"),
        group("care","general","카드사 지정 병원·약국"),
    ],ALPHA_BILLS),
    ALPHAO: hyundai_alpha("hyundai-alphabet-o","https://card.hyundaicard.com/card/%EC%95%8C%ED%8C%8C%EB%B2%B3%EC%B9%B4%EB%93%9C.hdc",[
        group("fuel","fuel","대상 주유소·충전소"),
        group("car","general","대상 차량 정비소·세차장"),
    ],ALPHA_BILLS),
    ALPHAB: hyundai_alpha("hyundai-alphabet-b","https://card.hyundaicard.com/card/%EC%95%8C%ED%8C%8C%EB%B2%B3%EC%B9%B4%EB%93%9C.hdc",[
        group("beauty","general","카드사 지정 뷰티·헬스·패션 대상점"),
    ],ALPHA_EVERYDAY),

    TMONEY: dict(id="shinhan-tmoney", fee=18000, issuer="신한카드", minPrior=300000,
        url="https://www.shinhancard.com/pconts/html/card/apply/credit/1216792_2207.html",
        notes="Mastercard 기준. 모바일티머니 안드로이드 후불 등록 거래와 티머니GO 지정 앱 결제만 대상입니다. 충전·실물 교통·K-패스 별도 환급은 이 할인에 포함하지 않습니다.",
        pools={"traffic":{"gainTiers":[[300000,7000],[500000,12000],[1000000,18000]]},
               "life":{"gainTiers":[[300000,5000],[500000,10000],[1000000,15000]]}},
        groups=[
            group("mobile","transit","모바일티머니 후불 버스·지하철",30,pool="traffic"),
            group("go","transit","티머니GO 앱 등록 결제: 고속·시외버스·따릉이·킥보드·택시",20,
                  pool="traffic",daily=True,maxAmount=10000),
            group("dept","dept","현대·신세계·롯데·갤러리아 오프라인 대상 결제",5,
                  pool="life",daily=True,maxAmount=100000,countTiers=[[300000,2]]),
            group("cvs","cvs","GS25·CU·세븐일레븐·이마트24·미니스톱 현장 대상 결제",5,
                  pool="life",daily=True,maxAmount=10000,countTiers=[[300000,5]]),
            group("tel","telecom","SKT·KT·LG U+ 순수 통신요금 자동이체",5,
                  pool="life",maxAmount=50000,countTiers=[[300000,2]]),
            group("cafe","cafe","스타벅스·커피빈·카페베네·투썸·엔젤리너스 대상 결제",5,
                  pool="life",daily=True,maxAmount=10000,countTiers=[[300000,8]]),
        ]),
    ROUTINE: dict(id="woori-routine", fee=28000, issuer="우리카드", minPrior=500000,
        url="https://m.wooricard.com/ai-data/cardDetail_standard25Routine.html",
        notes="실물카드·전월 국내외 인정액 기준. 결제가 여러 혜택에 해당하면 카드사 조건의 더 큰 혜택 한 칸에만 입력하세요. ChatGPT는 해외 USD 직접 정기결제만 대상이며, 해외 사용액에 이미 넣어 중복 입력하지 마세요.",
        extraField={"key":"remaining","label":"이번 반기 해외 할인 잔여한도(원)","max":60000},
        pools={"life":{"gainTiers":ROUTINE_CAP}},
        groups=[
            group("lifeRent","rent","아파트관리비 자동납부",15,pool="life"),
            group("lifeUtility","utility","전기·가스요금 자동납부(수도요금 제외)",15,pool="life"),
            group("tel","telecom","지정 통신사 휴대전화 자동납부(결합 제외)",15,
                  countTiers=[[500000,1]],capTiers=ROUTINE_CAP),
            group("edu","general","지정 교육·학습지·도서 결제",15,capTiers=ROUTINE_CAP),
            group("rental","general","코웨이·SK인텔릭스·LG전자 렌탈 자동납부",15,capTiers=ROUTINE_CAP),
            group("digital","subscription","지정 디지털 구독 공식 자동결제",30,capTiers=ROUTINE_CAP),
            group("membership","subscription","지정 멤버십 공식 정기결제",30,capTiers=ROUTINE_CAP),
            group("pay","online","우리WON페이·네이버페이·카카오페이 대상 온라인 결제",0,
                  minAmount=50000,fixed=1000,countTiers=[[500000,3]]),
            group("abroad","overseas","정기결제와 중복되지 않는 해외 대상 결제",1.5,extraCap="remaining"),
        ]),

    SEVEN: dict(id="woori-7core", fee=50000, issuer="우리카드", minPrior=500000,
        url="https://m.wooricard.com/ai-data/cardDetail_standard7Core.html",
        notes="본인·가족 합산, 전월 인정 국내 실적. 카드사 지정 가맹점의 일반 결제만 확인해 입력하세요. 해외·무이자할부·상품권과 할인받은 이용액은 전월실적에서 제외되는 항목입니다.",
        groups=[
            group("online","online","지정 온라인몰: 쿠팡·SSG.COM·컬리·지정 인터넷면세점 공식몰",minAmount=20000,capTiers=SEVEN_CAP),
            group("mart","mart","지정 오프라인 이마트·트레이더스·롯데마트 판매 상품",minAmount=20000,capTiers=SEVEN_CAP),
            group("delivery","delivery","배민·쿠팡이츠·요기요 공식 앱 내 음식·음료 카드 결제",minAmount=20000,capTiers=SEVEN_CAP),
            group("coffee","cafe","스타벅스·투썸·폴바셋·이디야 대상 음료·식품 결제",capTiers=SEVEN_CAP),
            group("education","general","대상 오프라인 학원비·교보문고·영풍문고",capTiers=SEVEN_CAP),
            group("hospital","general","해당 업종으로 분류된 의료·동물병원 진료비",capTiers=SEVEN_CAP),
            group("fuel","fuel","SK·GS·현대오일뱅크·S-OIL 휘발유·경유·등유",capTiers=SEVEN_CAP),
        ]),
    OIL: dict(id="shinhan-deep-oil", fee=13000, issuer="신한카드", minPrior=300000,
        url="https://www.shinhancard.com/pconts/html/card/apply/credit/1188274_2207.html",
        notes="Mastercard 기준. 등록된 정유사 한 곳의 휘발유·경유·등유만 적고 다른 주유소·LPG는 빼세요. 전월 인정액에는 모든 주유소와 LPG 이용금액이 제외됩니다.",
        pools={"vehicle":{"spendTiers":OIL_SPEND},"daily":{"spendTiers":OIL_SPEND}},
        groups=[
            group("fuel","fuel","카드에 등록된 정유사 한 곳 주유",spendTiers=OIL_SPEND),
            group("vehicle","general","스피드메이트 현장 결제·등록 국내 주차장 합계",pool="vehicle"),
            group("cvs","cvs","GS25·CU 대상 일반 결제",5,pool="daily"),
            group("coffee","cafe","스타벅스·이디야 대상 일반 결제",5,pool="daily"),
            group("taxi","transit","오프라인 현장 일반 택시 결제",5,pool="daily"),
            group("movie","general","CGV 일반관, 카드 할인 선택·요청 건",0,
                  minAmount=5001,fixed=5000,daily=True,countTiers=[[300000,1],[700000,2]]),
        ]),
    STORE: dict(id="shinhan-deep-store", issuer="신한카드", minPrior=300000,
        url="https://www.shinhancard.com/pconts/html/card/apply/credit/1188279_2207.html",
        notes="전월 인정액에 할인 적용 결제 전액, 관리비, 세금, 수도요금, 4대보험 등을 빼세요. 생활쇼핑은 대상 오프라인 가맹점만, 주말 할인은 토·일 카드사 지정 가맹점만 입력하세요. 각 칸에서는 카드사 거래 순서대로 적으세요.",
        capTiers=[[300000,15000],[600000,25000],[900000,35000],[1200000,50000]],
        groups=[
            group("store","mart","생활쇼핑(동네 슈퍼 등 대상 오프라인, 대형 3사·창고형·편의점 별도 확인)",
                maxAmount=100000,countTiers=[[300000,8]],bonusAt=50000,bonusRate=5,bonusCount=4),
            group("coffee","cafe","대상 커피전문점·제과점",minAmount=10000,maxAmount=50000,daily=True,countTiers=[[300000,3]]),
            group("mall","dept","신한 지정 주말 복합쇼핑몰",minAmount=10000,maxAmount=50000,daily=True,countTiers=[[300000,3]]),
            group("mart","mart","신한 지정 주말 이마트·롯데마트·홈플러스",minAmount=10000,maxAmount=50000,daily=True,countTiers=[[300000,3]]),
            group("cinema","general","해당 주말 롯데시네마 현장 예매",0,minAmount=10000,fixed=5000,daily=True,countTiers=[[300000,3]]),
        ]),
}

def tier(values, previous):
    return next((result for floor, result in reversed(values or []) if previous >= floor), None)

def parse_group(raw, dated, ordered=False):
    if not isinstance(raw, str) or len(raw) > 3500:
        raise ValueError
    tokens = raw.split()
    if len(tokens) > 100:
        raise ValueError
    result = []
    for token in tokens:
        if ordered:
            match = re.fullmatch(r"(\d{1,2})\.(\d{1,3}):(\d{1,11}|\d{1,3}(?:,\d{3}){1,3})", token, flags=re.ASCII)
            if not match:
                raise ValueError
            day, seq, amount = int(match[1]), int(match[2]), int(match[3].replace(",", ""))
            if not 1 <= day <= 31 or seq < 1 or amount <= 0:
                raise ValueError
            result.append((day * 1000 + seq, amount))
            continue
        m = re.fullmatch(r"(?:(\d{1,2}):)?(\d{1,11}|\d{1,3}(?:,\d{3}){1,3})", token, flags=re.ASCII)
        if not m or bool(m[1]) != bool(dated):
            raise ValueError
        day = int(m[1]) if m[1] else None
        amount = int(m[2].replace(",", ""))
        if amount <= 0 or (day is not None and not 1 <= day <= 31):
            raise ValueError
        result.append((day, amount))
    return result

def evaluate_transactions(rule, spends, detail):
    if not isinstance(detail, dict):
        return [], DET_NEED, None
    try:
        previous_text = "0" if rule.get("noPriorInput") else detail.get("previous", "")
        if not isinstance(previous_text, str):
            return [], DET_NEED, None
        previous_text = previous_text.strip()
        grace_details = re.fullmatch(r"발급유예(?:\s+([0-9,]+))?", previous_text) if rule.get("gracePrior") else None
        grace = bool(grace_details and (not grace_details[1] or rule.get("graceActualPrior")))
        if grace and grace_details[1] and not re.fullmatch(r"(?:\d{1,11}|\d{1,3}(?:,\d{3}){1,3})",grace_details[1],flags=re.ASCII):
            raise ValueError
        default_prior = not previous_text and rule.get("optionalPrior")
        if not previous_text and not default_prior:
            return [], DET_NEED, None
        if not grace and not default_prior and not re.fullmatch(r"(?:\d{1,11}|\d{1,3}(?:,\d{3}){1,3})",previous_text,flags=re.ASCII):
            raise ValueError
        prior = max(rule["gracePrior"], int((grace_details[1] or "0").replace(",",""))) if grace else 0 if default_prior else int(previous_text.replace(",", ""))
        if rule.get("thresholdIsCurrent") and prior > sum(spends.values()):
            return [], DET_INVALID, None
        if prior < rule["minPrior"]:
            return [], DET_UNMET, prior
        grouped = detail.get("groups", {})
        if not isinstance(grouped,dict):
            raise ValueError
        if not any(isinstance(v,str) and v.strip() for v in grouped.values()):
            return [], DET_NEED, prior
        parsed, category_totals = {}, {}
        for g in rule["groups"]:
            txs = parse_group(grouped.get(g["key"], ""),g.get("daily",False),rule.get("orderedBenefit"))
            if g.get("singleEntry") and len(txs)>1:
                raise ValueError
            parsed[g["key"]] = txs
            cat = g["category"]
            subtotal = sum(amount for _, amount in txs)
            if g.get("overlaysPrincipal"):
                if subtotal > sum(value for key,value in spends.items() if key not in ("rent","utility","tax")):
                    raise ValueError
            else:
                category_totals[cat] = category_totals.get(cat,0) + subtotal
        if any(subtotal > spends.get(k,0) for k,subtotal in category_totals.items()):
            raise ValueError
        if sum(any(parsed[key] for key in keys) for keys in rule.get("choiceGroups", ())) > 1:
            raise ValueError
        if rule.get("aggregateBenefit"):
            model = rule["aggregateBenefit"]
            if default_prior and any(g.get("requiresPrior") and parsed[g["key"]] for g in rule["groups"]):
                return [], DET_NEED, None
            total = sum(amount for g in rule["groups"] if prior >= g.get("minPrior",0)
                        for _, amount in parsed[g["key"]])
            if total <= 0 and any(parsed.values()):
                return [], DET_UNMET, prior
            if total <= 0:
                return [], DET_NEED, prior
            value = model.get("value",1)
            if model.get("valuationDivisor"):
                field = rule["extraField"]
                vals = detail.get("extra", {})
                raw = vals.get(field["key"], "") if isinstance(vals,dict) else None
                if not isinstance(raw,str) or not raw.strip():
                    return [], DET_NEED, prior
                if not re.fullmatch(r"(?:\d{1,11}|\d{1,3}(?:,\d{3}){1,3})",raw.strip(),flags=re.ASCII):
                    raise ValueError
                parsed_value = int(raw.replace(",",""))
                if not field.get("min",1) <= parsed_value <= field["max"]:
                    raise ValueError
                value = parsed_value/model["valuationDivisor"]
            gain = (tier(model["tiers"],total) or 0) if "tiers" in model else (total//model["unit"] if model.get("rounding")=="complete_units" else (total*2+model["unit"])//(model["unit"]*2))*value
            return [{"key":"aggregate", "label":model["label"], "spend":total, "gain":gain,
                     "rate":gain/total*100, "assumed":model.get("rounding")=="complete_units" or bool(model.get("valuationDivisor")), "basis":"공식 합산 · 입력한 포인트 가치" if model.get("valuationDivisor") else "공식 합산 단위 · 소수 미산정" if model.get("rounding")=="complete_units" else "카드사 공식 합산 조건"}], DET_READY, prior
        if rule.get("orderedBenefit") == "nh-discount":
            ordered = sorted(((seq, amount, g) for g in rule["groups"]
                                                     for seq, amount in parsed[g["key"]]), key=lambda v:v[0])
            if len({seq for seq, _, _ in ordered}) != len(ordered):
                raise ValueError
            real_prior = int((grace_details[1] or "0").replace(",","")) if grace else prior
            return nh_discount_rows(ordered, real_prior), DET_READY, prior
        daily_used = {}
        for g in rule["groups"]:
            bucket = g.get("dailyExclusive")
            if not bucket:
                continue
            used = daily_used.setdefault(bucket, {})
            for day, amount in parsed[g["key"]]:
                if amount < g.get("minAmount", 1):
                    continue
                if day in used and used[day] != g["key"]:
                    raise ValueError
                used[day] = g["key"]
        if default_prior and any((g.get("preferential") or g.get("requiresPrior")) and parsed[g["key"]] for g in rule["groups"]):
            return [], DET_NEED, None
    except (ValueError, TypeError, OverflowError):
        return [], DET_INVALID, None

    extra = {}
    field = rule.get("extraField")
    if field:
        key = field["key"]
        if any(parsed[g["key"]] and prior >= g.get("minPrior",0) for g in rule["groups"]
               if g.get("extraCap") == key or g.get("pointValueKey") == key or (not grace and g.get("extraRate") == key)):
            fields = detail.get("extra", {})
            raw = fields.get(key, "") if isinstance(fields,dict) else None
            if not isinstance(raw, str) or not raw.strip():
                return [], DET_NEED, prior
            if not re.fullmatch(r"(?:\d{1,11}|\d{1,3}(?:,\d{3}){1,3})", raw.strip(), flags=re.ASCII):
                return [], DET_INVALID, None
            val = int(raw.replace(",",""))
            if val < field.get("min",0) or val > field["max"] or val % field.get("step", 1):
                return [], DET_INVALID, None
            extra[key] = val
    rows, pools, point_carry = [], {}, 0
    for g in rule["groups"]:
        if prior < g.get("minPrior",0):
            continue
        eligible_spend, gain, purchases, bonus_purchases = 0,0,0,0
        pref_used, pref_count = 0,0
        active_rate = tier(g.get("rateTiers"), prior)
        group_rate = g["rate"] if active_rate is None else active_rate
        if g.get("extraRate") and extra.get(g["extraRate"]) == 1:
            group_rate = g["higherRate"]
        if grace and "graceRate" in g:
            group_rate = g["graceRate"]
        used_days = set()
        count_cap = tier(g.get("countTiers"), prior)
        input_cap = tier(g.get("spendTiers"), prior)
        cap = extra.get(g["extraCap"]) if "extraCap" in g else tier(g.get("capTiers"), prior)
        for day, amount in parsed[g["key"]]:
            if amount < g.get("minAmount", 1) or day in used_days:
                continue
            if count_cap is not None and purchases >= count_cap:
                break
            if day is not None:
                used_days.add(day)
            purchases += 1
            amount_for_rate = min(amount, g.get("maxAmount", amount))
            if input_cap is not None:
                amount_for_rate = min(amount_for_rate,max(0,input_cap-eligible_spend))
            pool_name = g.get("pool")
            if pool_name:
                used = pools.get(pool_name, 0)
                limit = tier(rule["pools"][pool_name].get("spendTiers"), prior)
                if limit is not None:
                    amount_for_rate = min(amount_for_rate, max(0,limit-used))
                pools[pool_name] = used + amount_for_rate
            eligible_spend += amount_for_rate
            rate = group_rate
            if g.get("bonusAt") is not None and amount >= g["bonusAt"] and bonus_purchases < g["bonusCount"]:
                rate += g["bonusRate"]
                bonus_purchases += 1
            if g.get("rateAt") is not None and amount >= g["rateAt"]:
                rate = g["higherRate"]
            for minimum, value in g.get("amountRateTiers", []):
                if amount >= minimum:
                    rate = value
            base = g.get("fixed", amount_for_rate * rate / 100)
            if g.get("mileUnit"):
                unit = g["mileUnit"]
                base = MILE_WON * ((2*amount_for_rate + unit)//(2*unit)) * g.get("mileFactor", 1)
            pref = g.get("preferential")
            if pref and prior >= pref["prior"] and amount >= pref.get("min",1) and pref_count < pref.get("count",float("inf")):
                alternative = pref.get("fixed", amount * pref.get("rate",0) / 100)
                if "cap" in pref:
                    alternative = min(alternative, max(0,pref["cap"]-pref_used))
                if alternative > base:
                    base = alternative
                    pref_used += alternative
                    pref_count += 1
            if g.get("pointValueKey"):
                if g.get("pointMode")=="unit_carry":
                    units, rem = divmod(amount_for_rate,g["pointUnit"])
                    point_carry += rem
                    points = units*g["pointCount"]
                else:
                    points=(2*amount_for_rate*g["pointCount"]+g["pointUnit"])//(2*g["pointUnit"])
                gain += points*extra[g["pointValueKey"]]/100
            elif g.get("pointBasis"):
                points = (amount_for_rate * g["pointBasis"] + 5000) // 10000
                numerator, denominator = g["pointValue"]
                gain += points * numerator / denominator
            else:
                gain += floor(base+0.5) if g.get("roundHalfUp") else base
        if eligible_spend and g.get("addRate"):
            gain += min(g["addCap"], eligible_spend*g["addRate"]/100)
        if eligible_spend:
            if g.get("mileUnit"):
                shown_rate = g.get("mileFactor", 1) * MILE_WON * 100 / g["mileUnit"]
            else:
                shown_rate = group_rate * extra[g["pointValueKey"]]/100 if g.get("pointValueKey") else group_rate * g["pointValue"][0] / g["pointValue"][1] if g.get("pointBasis") else group_rate
            rows.append(dict(key=g["key"],label=g["label"],spend=eligible_spend,rate=shown_rate,
                cap=cap,capAssumed=False,assumed=bool(g.get("pointValueKey")),gain=gain if cap is None else min(gain,cap),
                pool=g.get("pool"), basis="완성 적립 단위 · 입력한 포인트 가치" if g.get("pointMode")=="unit_carry" else "건별 포인트 반올림 · 입력한 포인트 가치" if g.get("pointValueKey") else "납부한 이용건별 마일리지 반올림" if g.get("mileUnit") else "매입 건별 포인트 반올림 후 가치 환산" if g.get("pointBasis") else "기본 + 추가 적립(별도 한도)" if g.get("addRate") else "직접 입력한 대상 거래에 건별·횟수 조건 적용"))
    if point_carry:
        carry=rule["pointCarry"]
        count=(point_carry+carry["unit"]-1)//carry["unit"]*carry["pointCount"]
        rows.append(dict(key="point_carry",label="절사 잔액 합산 후 다음 달 기본 포인트",spend=0,rate=0,
                  gain=count*extra[carry["pointValueKey"]]/100,assumed=True,pool=None,basis="공식 잔액 합산 · 입력한 포인트 가치"))
    mileage = rule.get("mileagePools")
    if mileage:
        unit, won = mileage["unit"], mileage["mileWon"]
        base_rows = [r for r in rows if r["pool"] in (mileage["basePool"],mileage["bonusPool"])]
        if base_rows:
            base = sum(r["spend"] for r in base_rows)
            bonus = sum(r["spend"] for r in base_rows if r["pool"] == mileage["bonusPool"])
            rows = [r for r in rows if r not in base_rows]
            for key, label, amount, max_miles in [
                ("base_miles","기본 마일리지",base,None),
                ("bonus_miles","해외·국내면세점 추가 마일리지",bonus,mileage["bonusMaxMiles"]),
            ]:
                if amount:
                    miles = (2*amount + unit)//(2*unit)
                    if max_miles is not None:
                        miles = min(max_miles,miles)
                    rows.append(dict(key=key,label=label,spend=amount,rate=won*100/unit,
                        cap=None if max_miles is None else max_miles*won,capAssumed=False,
                        gain=miles*won,pool=None,basis="결제월 적립 대상 총액을 합산해 별도 반올림"))
    for pool, limits in rule.get("pools", {}).items():
        pool_cap = tier(limits.get("gainTiers"), prior)
        selected = [row for row in rows if row["pool"] == pool]
        pool_gain = sum(row["gain"] for row in selected)
        if pool_cap is not None:
            for row in selected:
                row["groupCap"] = pool_cap
                if pool_gain > pool_cap:
                    row["gain"] *= pool_cap / pool_gain
    for combo in rule.get("combinedCaps", []):
        limit = tier(combo["gainTiers"], prior)
        selected = [r for r in rows if r.get("pool") in combo["pools"]]
        gross = sum(r["gain"] for r in selected)
        if limit is not None:
            for r in selected:
                r["combinedCap"] = limit
                if gross > limit:
                    r["gain"] *= limit/gross
    cap = tier(rule.get("capTiers"), prior)
    combined = sum(row["gain"] for row in rows)
    if cap is not None:
        for row in rows:
            row["groupCap"] = cap
            if combined > cap:
                row["gain"] *= cap / combined
    return rows, DET_READY, prior


def nh_discount_rows(ordered, real_prior):
    base_used = total_life = 0
    daily, life, rows = {}, {}, {}
    for sequence, amount, g in ordered:
        day = sequence // 1000
        day_used = daily.get(day, 0)
        area = g.get("life")
        base_rate = g.get("baseRate", 0)
        base = min(10000-day_used, 40000-base_used, amount * base_rate / 100)
        chosen_life = min(5000-life.get(area, 0), 20000-total_life, amount*g["rate"]/100) if area and real_prior >= 400000 else 0
        if chosen_life and chosen_life >= base:
            total_life += chosen_life
            life[area] = life.get(area, 0) + chosen_life
            gain, suffix, rate, cap = chosen_life, "life", g["rate"], 5000
        elif base:
            base_used += base
            daily[day] = day_used + base
            gain, suffix, rate, cap = base, "base", base_rate, 40000
        else:
            continue
        key = g["key"] + "_" + suffix
        row = rows.setdefault(key, dict(key=key,label=g["label"] + (" (생활)" if suffix=="life" else " (기본)"),
             spend=0,rate=rate,cap=cap,capAssumed=False,gain=0,pool=None,basis="결제 순서별 기본·생활 중 큰 할인 하나"))
        row["gain"] += gain
        row["spend"] += amount
    return list(rows.values())
