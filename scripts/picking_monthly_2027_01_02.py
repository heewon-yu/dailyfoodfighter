"""Jan 2 verified changes. December chart is discovery only, not a ranking input."""
import json
from pathlib import Path
from copy import deepcopy
from card_picking_data import CATEGORIES
from picking_benefit_layers import cat
from picking_point_values import ALL_WON

CHART = json.loads(Path(__file__).with_name('picking_chart_2026_12.json').read_text())
RANKS = {r['discoveryId']:r['discoveryRank'] for r in CHART}
assert list(RANKS.values()) == list(range(1,101))
KEYS = tuple(c['key'] for c in CATEGORIES)
PUBLIC = {'rent','utility','tax'}
LOTTE = PUBLIC | {'transit'}
def base(rate, excluded=PUBLIC, basis='공식 기본율 · 적격 월 합계 추정'):
    return {k:cat(rate,basis=basis,unlimited=True) for k in KEYS if k not in excluded}
def rule(rate, cap=None, basis='공식 조건 충족 가정', **kw):
    return cat(rate,cap,basis=basis,unlimited=cap is None,**kw)
def record(name, issuer, url, fee, prior, cats, cond, summary, *, maxbase=None, excluded=PUBLIC, point=None, fee_text=None, pre_text=None, status='verified_base', perf=None, discount=None):
    return dict(name=name,issuer=issuer,detailUrl=url,annualFee=fee,feeText=fee_text or f'{fee:,}원',preMonth=prior,preMonthText=pre_text or (f'{prior//10000}만원' if prior else '없음'),verifiedOn='2027-01-02',officialNote=summary,conditionSummary=summary,conditionTags=[],benefits=[summary],cats=cats,condCats=cond,confCats={},condExcluded=[],reviewOnly=False,benefitStatus=status,components=[],type='simple',perfOut=[perf or '관리비·공과금·세금, 상품권·충전 등 제외 기준은 공식 약관 참조'],perfIn=[],perfDiscount='',perfExcluded=sorted(excluded),discountCounts=discount,voucherFixed=0,voucherVariable=False,voucherConservative=0,voucherNote='',voucherItems=[],cashback=0,cashbackNote='',**({'maxBaseCats':maxbase} if maxbase is not None else {}))

