## 1차 운영 배포

- 2026-12-09 21:47 KST, Cloudflare Production 성공. [배포 커밋 `ddac8e2`](https://github.com/heewon-yu/dailyfoodfighter/commit/ddac8e27bf11e471c054e78ba2c2125be5232f8a), [확정 118장 데이터](https://github.com/heewon-yu/dailyfoodfighter/blob/ddac8e27bf11e471c054e78ba2c2125be5232f8a/card/picking/picking-data.json).
- 신용카드 118장 = 기존 45장 + 카드고릴라 TOP100 − 중복 27장. 후보 순위는 피킹률 점수에 사용하지 않는다. 기본 계산 63장, 조건부 계산 일부 구현 42장, 공통 기본 혜택 없음 확인 13장.
- 독립 예상금액 383건, Python·JS 대조 1,209건, Jekyll, 실제 Chromium(375·1440px) 통과. 아래 카드별 건수는 독립 기대값 검증만 센다. 0건은 독립 기대값 추가 대상이지 카드가 목록에서 빠졌다는 뜻이 아니다.
- 2차는 아래 담당별로 별도 진행한다. 공통 기본 없는 13장은 지정 혜택부터 계산화. 42장은 이미 적용한 조건을 유지하며 빠진 상세부터, 기본 63장은 지정·우대 등 상세부터 추가한다.


## 동일 소비 시나리오 TOP5

입력은 기존 50장판과 동일하다. 거래별 금액·가맹점이 없으면 해당 조건부 혜택은 자동 산정하지 않는다. 월 혜택과 월 피킹률 기준이다.

### 151만원 기본

- 기존 50장판: 알파벳카드S 25,000원 (1.66%) → 카드의정석2 SUPER 24,600원 (1.63%) → 알파벳카드R 23,000원 (1.52%) → 별다줄카드 21,000원 (1.39%) → 신한카드 처음(ANNIVERSE) 20,000원 (1.32%)

- 신규 118장 1차판: 카드의정석2 SUPER 24,600원 (1.63%) → 대한항공카드 060 18,450원 (1.22%) → 대한항공카드 120 18,450원 (1.22%) → 대한항공카드 300 18,450원 (1.22%) → 대한항공카드 the First Edition2 18,450원 (1.22%)

### 온라인·배달 중심

- 기존 50장판: 쿠팡 와우카드 23,800원 (2.38%) → 알파벳카드S 22,500원 (2.25%) → 신한카드 Deep Store 20,000원 (2.00%) → NOL 카드 20,000원 (2.00%) → 카드의정석2 SUPER 20,000원 (2.00%)

- 신규 118장 1차판: 카드의정석2 SUPER 20,000원 (2.00%) → 대한항공카드 060 15,000원 (1.50%) → 대한항공카드 120 15,000원 (1.50%) → 대한항공카드 300 15,000원 (1.50%) → 대한항공카드 the First Edition2 15,000원 (1.50%)

### 고정비·교통 중심

- 기존 50장판: 알파벳카드S 25,000원 (2.38%) → 별다줄카드 19,500원 (1.86%) → 신한카드 Deep Store 15,000원 (1.43%) → 카드의정석2 SUPER 14,000원 (1.33%) → 신한카드 Simple Plan+ 10,500원 (1.00%)

- 신규 118장 1차판: 카드의정석2 SUPER 14,000원 (1.33%) → 대한항공카드 060 10,500원 (1.00%) → 대한항공카드 120 10,500원 (1.00%) → 대한항공카드 300 10,500원 (1.00%) → 대한항공카드 the First Edition2 10,500원 (1.00%)

### 해외·일반 중심

- 기존 50장판: NOL 카드 50,000원 (3.33%) → 트래블로그 신용카드 31,500원 (2.10%) → 카드의정석2 SUPER 30,000원 (2.00%) → 삼성카드 & MILEAGE PLATINUM (스카이패스) 27,750원 (1.85%) → 신한카드 Air One 27,750원 (1.85%)

- 신규 118장 1차판: 신한카드 Air One 33,000원 (2.20%) → 카드의정석 EVERY MILE SKYPASS 33,000원 (2.20%) → 신한카드 Hi-Point Plan+ 30,000원 (2.00%) → 카드의정석2 SUPER 30,000원 (2.00%) → 트래블로그 신용카드 29,000원 (1.93%)

### 경계: 무실적·교통 제외·해외 상한

- 기존 50장판: 카드의정석2 SUPER 53,200원 (2.00%) → 신한카드 Simple Plan+ 52,400원 (1.97%) → LOCA LIKIT 2.0 51,200원 (1.92%) → 트래블로그 신용카드 51,000원 (1.92%) → LOCA LIKIT 1.5 38,300원 (1.44%)

- 신규 118장 1차판: 트래블로그 신용카드 59,933원 (2.25%) → 트래블로그+(플러스) 신용카드 59,933원 (2.25%) → 카드의정석 EVERY MILE SKYPASS 54,000원 (2.03%) → 신한카드 Simple Plan+ 52,400원 (1.97%) → 카드의정석2 SUPER 52,000원 (1.95%)

### 0원

- 기존 50장판: 추천 없음

- 신규 118장 1차판: 추천 없음

## 118장 카드별 분담표

표기: 기본 1차 = 기본 규칙, 조건부 일부 = 적용된 거래·조건이 있으나 상세 완료 아님, 공통 없음 = 2차에서 지정 혜택을 계산화. 각 카드의 공식 메모는 배포 데이터에서도 조회 가능.

### BC카드 (4장)

- [BC 바로 On&Off 카드](https://www.bccard.com/app/card/contents/CreditCardMain.do?gdsno=1020400000) · 조건부 일부 · 독립 10건 · bc-baro-onoff

- [BC 바로 케이뱅크 히든카드](https://bccard.com/app/card/view/membc/customer/join/CardIntdMain.do?gdsno=105000) · 조건부 일부 · 독립 10건 · bc-kbank-hidden

- [모두의카드](https://www.bccard.com/down/individual/customer/103112.pdf#page=2) · 조건부 일부 · 독립 6건 · bc-baro-all-kpass

- [신세계 BC 바로 SEVEN FLEX](https://www.bccard.com/down/individual/customer/101883.pdf#page=2) · 조건부 일부 · 독립 4건 · bc-shinsegae-seven-flex

### IBK기업은행 (5장)

- [I-ALL](https://www.ibk.co.kr/cardbiz/detailBizNew.ibk?PDCD=0001&PDGR_CD=11&PDLN_CD=12&PDTM_CD=338&pageId=CA01020000) · 조건부 일부 · 독립 9건 · ibk-i-all

- [I-Mileage (대한항공)](https://m.bccard.com/app/mobileweb/CardDetail.do?cardGdsNo=1034010000&exec=cardDetail) · 조건부 일부 · 독립 9건 · ibk-i-mileage-skypass

- [IBK포인트(신용)](https://www.ibk.co.kr/cardbiz/detailBizNew.ibk?PDCD=0001&PDGR_CD=11&PDLN_CD=12&PDTM_CD=347&ad_cd=naverpaypf&lmsEnryYn=N&mz_cd=INAVPAY) · 조건부 일부 · 독립 9건 · ibk-point-credit

- [IBK포인트3.8 (신용)](https://www.ibk.co.kr/cardbiz/detailBizNew.ibk?PDCD=0003&PDGR_CD=11&PDLN_CD=12&PDTM_CD=347&ad_cd=cashback) · 조건부 일부 · 독립 4건 · ibk-point38-credit

- [K-패스 (신용)](https://www.ibk.co.kr/cardbiz/detailBizNew.ibk?PDCD=0004&PDGR_CD=11&PDLN_CD=12&PDTM_CD=258&WHBN_VCD=%2A%2A%2A%2A%2A%2A%2A%2A%2A%2A%2A&pageId=CA01020000) · 공통 없음 · 독립 1건 · CG-2559

### KB국민카드 (10장)

- [BeV V카드(스카이패스형)](https://card.kbcard.com/CRD/DVIEW/HCAMCXPRICAC0076?cooperationcode=09306) · 기본 1차 · 독립 3건 · kb-bev5-skypass-09306

- [HERITAGE Smart [대한항공 마일리지형]](https://card.kbcard.com/CRD/DVIEW/HCAMCXPRICAC0076?cooperationcode=09126) · 기본 1차 · 독립 4건 · kb-heritage-smart-skypass

- [K-패스카드](https://card.kbcard.com/CRD/DVIEW/HCAMCXPRICAC0076?cooperationcode=09321) · 공통 없음 · 독립 0건 · CG-2555

- [KB NEED Pay 카드](https://m.kbcard.com/CRD/DVIEW/MCAMCXHIACRC0002?cooperationcode=09800) · 공통 없음 · 독립 0건 · CG-2964

- [KB YOU Prime 카드](https://card.kbcard.com/cards/products/credit-cards/kb-you-prime-card) · 공통 없음 · 독립 0건 · CG-2930

- [KB YOU Wish 카드](https://card.kbcard.com/CRD/DVIEW/HCAMCXPRICAC0076?cooperationcode=09780) · 공통 없음 · 독립 0건 · CG-2970

- [KB국민 My WE:SH 카드](https://card.kbcard.com/CRD/DVIEW/HCAMCXPRICAC0076?cooperationcode=09923) · 공통 없음 · 독립 0건 · CG-2441

- [WE:SH Travel](https://card.kbcard.com/CRD/DVIEW/HCAMCXPRICAC0076?cooperationcode=09561) · 공통 없음 · 독립 0건 · CG-2685

- [굿데이카드](https://card.kbcard.com/CRD/DVIEW/HCAMCXPRICAC0076?cooperationcode=09061) · 공통 없음 · 독립 1건 · CG-106

- [쿠팡 와우카드](https://card.kbcard.com/CRD/DVIEW/HCAMCXPRICAC0076?cooperationcode=09293&mainCC=a) · 기본 1차 · 독립 4건 · CG-2609

### NH농협카드 (10장)

- [K-패스카드(신용)](https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=90010471) · 공통 없음 · 독립 0건 · CG-2560

- [zgm Easy](https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=99910635) · 조건부 일부 · 독립 3건 · nh-zgm-easy

- [zgm 할인카드](https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=90010515) · 조건부 일부 · 독립 8건 · nh-zgm-discount

- [zgm.play카드](https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=90010467) · 조건부 일부 · 독립 6건 · nh-zgm-play

- [zgm.streaming카드](https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=90010179) · 조건부 일부 · 독립 4건 · nh-zgm-streaming

- [zgm.the pay](https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=90010178&WRS_TUP_C=F10085) · 기본 1차 · 독립 0건 · CG-2427

- [zgm.일본여행중 카드](https://card.nonghyup.com/file/ebank/product/info/F10730.pdf#page=2) · 조건부 일부 · 독립 7건 · nh-zgm-japan

- [별다줄카드](https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=90010137) · 조건부 일부 · 독립 4건 · nh-byuldajul

- [올바른 FLEX 카드](https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=90010051&WRS_TUP_C=F10043) · 조건부 일부 · 독립 4건 · nh-flex

- [클래시 트래블카드](https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=90010544&IMG_UYN=1&WRS_TUP_C=F10794&menu_id=IPCC010101) · 기본 1차 · 독립 4건 · nh-classy-travel-90010544

### 롯데카드 (10장)

- [LOCA 365 카드](https://www.lottecard.co.kr/app/LPCDADB_V100.lc?bId=69957&vtCdKndC=P14028-A14028) · 조건부 일부 · 독립 6건 · lotte-loca-365

- [LOCA LIKIT 1.5](https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P15830-A15830) · 기본 1차 · 독립 0건 · CG-2975

- [LOCA LIKIT 2.0](https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P15835-A15835) · 기본 1차 · 독립 0건 · CG-2987

- [LOCA LIKIT Eat](https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P13943-A13943) · 조건부 일부 · 독립 4건 · lotte-likit-eat

- [LOCA LIKIT Play](https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P13949-A13949) · 조건부 일부 · 독립 5건 · lotte-likit-play

- [디지로카 Las Vegas](https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P15584-A15584) · 조건부 일부 · 독립 5건 · lotte-digiroca-vegas

- [디지로카 London](https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P14718-A14718) · 조건부 일부 · 독립 3건 · lotte-digiroca-london

- [디지로카 Paris](https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P14728-A14728) · 기본 1차 · 독립 1건 · CG-2633

- [힐튼 아너스 아멕스](https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P14733-A14733) · 기본 1차 · 독립 3건 · lotte-hilton-amex-p14733

- [힐튼 아너스 아멕스 프리미엄](https://www.lottecard.co.kr/app/LPCDADB_V100.lc?vtCdKndC=P14735-A14735) · 기본 1차 · 독립 2건 · lotte-hilton-premium-p14735

### 삼성카드 (16장)

- [K-패스 삼성카드](https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1830) · 조건부 일부 · 독립 3건 · samsung-kpass-aap1830

- [THE 1 (스카이패스)](https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1450) · 기본 1차 · 독립 2건 · samsung-the-one-skypass-aap1450

- [THE iD. 1st](https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1886) · 기본 1차 · 독립 3건 · samsung-id-first-aap1886

- [THE iD. PLATINUM(포인트)](https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1874) · 기본 1차 · 독립 3건 · samsung-id-platinum-aap1874

- [국민행복 삼성카드 V2](https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1688) · 조건부 일부 · 독립 14건 · samsung-welfare-v2

- [네이버페이 taptap](https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1544) · 기본 1차 · 독립 2건 · samsung-naver-taptap-aap1544

- [메리어트 본보이 더 프레스티지™ 삼성카드](https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1908) · 기본 1차 · 독립 3건 · samsung-bonvoy-prestige-aap1908

- [모니모페이카드](https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1918) · 조건부 일부 · 독립 12건 · samsung-monimo-pay

- [삼성 iD GLOBAL 카드](https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1824) · 기본 1차 · 독립 2건 · CG-2676

- [삼성 iD SELECT ALL 카드](https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1875) · 기본 1차 · 독립 2건 · samsung-select-all-aap1875

- [삼성 iD SELECT ON 카드](https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1877) · 기본 1차 · 독립 2건 · samsung-select-on-aap1877

- [삼성 iD SELECT UP 카드](https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1913) · 기본 1차 · 독립 2건 · samsung-select-up-aap1913

- [삼성 iD SIMPLE 카드](https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1767) · 조건부 일부 · 독립 9건 · samsung-id-simple

- [삼성카드 & MILEAGE PLATINUM (스카이패스)](https://www.samsungcard.com/home/Card/Cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1452) · 기본 1차 · 독립 1건 · CG-49

- [삼성카드 taptap O](https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1483) · 기본 1차 · 독립 2건 · samsung-taptap-o-aap1483

- [카카오페이 신용카드](https://www.samsungcard.com/home/card/cardinfo/PGHPPCCCardCardinfoDetails001?code=AAP1712) · 기본 1차 · 독립 3건 · samsung-kakaopay-aap1712

### 신한카드 (16장)

- [네이버페이 라인프렌즈 신한카드](https://www.shinhancard.com/pconts/html/card/apply/credit/1196945_2207.html) · 조건부 일부 · 독립 5건 · shinhan-naver-linefriends

- [메리어트 본보이™ 더 베스트 신한카드](https://www.shinhancard.com/pconts/html/card/apply/premium/1200288_2205.html) · 기본 1차 · 독립 3건 · shinhan-bonvoy-best-1200288

- [신한 모두의카드](https://www.shinhancard.com/pconts/html/card/apply/credit/1225543_2207.html) · 공통 없음 · 독립 0건 · CG-2690

- [신한카드 Air One](https://www.shinhancard.com/pconts/html/card/apply/credit/1187901_2207.html) · 기본 1차 · 독립 6건 · CG-466

- [신한카드 Deep Oil](https://www.shinhancard.com/pconts/html/card/apply/credit/1188274_2207.html) · 조건부 일부 · 독립 4건 · shinhan-deep-oil

- [신한카드 Deep Store](https://www.shinhancard.com/pconts/html/card/apply/credit/1188279_2207.html) · 조건부 일부 · 독립 4건 · shinhan-deep-store

- [신한카드 Discount Plan+](https://www.shinhancard.com/pconts/html/card/apply/credit/1232390_2207.html) · 기본 1차 · 독립 5건 · shinhan-discount-plan-plus

- [신한카드 Hi-Point Plan+](https://www.shinhancard.com/pconts/html/card/apply/credit/2013775_2207.html) · 기본 1차 · 독립 5건 · CG-3027

- [신한카드 Mr.Life](https://www.shinhancard.com/pconts/html/card/apply/credit/1187937_2207.html) · 공통 없음 · 독립 1건 · CG-13

- [신한카드 Point Plan](https://www.shinhancard.com/pconts/html/card/apply/credit/1228747_2207.html) · 기본 1차 · 독립 4건 · CG-2666

- [신한카드 SOL트래블](https://www.shinhancard.com/pconts/html/card/apply/credit/1227751_2207.html) · 기본 1차 · 독립 2건 · 기존 목록명

- [신한카드 Simple Plan+](https://www.shinhancard.com/pconts/html/card/apply/credit/1237252_2207.html?empSeq=544) · 기본 1차 · 독립 0건 · CG-2950

- [신한카드 The ACE BLUE LABEL](https://www.shinhancard.com/pconts/html/card/apply/premium/1188283_2205.html) · 기본 1차 · 독립 3건 · shinhan-ace-blue-kal

- [신한카드 The CLASSIC-Y](https://www.shinhancard.com/pconts/html/card/apply/premium/1187940_2205.html?empSeq=12) · 기본 1차 · 독립 3건 · CG-8

- [신한카드 처음(ANNIVERSE)](https://www.shinhancard.com/pconts/html/card/apply/credit/1229296_2207.html?EntryLoc=3485&btnApp=DP1W&empSeq=524) · 조건부 일부 · 독립 4건 · shinhan-anniverse-1229296

- [티머니 Pay & GO 신한카드](https://www.shinhancard.com/pconts/html/card/apply/credit/1216792_2207.html) · 조건부 일부 · 독립 3건 · shinhan-tmoney

### 우리카드 (10장)

- [ALL 우리카드 Premium](https://m.wooricard.com/dcmw/mobile/totSearch.do?gubn=01&mGubn=M&searchTerm=ALL%20Premium) · 기본 1차 · 독립 5건 · woori-all-premium-103188

- [THE SHOPPER](https://m.wooricard.com/dcmw/mobile/totSearch.do?gubn=01&mGubn=M&searchTerm=SHOPPER) · 기본 1차 · 독립 2건 · woori-the-shopper-500102

- [the OPUS silver](https://m.wooricard.com/ai-data/cardDetail_TheOpusSilver.html) · 기본 1차 · 독립 1건 · CG-2902

- [카드의정석 EVERY MILE SKYPASS](https://m.wooricard.com/ai-data/cardDetail_standardEveryMileSkypass.html) · 기본 1차 · 독립 3건 · CG-2553

- [카드의정석2 7CORE](https://m.wooricard.com/ai-data/cardDetail_standard7Core.html) · 조건부 일부 · 독립 7건 · woori-7core

- [카드의정석2 MILE&POINT](https://m.wooricard.com/dcmw/mobile/totSearch.do?gubn=01&mGubn=M&searchTerm=MILE%26POINT) · 기본 1차 · 독립 5건 · woori-mile-point-104154

- [카드의정석2 ROUTINE](https://m.wooricard.com/ai-data/cardDetail_standard25Routine.html) · 조건부 일부 · 독립 5건 · woori-routine

- [카드의정석2 SHOPPING+](https://m.wooricard.com/ai-data/cardDetail_standardShoppingPlus.html) · 공통 없음 · 독립 0건 · CG-2687

- [카드의정석2 SOLID](https://pc.wooricard.com/dcpc/yh1/bnf/bnf02/prgevnt/H1BNF202S01.do?evntSrno=30005371) · 기본 1차 · 독립 0건 · 기존 목록명

- [카드의정석2 SUPER](https://m.wooricard.com/ai-data/cardDetail_standard2Super.html) · 기본 1차 · 독립 6건 · CG-2980

### 하나카드 (14장)

- [JADE Classic](https://m.hanacard.co.kr/leaflet/14/14955_UNION_20260825.pdf#page=2) · 기본 1차 · 독립 2건 · hana-jade-classic

- [JADE First](https://www.hanacard.co.kr/OPI42000000D.web?CD_PD_SEQ=17850) · 기본 1차 · 독립 2건 · hana-jade-first

- [JADE First Centum](https://m.hanacard.co.kr/MKCDCM1000M.web?CD_PD_SEQ=17768) · 기본 1차 · 독립 2건 · hana-jade-centum

- [JADE Prime](https://drt.hanacard.co.kr/MKCDCM1000M.web?CD_PD_SEQ=17766) · 기본 1차 · 독립 2건 · hana-jade-prime

- [MOVING카드 ALLDAY모드](https://m.hanacard.co.kr/leaflet/15/15729_20260608.pdf#page=4) · 조건부 일부 · 독립 2건 · hana-moving-allday

- [MOVING카드 GLOBAL모드](https://m.hanacard.co.kr/leaflet/15/15729_20260608.pdf#page=8) · 조건부 일부 · 독립 2건 · hana-moving-global

- [MOVING카드 LIFE모드](https://m.hanacard.co.kr/leaflet/15/15729_20260608.pdf#page=7) · 조건부 일부 · 독립 1건 · hana-moving-life

- [MOVING카드 ONLINE모드](https://m.hanacard.co.kr/leaflet/15/15729_20260608.pdf#page=5) · 조건부 일부 · 독립 2건 · hana-moving-online

- [MOVING카드 PLAY모드](https://m.hanacard.co.kr/leaflet/15/15729_20260608.pdf#page=6) · 조건부 일부 · 독립 3건 · hana-moving-play

- [원더카드 2.0 FREE](https://www.hanacard.co.kr/OPI42000000D.web?CD_PD_SEQ=16780) · 기본 1차 · 독립 2건 · CG-2446

- [트래블로그 SKYPASS 신용카드](https://www.hanacard.co.kr/OPI41000000D.web?CD_PD_SEQ=17945) · 기본 1차 · 독립 3건 · hana-travlog-skypass-17945

- [트래블로그 신용카드](https://m.hanacard.co.kr/MKCDCM1000M.web?CD_PD_SEQ=16640) · 기본 1차 · 독립 3건 · 기존 목록명

- [트래블로그+(플러스) 신용카드](https://m.hanacard.co.kr/MKCDCM1000M.web?CD_PD_SEQ=18908) · 기본 1차 · 독립 1건 · CG-2961

- [하나 스카이패스 아멕스 플래티늄 카드](https://www.hanacard.co.kr/OPI41000000D.web?CD_PD_SEQ=13912) · 기본 1차 · 독립 3건 · CG-2237

### 현대카드 (23장)

- [American Express The Platinum Card® Edition2](https://www.hyundaicard.com/upload/card/Amex_The%20Platinum%20Ed2_2409.pdf#page=8) · 기본 1차 · 독립 3건 · hyundai-amex-platinum-ed2

- [American Express® Gold Card Edition2](https://www.hyundaicard.com/upload/card/AMEX_Ed2_Gold_2603.pdf#page=5) · 기본 1차 · 독립 3건 · hyundai-amex-gold-ed2

- [American Express® Green Card Edition2](https://www.hyundaicard.com/upload/card/AMEX%20Ed2_Green_2505.pdf#page=3) · 기본 1차 · 독립 3건 · hyundai-amex-green-ed2

- [Hyundai Mobility(모빌리티) Platinum](https://www.hyundaicard.com/docfiles/cms/bnft/bnftInfo/hyundaikia/MOBEN029200_02.html) · 기본 1차 · 독립 4건 · hyundai-mobility-platinum-hmhcp

- [NOL 카드](https://www.hyundaicard.com/upload/card/T_AZG-20260323-1455-28_%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_NOL_V2_%EA%B3%B5%EC%8B%9C%EC%8B%A4%EC%9A%A9.pdf#page=4) · 기본 1차 · 독립 5건 · 기존 목록명

- [the Green Edition4](https://www.hyundaicard.com/cpc/cr/CPCCR0201_01.hc?cardWcd=TGE4&eventCode=BRSCQ) · 기본 1차 · 독립 3건 · hyundai-green-tge4

- [네이버 현대카드 Edition3](https://www.hyundaicard.com/upload/card/T_AZA-20260617-1710-05_%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_%EB%84%A4%EC%9D%B4%EB%B2%84%20%ED%98%84%EB%8C%80%EC%B9%B4%EB%93%9C%20Ed3_V2_%EA%B3%B5%EC%8B%9C%EC%8B%A4%EC%9A%A9.pdf#page=4) · 기본 1차 · 독립 3건 · hyundai-naver-ed3

- [대한항공카드 060](https://www.hyundaicard.com/upload/card/T_AZW-20260320-1106-30_%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_%EB%8C%80%ED%95%9C%ED%95%AD%EA%B3%B5_Ed2_060_V1.pdf#page=3) · 기본 1차 · 독립 2건 · CG-2709

- [대한항공카드 120](https://www.hyundaicard.com/upload/card/T_AZW-20260320-1106-30_%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_%EB%8C%80%ED%95%9C%ED%95%AD%EA%B3%B5_Ed2_120_V1.pdf#page=2) · 기본 1차 · 독립 1건 · CG-2710

- [대한항공카드 300](https://www.hyundaicard.com/upload/card/T_AZW-20240930-1342-70_%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_%EB%8C%80%ED%95%9C%ED%95%AD%EA%B3%B5%EC%B9%B4%EB%93%9C_300_V2.pdf#page=3) · 기본 1차 · 독립 2건 · CG-2711

- [대한항공카드 the First Edition2](https://www.hyundaicard.com/upload/card/T_AZW-20260320-1106-30_%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_%EB%8C%80%ED%95%9C%ED%95%AD%EA%B3%B5_Ed2_the%20First_V1.pdf#page=3) · 기본 1차 · 독립 2건 · CG-2712

- [알파벳카드B](https://card.hyundaicard.com/card/%EC%95%8C%ED%8C%8C%EB%B2%B3%EC%B9%B4%EB%93%9C.hdc) · 조건부 일부 · 독립 2건 · hyundai-alphabet-b

- [알파벳카드H](https://card.hyundaicard.com/card/%EC%95%8C%ED%8C%8C%EB%B2%B3%EC%B9%B4%EB%93%9C.hdc) · 조건부 일부 · 독립 1건 · hyundai-alphabet-h

- [알파벳카드O](https://card.hyundaicard.com/card/%EC%95%8C%ED%8C%8C%EB%B2%B3%EC%B9%B4%EB%93%9C.hdc) · 조건부 일부 · 독립 1건 · hyundai-alphabet-o

- [알파벳카드R](https://www.hyundaicard.com/cpc/cr/CPCCR0201_01.hc?cardWcd=ALR) · 조건부 일부 · 독립 1건 · hyundai-alphabet-r

- [알파벳카드S](https://www.hyundaicard.com/cpc/cr/CPCCR0201_01.hc?cardWcd=HCS) · 조건부 일부 · 독립 2건 · hyundai-alphabet-s

- [알파벳카드T](https://www.hyundaicard.com/upload/card/%EC%95%8C%ED%8C%8C%EB%B2%B3%EC%B9%B4%EB%93%9CT%20%EC%83%81%ED%92%88%20%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_0701.pdf#page=3) · 기본 1차 · 독립 3건 · CG-2882

- [에너지플러스 현대카드](https://www.hyundaicard.com/upload/card/%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_%EC%97%90%EB%84%88%EC%A7%80%ED%94%8C%EB%9F%AC%EC%8A%A4%20%ED%98%84%EB%8C%80%EC%B9%B4%EB%93%9C.pdf) · 공통 없음 · 독립 1건 · CG-2942

- [현대카드 Summit](https://www.hyundaicard.com/upload/card/260513_%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81_Summit.pdf#page=4) · 기본 1차 · 독립 3건 · hyundai-summit-spm

- [현대카드 ZERO Up(할인형)](https://www.hyundaicard.com/upload/card/%28%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81%29%20%ED%98%84%EB%8C%80%EC%B9%B4%EB%93%9C%20ZERO%20Up%28%ED%95%A0%EC%9D%B8%ED%98%95%29_260616.pdf) · 조건부 일부 · 독립 7건 · hyundai-zero-up-discount

- [현대카드 the Purple](https://www.hyundaicard.com/cpc/cr/CPCCR0201_01.hc?cardWcd=TPE4) · 기본 1차 · 독립 4건 · hyundai-purple-tpe4

- [현대카드M](https://www.hyundaicard.com/upload/card/M%20%EC%83%81%ED%92%88%20%EA%B0%80%EC%9D%B4%EB%93%9C%EB%B6%81.pdf#page=6) · 기본 1차 · 독립 3건 · hyundai-m-me4

- [현대카드ZERO Edition3(할인형)](https://www.hyundaicard.com/cpc/cr/CPCCR0201_01.hc?cardWcd=ZROE3) · 기본 1차 · 독립 0건 · CG-2646
