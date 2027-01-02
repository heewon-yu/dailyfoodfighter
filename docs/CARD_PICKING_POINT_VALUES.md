# 피킹률 계산기 포인트·마일리지 환산

확인일: 2026-12-10 KST. 후보 118장 전체를 확인하되 카드사 명칭만으로 적립 프로그램을 추정하지 않는다. 계산에 연결되는 상품은 `scripts/picking_point_values.py`의 상품별 목록으로 관리한다. 유형마다 포인트 잔액을 현금으로 받을 수 있다는 뜻은 아니다.

| 적립 단위 | 비교용 원화 | 적용 성격 | 목록 연결 | 근거 |
|---|---:|---|---:|---|
| KB 포인트리 | 1 | 일부 적립분 현금 환급 가능 | 1장 | [공식 안내](https://card.kbcard.com/BON/DVIEW/HBAMCXPRISVC0080) |
| 마이신한포인트 | 1 | 카드사 사용가 | 6장 | [공식 안내](https://www.shinhancard.com/pconts/html/benefit/my/point/pointExplain/CONFM50047/CONFM50047R01.html) |
| 삼성카드 포인트 | 1 | 카드대금 차감가 | 2장 | [공식 안내](https://www.samsungcard.com/home/benefit/point/PGHPPCPBenefitPointApplyPricePayment001) |
| 하나머니 | 1 | 카드사 사용가 | 11장 | [공식 안내](https://m.hanacard.co.kr/MPAHMN000M.web) |
| 모아포인트·우리WON꿀머니 | 1 | 카드사 사용가 | 1장 | [공식 안내](https://pc.wooricard.com/dcpc/totSearch.do?gubn=01&mGubn=W&searchTerm=da) |
| NH포인트 | 1 | 카드사 사용가 | 3장 | [공식 안내](https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=90010089) |
| IBK포인트 | 1 | 카드사 사용가 | 2장 | [공식 안내](https://ibk.co.kr/common/navigation.ibk?linkUrl=%2Fmall%2Fcard%2Fbenefit%2Fibk_benefit.jsp&pageId=CA05100000) |
| BC TOP포인트 | 1 | 현금 캐시백 기준 | 0장 | [공식 안내](https://www.bccard.com/app/card/ContentsLinkActn.do?pgm_id=ind0487) |
| 롯데 L.POINT | — | 기본 계산에 연결된 상품 없음 | 0장 | [공식 안내](https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P15648-A15648) |
| 현대 M포인트 | 0.6667 | H-Coin 전환 기준 | 4장 | [공식 안내](https://www.hyundaicard.com/cph/ma/CPHMA0101_01.hc) |
| 현대 아멕스 MR | 10 | 비교 추정가 | 3장 | 프로젝트 비교 기준 또는 상품설명서 |
| 대한항공 마일 | 10 | 비교 추정가 | 15장 | 프로젝트 비교 기준 또는 상품설명서 |
| 메리어트 본보이 | 9.5 | 숙박 비교 추정가 | 2장 | 프로젝트 비교 기준 또는 상품설명서 |
| 힐튼 Honors | 5.4 | 숙박 비교 추정가 | 2장 | 프로젝트 비교 기준 또는 상품설명서 |
| 월드 오브 하얏트 | 24 | 숙박 비교 추정가 | 0장 | 프로젝트 비교 기준 또는 상품설명서 |
| IHG One Rewards | 8.1 | 숙박 비교 추정가 | 0장 | 프로젝트 비교 기준 또는 상품설명서 |
| 아코르 ALL | 28.1212 | 적격 숙박 차감·기준환율 | 2장 | [공식 안내](https://all.accor.com/loyalty-program/en/reasontojoin/index.vhtml?merchantid=MS-9530&sourceid=Direct_Access) |
| Npay 포인트 | 1 | 지정 사용처 결제가·현금 아님 | 3장 | [공식 안내](https://help.pay.naver.com/faq/content.help?faqId=11558) |
| 카카오페이포인트 | 1 | 지정 사용처 결제가·현금 아님 | 1장 | [공식 안내](https://contents.kakaopay.com/contents/2326) |
| 쿠팡캐시 | 1 | 쿠팡 결제가·현금 아님 | 1장 | [공식 안내](https://news.coupang.com/archives/64434/) |
| 블루멤버스 포인트 | 1 | 지정 사용처 결제가·현금 아님 | 1장 | [공식 안내](https://www.hyundai.com/kr/ko/service-membership/bluemembers/bluemembers-point/point-saveuse?type=02) |
| NOL 포인트 | 1 | 지정 사용처 결제가·현금 아님 | 1장 | 프로젝트 비교 기준 또는 상품설명서 |

- 대한항공 10원/마일은 사이트의 비교 가정이며, 실제 보너스 발권 가치나 현금가가 아니다.
- 아코르 ALL: 적격 숙박 1,000P=€20, 2026-12-31 ECB EUR/KRW 1406.06 (https://www.ecb.europa.eu/stats/exchange/eurofxref/shared/pdf/2026/12/20261231.pdf). 국내 기본 적립은 월 인정 청구액 3,000원당 1P를 소수점 버림. 연간 보너스·바우처는 기본 적립에 포함하지 않는다.
- 롯데 디지로카 London의 기본 캐시백은 포인트가 아니다. KB 쿠팡 와우카드의 쿠팡캐시는 포인트리가 아니다. 포인트리·BC TOP·하얏트·IHG 등은 적용할 상품이 확인될 때만 점수를 부여한다.
- 월 합계만으로 실제 거래별 절사·반올림을 재현할 수 없는 상품은 추정치임을 표시한다. 전월실적 충족 가정과 별도 실적·가맹점·건당 조건의 구분은 유지한다.
- 월 정기 검증: 변경 상품의 적립 단위, 사용 가치, 기본률, 포인트 단위 한도와 원화 한도, 공통 제외 항목을 확인한 뒤 같은 소비를 넣어 두 구현을 대조한다.

2027-01-02 변경 상품: BeV Ⅲ(포인트리), BEST-XO(마이신한포인트형), DIGILOCA SKYPASS(대한항공 10원/마일), the Orange(M포인트 2/3원), ALL Infinite(ALL). 이전 차트 이탈 상품은 비교 목록에서 제외하며 이전 산식은 별도 회귀 검증에 보존한다. ALL 포인트 비교단가는 ECB 12/31 EUR/KRW 기준으로 동시에 갱신했다.