NEW={}
# Point-type representative: no combined averaging of incompatible mileage variant. Max assumes 3m prior.
name='신한카드 The BEST-XO'
xo=base(1.0); xm=base(1.5)
NEW[2807]=record(name,'신한카드','https://www.shinhancard.com/pconts/html/card/apply/premium/1231479_2205.html?EntryLoc2=3521&btnApp=DP1W&empSeq=505',300000,500000,xo,{
    'overseas':rule(1,stacking=True,basis='해외 일시불 추가 1%'),
    'fuel':rule(3,20000,stacking=True,basis='휘발유·경유·등유 추가 3%'),
    'cafe':{**rule(50,10000,basis='지정 커피 4천원 이상 건당 2천원, 월 5회',minimum_spend=4000),'rewardStepSpend':4000,'rewardStepGain':2000},
},'마이신한포인트형 기준. 실적 50만원 기본 1%; 300만원 최대 기본 1.5%, 해외 일시불 추가 1%, 주유 추가 3%(2만P), 지정 커피 4천원 이상 월 5회. 할인 받은 거래 리워드 제외. 간편결제 0.5%(3만P)·택시 7%(2만원)는 16개 입력에서 결제수단·택시를 구분할 수 없어 별도 안내. 스카이패스형과 합산하지 않음.',maxbase=xm,pre_text='50만원 / 최대 300만원',fee_text='300,000원(포인트 해외겸용)',perf='관리비·공과금·세금·4대보험·상품권·충전·학교납입금 제외',discount=None)
# AMEX no-limit variant; Mastercard overseas cap is distinct and explicitly annotated.
name='DIGILOCA SKYPASS'
NEW[2888]=record(name,'롯데카드','https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P15673-A15673',20000,0,{**base(1,LOTTE),"overseas":rule(2,basis="AMEX 해외 1천원당 2마일")},{},'AMEX 기준 전월실적·적립한도 없이 국내 1천원당 1마일·해외 2마일. MASTER 해외 월 2천마일 초과 1마일. 건당 1천원 미만 적립 제외·월 절사액 합산으로 실제 적립 차이 가능. 1마일=10원.',excluded=LOTTE,perf='대중교통·택시·관리비·세금·공과금·상품권·충전·무이자할부 등 적립 제외')
name='LOCA LIKIT'
NEW[2228]=record(name,'롯데카드','https://m.lottecard.co.kr/xfront/card/card-detail/?vtCdKndC=P13746-A13746&bId=52988',10000,400000,{}, {'cafe':rule(60,10000,basis='스타벅스 간편결제 조건 60%'), 'transit':rule(10,5000,basis='시내버스·지하철 10%'), 'telecom':rule(10,5000,basis='SKT·KT·LGU+ 이동통신 자동납부'), 'delivery':rule(5,5000,basis='배민·쿠팡이츠 직접 앱 결제')},'공통 적립 없음. 전월 40만원, 스타벅스 최대 60%(1만원), 버스·지하철 10%(5천원), 지정 이동통신 자동납부 10%(5천원), 배민·쿠팡이츠 5%(5천원). 영화는 별도 입력이 없어 미합산. 할인된 결제 전액 실적 제외.',excluded=LOTTE,status='verified_conditional',discount=False)
name='LOCA Professional'
NEW[2636]=record(name,'롯데카드','https://m.lottecard.co.kr/xfront/card/card-detail/?vtCdKndC=P14715-A14715',300000,0,base(1,LOTTE),{k:rule(2,basis='적격 이용 후 즉시결제 또는 Weekly 자동결제') for k in KEYS if k not in LOTTE},'국내외 1% 캐시백; 적격 일시불 즉시결제(5영업일 이내) 또는 Weekly 자동결제(주 합계 5만원 이상 정상 출금)로 추가 1%, 중복 없음. 세금·관리비·공과금·교통·택시·상품권·무이자할부·LOCA 나누기 제외.',excluded=LOTTE)
name='BeV Ⅲ 카드'
bev=base(1.1,PUBLIC|{'fuel'}); bmax=base(1.3,PUBLIC|{'fuel'})
NEW[133]=record(name,'KB국민카드','https://card.kbcard.com/cards/products/premium-cards/bev3-card',210000,500000,bev,{'dept':rule(1.5,basis='주말 지정 면세점·아울렛'), 'fuel':rule(100/1700*100,400000*100/1700,basis='전월 100만원 주유 40만원까지 리터당 100원; 1700원/L 가정')},'MASTER 21만원. 전월 50만원 주중 1.1%·주말 1.3% 포인트리; 지정 주말 프리미엄 쇼핑 1.5%; 주유 전월 50/100만원, 이용액 20/40만원까지 리터당 100원, 주유 포인트 미적립. 주유가 1700원/L 추정. 월~목 일상쇼핑 1.3%는 최대 기본과 동일. 세금·공과금·무이자할부 제외.',maxbase=bmax,pre_text='50만원 / 주유 최대 100만원',fee_text='210,000원(MASTER)',excluded=PUBLIC|{'transit'})
# Refine base fuel separately: rate with 20만원 spend cap in confirmed layer? Fuel price and eligible fuel types are conditional only.
name='the Orange'
rate=1*(2/3); special=10*(2/3); cap=10000*(2/3)
NEW[2944]=record(name,'현대카드','https://www.hyundaicard.com/upload/card/20260330_%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_the%20Orange.pdf',200000,500000,base(rate),{
    'online':rule(special,cap,basis='지정 온라인몰 10% M포인트'), 'dining':rule(special,cap,basis='일반음식점 10% M포인트'), 'subscription':rule(special,group='orange-tech',group_cap=cap,basis='지정 구독 10% M포인트'), 'telecom':rule(special,group='orange-tech',group_cap=cap,basis='지정 통신 자동납부 10% M포인트')},'전월 50만원 국내외 1% M포인트(2/3원 환산), 전월 100만원 지정 온라인몰·음식점·웰니스·테크 10% M포인트, 영역별 1만P. 통신·구독은 테크 한도 공유. 한도 초과 기본 적립. 웰니스·앱마켓 별도 입력 없음. 관리비·공과금·세금·상품권·무이자할부 등 제외.',pre_text='50만원 / 최대 100만원')
name='ALL 우리카드 Infinite'
# Monthly broad-category estimated point gain; issuer aggregates each billing class and rounds to nearest point.
rate=1.3*ALL_WON/3000*100; foreign=3*ALL_WON/3000*100
ac=base(rate,PUBLIC|{'overseas'}); mx=base(rate,PUBLIC)
NEW[2613]=record(name,'우리카드','https://m.wooricard.com/dcmw/yh1/crd/crd01/M1CRD101S02.do?cdPrdCd=103187',500000,0,ac,{'overseas':rule(foreign,4000*ALL_WON,basis='전월 50만원 해외 3000원당 3 ALL P, 4000P 한도')},'국내 일반 3000원당 1.3 ALL P 무실적, 전월 50만원 해외 3P·아코르 호텔 숙박/식음 5P, 특별 합산 4000P 한도 초과 기본 적립. 호텔은 16개 입력에서 분리가 안되어 미합산. 월 청구 구분별 적립 반올림과 실제 결과 차이 가능, ALL 1P=€0.02 비교환산. 연간 보너스 미합산.',maxbase=mx,pre_text='없음 / 특별 50만원')

# Historical product math stays in the old input modules; it is not a current recommendation after dropping out of the chart.
def refresh(cards):
    rows=[]
    for row in cards:
        key=row.get('discoveryId')
        if key is not None and key not in RANKS:
            continue
        if key in RANKS:
            row['discoveryRank']=RANKS[key]
        if row['name']=='K-패스 (신용)' and row['issuer']=='IBK기업은행':
            row['name']='IBK 모두의카드(신용)'
            row['detailUrl']='https://one.ibk.co.kr/cyber/newibkDetailCyber.ibk?category=1&srno=317336'
            row['officialNote']+=' · 공식 상품명 모두의카드(신용). 기존 K-패스(신용)과 동일 상품.'
        rows.append(row)
    for key,row in NEW.items():
        assert key in RANKS
        rows.append(dict(deepcopy(row),discoveryId=key,discoveryRank=RANKS[key]))
    assert {c['discoveryId'] for c in rows if 'discoveryId' in c}==set(RANKS)
    assert len({(c['issuer'],c['name']) for c in rows})==len(rows)==118
    return rows
