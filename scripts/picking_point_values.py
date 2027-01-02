"""Valuation audit for the 118-card comparison, keyed by product, not issuer."""
from decimal import Decimal

MILE_WON = 10
EUR_KRW_AS_OF = "2026-12-31"
EUR_KRW = Decimal("1406.06")
ALL_WON = float(EUR_KRW * Decimal("20") / Decimal("1000"))
HOTEL_POINT_WON = {"Hyatt": 24, "Marriott": 9.5, "Hilton": 5.4, "IHG": 8.1}
# display_name, won/unit, use type. 'restricted' is face value, not bank cash.
VALUES = {
    "pointree": ("KB 포인트리", 1, "일부 적립분 현금 환급 가능"),
    "myshinhan": ("마이신한포인트", 1, "카드사 사용가"),
    "samsung": ("삼성카드 포인트", 1, "카드대금 차감가"),
    "hanamoney": ("하나머니", 1, "카드사 사용가"),
    "woori": ("모아포인트·우리WON꿀머니", 1, "카드사 사용가"),
    "nh": ("NH포인트", 1, "카드사 사용가"),
    "ibk": ("IBK포인트", 1, "카드사 사용가"),
    "bctop": ("BC TOP포인트", 1, "현금 캐시백 기준"),
    "lpoint": ("롯데 L.POINT", None, "기본 계산에 연결된 상품 없음"),
    "mpoint": ("현대 M포인트", 2/3, "H-Coin 전환 기준"),
    "mr": ("현대 아멕스 MR", 10, "비교 추정가"),
    "skypass": ("대한항공 마일", MILE_WON, "비교 추정가"),
    "marriott": ("메리어트 본보이", HOTEL_POINT_WON["Marriott"], "숙박 비교 추정가"),
    "hilton": ("힐튼 Honors", HOTEL_POINT_WON["Hilton"], "숙박 비교 추정가"),
    "hyatt": ("월드 오브 하얏트", HOTEL_POINT_WON["Hyatt"], "숙박 비교 추정가"),
    "ihg": ("IHG One Rewards", HOTEL_POINT_WON["IHG"], "숙박 비교 추정가"),
    "accor": ("아코르 ALL", ALL_WON, "적격 숙박 차감·기준환율"),
    "npay": ("Npay 포인트", 1, "지정 사용처 결제가·현금 아님"),
    "kakaopay": ("카카오페이포인트", 1, "지정 사용처 결제가·현금 아님"),
    "coupang": ("쿠팡캐시", 1, "쿠팡 결제가·현금 아님"),
    "blue": ("블루멤버스 포인트", 1, "지정 사용처 결제가·현금 아님"),
    "nol": ("NOL 포인트", 1, "지정 사용처 결제가·현금 아님"),
}
SOURCES = {
    "pointree":"https://card.kbcard.com/BON/DVIEW/HBAMCXPRISVC0080",
    "myshinhan":"https://www.shinhancard.com/pconts/html/benefit/my/point/pointExplain/CONFM50047/CONFM50047R01.html",
    "samsung":"https://www.samsungcard.com/home/benefit/point/PGHPPCPBenefitPointApplyPricePayment001",
    "hanamoney":"https://m.hanacard.co.kr/MPAHMN000M.web",
    "woori":"https://pc.wooricard.com/dcpc/totSearch.do?gubn=01&mGubn=W&searchTerm=da",
    "nh":"https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=90010089",
    "ibk":"https://ibk.co.kr/common/navigation.ibk?linkUrl=%2Fmall%2Fcard%2Fbenefit%2Fibk_benefit.jsp&pageId=CA05100000",
    "bctop":"https://www.bccard.com/app/card/ContentsLinkActn.do?pgm_id=ind0487",
    "mpoint":"https://www.hyundaicard.com/cph/ma/CPHMA0101_01.hc",
    "accor":"https://all.accor.com/loyalty-program/en/reasontojoin/index.vhtml?merchantid=MS-9530&sourceid=Direct_Access",
    "npay":"https://help.pay.naver.com/faq/content.help?faqId=11558",
    "kakaopay":"https://contents.kakaopay.com/contents/2326",
    "coupang":"https://news.coupang.com/archives/64434/",
    "lpoint":"https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P15648-A15648",
    "blue":"https://www.hyundai.com/kr/ko/service-membership/bluemembers/bluemembers-point/point-saveuse?type=02",
}
PRODUCTS = {
    "pointree": ("BeV Ⅲ 카드",),
    "myshinhan": ("신한카드 Hi-Point Plan+", "신한카드 Point Plan", "신한카드 SOL트래블", "신한카드 The CLASSIC-Y", "신한카드 처음(ANNIVERSE)","신한카드 The BEST-XO"),
    "samsung": ("THE iD. 1st", "THE iD. PLATINUM(포인트)"),
    "hanamoney": ("JADE Classic","JADE First","JADE First Centum","JADE Prime","트래블로그 신용카드","트래블로그+(플러스) 신용카드","MOVING카드 ALLDAY모드","MOVING카드 ONLINE모드","MOVING카드 LIFE모드","MOVING카드 GLOBAL모드","MOVING카드 PLAY모드"),
    "woori": ("THE SHOPPER","the OPUS silver"),
    "nh": ("zgm Easy","클래시 트래블카드","zgm.일본여행중 카드"),
    "ibk": ("IBK포인트3.8 (신용)","IBK포인트(신용)"),
    "mpoint": ("현대카드M","현대카드 Summit","현대카드 the Purple","the Green Edition4","the Orange"),
    "mr": ("American Express The Platinum Card® Edition2","American Express® Gold Card Edition2","American Express® Green Card Edition2"),
    "skypass": ("삼성카드 & MILEAGE PLATINUM (스카이패스)","신한카드 Air One","하나 스카이패스 아멕스 플래티늄 카드","트래블로그 SKYPASS 신용카드","THE 1 (스카이패스)","신한카드 The ACE BLUE LABEL","대한항공카드 300","대한항공카드 the First Edition2","대한항공카드 060","대한항공카드 120","카드의정석 EVERY MILE SKYPASS","HERITAGE Smart [대한항공 마일리지형]","카드의정석2 MILE&POINT","BeV V카드(스카이패스형)","I-Mileage (대한항공)","DIGILOCA SKYPASS"),
    "marriott": ("메리어트 본보이™ 더 베스트 신한카드","메리어트 본보이 더 프레스티지™ 삼성카드"),
    "hilton": ("힐튼 아너스 아멕스","힐튼 아너스 아멕스 프리미엄"),
    "accor": ("ALL 우리카드 Premium","ALL 우리카드 Infinite"),
    "npay": ("네이버페이 라인프렌즈 신한카드","네이버 현대카드 Edition3","네이버페이 taptap"),
    "kakaopay": ("카카오페이 신용카드",),
    "coupang": ("쿠팡 와우카드",),
    "blue": ("Hyundai Mobility(모빌리티) Platinum",),
    "nol": ("NOL 카드",),
}
BY_PRODUCT = {name: key for key, names in PRODUCTS.items() for name in names}
assert len(BY_PRODUCT) == sum(map(len, PRODUCTS.values()))

def point_description(name):
    key = BY_PRODUCT.get(name)
    if not key:
        return ""
    label, won, use = VALUES[key]
    suffix = f" · 환율 기준일 {EUR_KRW_AS_OF}" if key == "accor" else ""
    unit = "마일" if key == "skypass" else "P"
    value = f"{won:.4g}"
    sign = "=" if won in (1, 10) else "≈"
    return f"{label} 1{unit}{sign}{value}원 · {use}{suffix}"
